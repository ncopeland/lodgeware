"use server";

import { revalidatePath } from "next/cache";
import { getSiteEditorOrNull, requireOfficer } from "@/lib/officer-auth";
import {
  applyEventCreate,
  applyEventDelete,
  applyEventUpdate,
  applyGalleryMeta,
  applyGalleryUpdate,
  applyPageUpdate,
  deleteGalleryItem,
  uploadGalleryImage,
} from "@/lib/public-content";

function revalidateSite() {
  revalidatePath("/history");
  revalidatePath("/what-is-masonry");
  revalidatePath("/gallery");
  revalidatePath("/calendar");
  revalidatePath("/portal/site");
  revalidatePath("/portal/site/builder");
  revalidatePath("/portal/calendar");
  revalidatePath("/");
}

export async function savePublicPage(formData: FormData) {
  const ctx = await requireOfficer();
  await applyPageUpdate(
    ctx,
    String(formData.get("slug") || ""),
    String(formData.get("title") || ""),
    String(formData.get("body") || ""),
    "editor",
  );
  revalidateSite();
}

export async function saveGalleryItem(formData: FormData) {
  const ctx = await requireOfficer();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Missing id");
  const sortRaw = String(formData.get("sortOrder") || "");
  const sortOrder = sortRaw === "" ? undefined : Number(sortRaw);
  await applyGalleryUpdate(
    ctx,
    id,
    {
      title: String(formData.get("title") || ""),
      caption: String(formData.get("caption") || "") || null,
      attribution: String(formData.get("attribution") || "") || null,
      sortOrder: Number.isFinite(sortOrder as number) ? (sortOrder as number) : undefined,
    },
    "editor",
  );
  if (formData.has("album") || formData.has("takenAt")) {
    await applyGalleryMeta(ctx, id, {
      album: formData.has("album") ? String(formData.get("album") || "") : undefined,
      takenAt: formData.has("takenAt") ? String(formData.get("takenAt") || "") : undefined,
    });
  }
  revalidateSite();
}

export async function addGalleryItem(formData: FormData) {
  const ctx = await requireOfficer();
  const file = formData.get("file") as File | null;
  if (!file || file.size <= 0) throw new Error("Image required");
  const buf = Buffer.from(await file.arrayBuffer());
  await uploadGalleryImage(ctx, {
    title: String(formData.get("title") || file.name),
    caption: String(formData.get("caption") || "") || undefined,
    attribution: String(formData.get("attribution") || "") || undefined,
    file: { buf, name: file.name },
    source: "editor",
  });
  revalidateSite();
}

export async function removeGalleryItem(formData: FormData) {
  const ctx = await requireOfficer();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Missing id");
  await deleteGalleryItem(ctx, id, "editor");
  revalidateSite();
}

function eventFieldsFromForm(formData: FormData) {
  return {
    title: String(formData.get("title") || ""),
    description: String(formData.get("description") || "") || null,
    kind: String(formData.get("kind") || "stated"),
    startsAt: String(formData.get("startsAt") || ""),
    location: String(formData.get("location") || "") || null,
    isPublic: String(formData.get("isPublic") || "") === "on",
    dateTbd: String(formData.get("dateTbd") || "") === "on",
  };
}

async function requireEventEditor() {
  const editor = await getSiteEditorOrNull();
  if (editor) return editor;
  return requireOfficer();
}

export async function addPublicEvent(formData: FormData) {
  const ctx = await requireEventEditor();
  await applyEventCreate(ctx, eventFieldsFromForm(formData), "editor");
  revalidateSite();
}

export async function savePublicEvent(formData: FormData) {
  const ctx = await requireEventEditor();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Missing id");
  await applyEventUpdate(ctx, id, eventFieldsFromForm(formData), "editor");
  revalidateSite();
}

export async function removePublicEvent(formData: FormData) {
  const ctx = await requireEventEditor();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Missing id");
  await applyEventDelete(ctx, id, "editor");
  revalidateSite();
}
