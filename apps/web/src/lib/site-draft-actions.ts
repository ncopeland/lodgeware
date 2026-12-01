"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOfficer, requireSiteEditor } from "@/lib/officer-auth";
import { canGrantWebEditor } from "@/lib/roles";
import { GALLERY_MAX_BYTES } from "@/lib/public-content";
import {
  markMasonryPending,
  parseMasonryDoc,
  prepareMasonryBody,
  readPendingImageMap,
  serializeMasonryDoc,
} from "@/lib/masonry-document";
import {
  EDIT_COOKIE,
  canUsePageEditMode,
  composeImageCredit,
  parseEditMode,
  parseRegionKey,
  safeEditReturn,
} from "@/lib/site-regions";
import {
  applyWebEditorGrant,
  confirmOpenDraft,
  discardOpenDraft,
  getOpenDraft,
  saveOpenDraft,
  stageRevisionAsDraft,
  storeReplacementImage,
} from "@/lib/site-draft-store";

async function requireEditor() {
  const ctx = await requireSiteEditor();
  if (!canUsePageEditMode(ctx.role, ctx.canEditSite)) {
    throw new Error("Web editor is not turned on for this account.");
  }
  return ctx;
}

export async function setWebEditorGrant(formData: FormData) {
  const ctx = await requireOfficer();
  if (!canGrantWebEditor(ctx.role)) {
    throw new Error("Only the Worshipful Master, Secretary, or an admin can change Web editor.");
  }
  const userId = String(formData.get("userId") || "");
  const granted = formData.get("canEditSite") === "on";
  const user = await applyWebEditorGrant(ctx.lodgeId, userId, granted);
  if (!user) throw new Error("That account was not found.");
  redirect("/portal/roster?ok=Web%20editor%20saved");
}

function refresh(regionKey: string) {
  revalidatePath("/", "layout");
  revalidatePath("/portal/site/builder");
  const ref = parseRegionKey(regionKey);
  if (ref?.kind === "page") {
    if (ref.slug === "history" || ref.slug === "what-is-masonry") revalidatePath(`/${ref.slug}`);
    else revalidatePath(`/p/${ref.slug}`);
  }
  if (regionKey.startsWith("home:")) revalidatePath("/");
  if (regionKey.startsWith("visit:")) revalidatePath("/visit");
  if (regionKey.startsWith("join:")) revalidatePath("/join");
  if (
    regionKey.startsWith("gallery:") ||
    regionKey.startsWith("galleryPage:") ||
    regionKey.startsWith("album:")
  ) {
    revalidatePath("/gallery");
  }
  if (regionKey.startsWith("calendarPage:")) revalidatePath("/calendar");
}

export async function setEditMode(formData: FormData) {
  const ctx = await requireEditor();
  void ctx;
  const mode = parseEditMode(formData.get("mode"));
  const back = safeEditReturn(formData.get("returnTo"));
  const jar = await cookies();
  if (mode === "off") jar.delete(EDIT_COOKIE);
  else {
    jar.set(EDIT_COOKIE, mode, {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 8,
    });
  }
  redirect(back);
}

export async function saveRegionDraft(formData: FormData) {
  const ctx = await requireEditor();
  const regionKey = String(formData.get("regionKey") || "");
  const ref = parseRegionKey(regionKey);
  if (!ref) throw new Error("That part of the page cannot be edited here.");
  const credit = composeImageCredit({
    description: String(formData.get("body") || ""),
    sourceLabel: String(formData.get("sourceLabel") || ""),
    sourceUrl: String(formData.get("sourceUrl") || ""),
    date: String(formData.get("creditDate") || ""),
  });
  const postedBody = String(formData.get("body") || "");
  const masonry = parseMasonryDoc(postedBody);
  let body = masonry ? prepareMasonryBody(postedBody) : ref.kind === "gallery" ? credit.caption : postedBody;
  if (ref.kind === "imageBundle") {
    body = JSON.stringify({
      image: String(formData.get("pickedImage") || ""),
      alt: String(formData.get("alt") || ""),
      caption: String(formData.get("caption") || ""),
      title: String(formData.get("storyTitle") || ""),
      text: String(formData.get("storyText") || ""),
    });
  }
  const extra: Record<string, string> = {};
  if (ref.kind === "galleryCredit") {
    extra.url = String(formData.get("sourceUrl") || "");
    extra.after = String(formData.get("creditAfter") || "");
  }
  if (ref.kind === "imageBundle" || ref.kind === "gallery") {
    if (credit.attribution) extra.attribution = credit.attribution;
    if (credit.href) extra.sourceUrl = credit.href;
    if (credit.sourceLabel) extra.sourceLabel = credit.sourceLabel;
    const date = String(formData.get("creditDate") || "");
    if (date) extra.date = date;
    if (String(formData.get("remove") || "") === "yes") extra.remove = "yes";
  }
  const file = formData.get("file");
  const existing = masonry ? await getOpenDraft(ctx.lodgeId, ref.key) : null;
  if (masonry && existing) {
    const pending = readPendingImageMap(existing.extraJson);
    if (Object.keys(pending).length) extra.pendingImages = JSON.stringify(pending);
  }
  const saved = await saveOpenDraft({
    lodgeId: ctx.lodgeId,
    regionKey: ref.key,
    title: String(formData.get("title") || ""),
    body,
    extra,
    source: "editor",
    authorId: ctx.userId,
    base: {
      title: String(formData.get("baseTitle") || ""),
      body: String(formData.get("baseBody") || ""),
    },
  });
  if ((ref.kind === "gallery" || ref.kind === "imageBundle" || ref.kind === "galleryAdd") && file instanceof File && file.size > 0) {
    if (file.size > GALLERY_MAX_BYTES) throw new Error("Image too large (8 MB max).");
    const buf = Buffer.from(await file.arrayBuffer());
    const filename = await storeReplacementImage(ctx.lodgeId, saved.id, buf);
    extra.pendingFile = filename;
    await saveOpenDraft({
      lodgeId: ctx.lodgeId,
      regionKey: ref.key,
      title: saved.title,
      body: saved.body,
      extra,
      source: "editor",
      authorId: ctx.userId,
      base: {
        title: String(formData.get("baseTitle") || ""),
        body: String(formData.get("baseBody") || ""),
      },
    });
  }
  if (masonry) {
    let nextDoc = parseMasonryDoc(saved.body);
    const pending = readPendingImageMap(saved.extraJson);
    for (const [key, value] of formData.entries()) {
      const match = /^image-(m[1-9][0-9]{0,5})$/.exec(key);
      if (!match || !(value instanceof File) || value.size <= 0 || !nextDoc) continue;
      if (value.size > GALLERY_MAX_BYTES) throw new Error("Image too large (8 MB max).");
      const buf = Buffer.from(await value.arrayBuffer());
      const filename = await storeReplacementImage(ctx.lodgeId, saved.id, buf, match[1]);
      pending[match[1]] = filename;
      nextDoc = markMasonryPending(nextDoc, match[1]);
    }
    if (nextDoc && Object.keys(pending).length) {
      extra.pendingImages = JSON.stringify(pending);
      await saveOpenDraft({
        lodgeId: ctx.lodgeId,
        regionKey: ref.key,
        title: saved.title,
        body: serializeMasonryDoc(nextDoc),
        extra,
        source: "editor",
        authorId: ctx.userId,
        base: {
          title: String(formData.get("baseTitle") || ""),
          body: String(formData.get("baseBody") || ""),
        },
      });
    }
  }
  const back = safeEditReturn(formData.get("returnTo"));
  redirect(`${back}${back.includes("?") ? "&" : "?"}notice=draft`);
}

/** Explicit publish. Nothing is written to the public site unless this runs. */
export async function confirmRegionDraft(formData: FormData) {
  const ctx = await requireEditor();
  const regionKey = String(formData.get("regionKey") || "");
  const confirmed = String(formData.get("confirm") || "") === "yes";
  await confirmOpenDraft(ctx, regionKey, confirmed);
  refresh(regionKey);
  const back = safeEditReturn(formData.get("returnTo"));
  redirect(`${back}${back.includes("?") ? "&" : "?"}notice=published`);
}

export async function discardRegionDraft(formData: FormData) {
  const ctx = await requireEditor();
  const regionKey = String(formData.get("regionKey") || "");
  await discardOpenDraft(ctx, regionKey);
  refresh(regionKey);
  redirect(safeEditReturn(formData.get("returnTo")));
}

/** One click stages the older text as a draft. A second Confirm publishes it. */
export async function revertRegionToDraft(formData: FormData) {
  const ctx = await requireEditor();
  const revisionId = String(formData.get("revisionId") || "");
  const draft = await stageRevisionAsDraft(ctx, revisionId);
  refresh(draft.regionKey);
  redirect(`/portal/site/builder?region=${encodeURIComponent(draft.regionKey)}`);
}

/** Used by SISec to focus the editor on a staged page draft. */
export async function editorHrefForDraft(regionKey: string): Promise<string | null> {
  const ref = parseRegionKey(regionKey);
  if (!ref) return null;
  return `/portal/site/builder?region=${encodeURIComponent(ref.key)}`;
}

export async function readDraftForEditor(lodgeId: string, regionKey: string) {
  const ref = parseRegionKey(regionKey);
  if (!ref) return null;
  return getOpenDraft(lodgeId, ref.key);
}
