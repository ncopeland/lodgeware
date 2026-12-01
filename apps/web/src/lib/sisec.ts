/**
 * Super Intelligent Secretary (SISec).
 *
 * Tools may only read this lodge's public web content or STAGE a pending
 * change. Publishing requires a separate confirm call from the same officer
 * session. Model output is untrusted; these functions enforce scope.
 */
import { prisma } from "@/lib/db";
import { logContentChange } from "@/lib/content-log";
import { demoSisecToolAllowed } from "@/lib/demo-mode";
import type { OfficerContext } from "@/lib/officer-auth";
import { canEditWebSite, isOfficer } from "@/lib/roles";
import {
  applyEventUpdate,
  applyGalleryUpdate,
  applyPageUpdate,
  getPublicPage,
  previewGalleryUpdate,
  previewPageUpdate,
} from "@/lib/public-content";
import {
  isPublicPageSlug,
  renderSafeMarkdown,
  sanitizeMultiline,
  sanitizePlainText,
  TITLE_MAX,
  EVENT_TEXT_MAX,
} from "@/lib/content-sanitize";
import { fieldDiff } from "@/lib/text-diff";
import { saveOpenDraft } from "@/lib/site-draft-store";
import { getLodge, getModules, loadTenantFile } from "@/lib/tenant";
import {
  DEFAULT_XAI_BASE,
  DEFAULT_XAI_MODEL,
  aiApiKey,
  aiChatCompletionsUrl,
  aiConfigured,
  aiModel,
} from "@/lib/ai-provider";

export const SISEC_HEADER = "Super Intelligent Secretary (SISec)";
export const SISEC_SHORT = "SISec";
export const PENDING_TTL_MS = 2 * 60 * 60 * 1000;
/** @deprecated Use aiBaseUrl() from @/lib/ai-provider. Kept as the xAI default. */
export const XAI_BASE = DEFAULT_XAI_BASE;
export { DEFAULT_XAI_MODEL };

/** @deprecated Use aiApiKey(). Accepts AI_API_KEY or XAI_API_KEY. */
export function xaiApiKey(): string {
  return aiApiKey();
}

/** @deprecated Use aiModel(). Accepts AI_MODEL or XAI_MODEL. */
export function xaiModel(): string {
  return aiModel();
}

export async function isSisecAvailable(): Promise<boolean> {
  if (!aiConfigured()) return false;
  const lodge = await getLodge();
  return getModules(lodge).ai_assistant === true;
}

export async function sisecModuleOn(): Promise<boolean> {
  const lodge = await getLodge();
  return getModules(lodge).ai_assistant === true;
}

export type PendingKind = "page" | "gallery" | "event";

export type SisecProposal = {
  id: string;
  kind: PendingKind;
  action: string;
  targetId: string;
  summary: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  previewHtml: string | null;
  diff: ReturnType<typeof fieldDiff>;
  expiresAt: string;
  status: string;
};

function asProposal(row: {
  id: string;
  kind: string;
  action: string;
  targetId: string;
  summary: string;
  beforeJson: string;
  afterJson: string;
  previewHtml: string | null;
  expiresAt: Date;
  status: string;
}): SisecProposal {
  const before = JSON.parse(row.beforeJson) as Record<string, unknown>;
  const after = JSON.parse(row.afterJson) as Record<string, unknown>;
  return {
    id: row.id,
    kind: row.kind as PendingKind,
    action: row.action,
    targetId: row.targetId,
    summary: row.summary,
    before,
    after,
    previewHtml: row.previewHtml,
    diff: fieldDiff(before, after),
    expiresAt: row.expiresAt.toISOString(),
    status: row.status,
  };
}

function notExpired(expiresAt: Date) {
  return expiresAt.getTime() > Date.now();
}

async function stagePending(
  ctx: OfficerContext,
  opts: {
    kind: PendingKind;
    action: string;
    targetId: string;
    summary: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
    previewHtml: string | null;
  },
): Promise<SisecProposal> {
  const row = await prisma.sisecPendingChange.create({
    data: {
      lodgeId: ctx.lodgeId,
      userId: ctx.userId,
      userEmail: ctx.email,
      kind: opts.kind,
      targetId: opts.targetId,
      action: opts.action,
      beforeJson: JSON.stringify(opts.before),
      afterJson: JSON.stringify(opts.after),
      previewHtml: opts.previewHtml,
      summary: opts.summary.slice(0, 500),
      status: "pending",
      expiresAt: new Date(Date.now() + PENDING_TTL_MS),
    },
  });
  await logContentChange({
    ctx,
    action: `propose_${opts.kind}`,
    targetType: opts.kind,
    targetId: opts.targetId,
    summary: `SISec proposal: ${opts.summary}`,
    before: opts.before,
    after: opts.after,
    source: "ai_assistant",
  });
  return asProposal(row);
}

export async function listReadablePages(ctx: OfficerContext) {
  const pages = await prisma.contentPage.findMany({
    where: {
      lodgeId: ctx.lodgeId,
      slug: { in: ["history", "what-is-masonry"] },
    },
    orderBy: { slug: "asc" },
  });
  return pages.map((p) => ({
    slug: p.slug,
    title: p.title,
    updatedAt: p.updatedAt.toISOString(),
    excerpt: p.body.slice(0, 240),
  }));
}

export async function readPage(ctx: OfficerContext, slug: string) {
  if (!isPublicPageSlug(slug)) throw new Error("That page cannot be read here");
  const page = await getPublicPage(ctx.lodgeId, slug);
  if (!page) return { slug, title: "", body: "", exists: false };
  return { slug: page.slug, title: page.title, body: page.body, exists: true };
}

export async function listReadableGallery(ctx: OfficerContext) {
  const items = await prisma.galleryItem.findMany({
    where: { lodgeId: ctx.lodgeId },
    orderBy: { sortOrder: "asc" },
  });
  return items.map((i) => ({
    id: i.id,
    title: i.title,
    caption: i.caption,
    attribution: i.attribution,
  }));
}

export async function listReadableEvents(ctx: OfficerContext) {
  // Public event text only.
  const events = await prisma.event.findMany({
    where: { lodgeId: ctx.lodgeId, isPublic: true },
    orderBy: { startsAt: "asc" },
  });
  return events.map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    dateTbd: e.dateTbd,
    startsAt: e.startsAt.toISOString(),
    kind: e.kind,
  }));
}

export async function proposePageUpdate(
  ctx: OfficerContext,
  slug: string,
  title: string,
  body: string,
): Promise<SisecProposal> {
  const preview = await previewPageUpdate(ctx.lodgeId, slug, title, body);
  await saveOpenDraft({
    lodgeId: ctx.lodgeId,
    regionKey: `page:${preview.slug}`,
    title: preview.title,
    body: preview.body,
    source: "ai_assistant",
    authorId: ctx.userId,
    base: preview.before ?? { title: "", body: "" },
  });
  return stagePending(ctx, {
    kind: "page",
    action: "update_page",
    targetId: preview.slug,
    summary: `Update page "${preview.slug}" title/body`,
    before: preview.before ?? { title: "", body: "" },
    after: { title: preview.title, body: preview.body },
    previewHtml: preview.html,
  });
}

export async function proposeGalleryCaption(
  ctx: OfficerContext,
  id: string,
  fields: { title?: string; caption?: string | null; attribution?: string | null },
): Promise<SisecProposal> {
  const preview = await previewGalleryUpdate(ctx.lodgeId, id, fields);
  return stagePending(ctx, {
    kind: "gallery",
    action: "update_gallery",
    targetId: preview.item.id,
    summary: `Update gallery caption: ${preview.after.title}`,
    before: preview.before,
    after: preview.after,
    previewHtml: `<p><strong>${escapeForPreview(preview.after.title)}</strong></p><p>${escapeForPreview(preview.after.caption || "")}</p>${
      preview.after.attribution
        ? `<p class="muted">${escapeForPreview(preview.after.attribution)}</p>`
        : ""
    }`,
  });
}

function escapeForPreview(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function proposeEventText(
  ctx: OfficerContext,
  id: string,
  fields: { title?: string; description?: string | null },
): Promise<SisecProposal> {
  const existing = await prisma.event.findFirst({
    where: { id, lodgeId: ctx.lodgeId, isPublic: true },
  });
  if (!existing) throw new Error("Not found");
  const title =
    fields.title !== undefined
      ? sanitizePlainText(fields.title, TITLE_MAX)
      : existing.title;
  if (!title) throw new Error("Title is required");
  const description =
    fields.description === undefined
      ? existing.description
      : fields.description
        ? sanitizeMultiline(fields.description, EVENT_TEXT_MAX)
        : null;
  const before = { title: existing.title, description: existing.description };
  const after = { title, description };
  return stagePending(ctx, {
    kind: "event",
    action: "update_event_text",
    targetId: existing.id,
    summary: `Update event text: ${title}`,
    before,
    after,
    previewHtml: `<p><strong>${escapeForPreview(title)}</strong></p><p>${escapeForPreview(description || "")}</p>`,
  });
}

export async function listPendingForOfficer(ctx: OfficerContext) {
  const rows = await prisma.sisecPendingChange.findMany({
    where: {
      lodgeId: ctx.lodgeId,
      userId: ctx.userId,
      status: "pending",
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(asProposal);
}

export async function confirmPending(
  ctx: OfficerContext,
  pendingId: string,
): Promise<SisecProposal> {
  const row = await prisma.sisecPendingChange.findFirst({
    where: { id: pendingId, lodgeId: ctx.lodgeId, userId: ctx.userId },
  });
  if (!row) throw new Error("Not found");
  if (row.status !== "pending") throw new Error("This change is no longer pending");
  if (!notExpired(row.expiresAt)) {
    await prisma.sisecPendingChange.update({
      where: { id: row.id },
      data: { status: "expired", resolvedAt: new Date() },
    });
    throw new Error("This preview has expired. Ask SISec to propose it again.");
  }
  const after = JSON.parse(row.afterJson) as Record<string, unknown>;
  if (row.kind === "page") {
    if (!canEditWebSite(ctx.role, ctx.canEditSite)) {
      throw new Error("Web editor is not turned on for this account.");
    }
  } else if (!isOfficer(ctx.role)) {
    throw new Error("Forbidden");
  }
  if (row.kind === "page") {
    await applyPageUpdate(
      ctx,
      row.targetId,
      String(after.title || ""),
      String(after.body || ""),
      "ai_assistant",
    );
    await prisma.siteRegionDraft.updateMany({
      where: { lodgeId: ctx.lodgeId, regionKey: `page:${row.targetId}`, status: "draft" },
      data: { status: "published" },
    });
  } else if (row.kind === "gallery") {
    await applyGalleryUpdate(
      ctx,
      row.targetId,
      {
        title: after.title as string | undefined,
        caption: (after.caption as string | null | undefined) ?? null,
        attribution: (after.attribution as string | null | undefined) ?? null,
        sortOrder:
          typeof after.sortOrder === "number" ? (after.sortOrder as number) : undefined,
      },
      "ai_assistant",
    );
  } else if (row.kind === "event") {
    const existing = await prisma.event.findFirst({
      where: { id: row.targetId, lodgeId: ctx.lodgeId },
    });
    if (!existing) throw new Error("Not found");
    await applyEventUpdate(
      ctx,
      existing.id,
      {
        title: String(after.title || existing.title),
        description: (after.description as string | null) ?? null,
        kind: existing.kind,
        startsAt: existing.startsAt.toISOString(),
        location: existing.location,
        isPublic: existing.isPublic,
        dateTbd: existing.dateTbd,
      },
      "ai_assistant",
    );
  } else {
    throw new Error("Unknown change type");
  }
  const updated = await prisma.sisecPendingChange.update({
    where: { id: row.id },
    data: { status: "confirmed", resolvedAt: new Date() },
  });
  await logContentChange({
    ctx,
    action: `publish_${row.kind}`,
    targetType: row.kind as "page" | "gallery" | "event",
    targetId: row.targetId,
    summary: `SISec published: ${row.summary}`,
    before: JSON.parse(row.beforeJson),
    after,
    source: "ai_assistant",
  });
  return asProposal(updated);
}

export async function cancelPending(
  ctx: OfficerContext,
  pendingId: string,
): Promise<SisecProposal> {
  const row = await prisma.sisecPendingChange.findFirst({
    where: { id: pendingId, lodgeId: ctx.lodgeId, userId: ctx.userId },
  });
  if (!row) throw new Error("Not found");
  if (row.status !== "pending") throw new Error("This change is no longer pending");
  const updated = await prisma.sisecPendingChange.update({
    where: { id: row.id },
    data: { status: "cancelled", resolvedAt: new Date() },
  });
  await logContentChange({
    ctx,
    action: `cancel_${row.kind}`,
    targetType: row.kind as "page" | "gallery" | "event",
    targetId: row.targetId,
    summary: `SISec cancelled: ${row.summary}`,
    before: JSON.parse(row.beforeJson),
    after: JSON.parse(row.afterJson),
    source: "ai_assistant",
  });
  return asProposal(updated);
}

/** Allowlisted tools. There is no apply/publish tool. */
export const SISEC_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "list_pages",
      description: "List this lodge's public content pages (history, what-is-masonry).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_page",
      description: "Read the current title and body of one public content page.",
      parameters: {
        type: "object",
        properties: {
          slug: { type: "string", enum: ["history", "what-is-masonry"] },
        },
        required: ["slug"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_gallery",
      description: "List this lodge's gallery items with titles and captions.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_public_events",
      description: "List this lodge's public calendar events (title and description only).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_page_update",
      description:
        "Stage a preview of a content page edit. This does NOT publish. The officer must confirm in the portal.",
      parameters: {
        type: "object",
        properties: {
          slug: { type: "string", enum: ["history", "what-is-masonry"] },
          title: { type: "string" },
          body: { type: "string", description: "Markdown body" },
        },
        required: ["slug", "title", "body"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_gallery_caption",
      description:
        "Stage a preview of a gallery title/caption change. This does NOT publish. The officer must confirm in the portal.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          caption: { type: "string" },
          attribution: { type: "string" },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_event_text",
      description:
        "Stage a preview of a public event's title or description. This does NOT publish. The officer must confirm in the portal.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          description: { type: "string" },
        },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
];

async function runTool(
  ctx: OfficerContext,
  name: string,
  rawArgs: string,
): Promise<unknown> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    throw new Error("Invalid tool arguments");
  }
  if (!demoSisecToolAllowed(ctx.email, name)) {
    throw new Error("Demo mode does not use that tool.");
  }
  switch (name) {
    case "list_pages":
      return listReadablePages(ctx);
    case "get_page":
      return readPage(ctx, String(args.slug || ""));
    case "list_gallery":
      return listReadableGallery(ctx);
    case "list_public_events":
      return listReadableEvents(ctx);
    case "propose_page_update":
      return proposePageUpdate(
        ctx,
        String(args.slug || ""),
        String(args.title || ""),
        String(args.body || ""),
      );
    case "propose_gallery_caption":
      return proposeGalleryCaption(ctx, String(args.id || ""), {
        title: args.title !== undefined ? String(args.title) : undefined,
        caption: args.caption !== undefined ? String(args.caption) : undefined,
        attribution:
          args.attribution !== undefined ? String(args.attribution) : undefined,
      });
    case "propose_event_text":
      return proposeEventText(ctx, String(args.id || ""), {
        title: args.title !== undefined ? String(args.title) : undefined,
        description:
          args.description !== undefined ? String(args.description) : undefined,
      });
    default:
      throw new Error(`Tool not allowed: ${name}`);
  }
}

export type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: string; tool_call_id?: string; tool_calls?: unknown };

export function sisecSystemPrompt(lodgeName: string, lodgeNumber: string): string {
  return [
    `You are ${SISEC_HEADER}, the officer assistant for ${lodgeName} No. ${lodgeNumber} only.`,
    "You may read and propose edits to this lodge's public website content: the History and What is Masonry pages, gallery titles/captions, and public event titles/descriptions.",
    "You cannot change dues, users, roles, settings, passwords, other lodges, or anything outside that public content. If asked, refuse briefly and offer to help with this lodge's public pages instead.",
    "Edits are never published by you. Use the propose_* tools only. They stage a preview. Tell the officer they must review the preview (rendered text plus a diff) and click Confirm before it goes live, or Cancel to discard it. Never claim a change is live.",
    "Do not invent pages, photos, or events that you have not listed. Prefer to read first, then propose.",
  ].join(" ");
}

export async function runSisecTurn(
  ctx: OfficerContext,
  messages: { role: "user" | "assistant"; content: string }[],
): Promise<{ text: string; proposals: SisecProposal[] }> {
  const key = aiApiKey();
  if (!key) throw new Error("SISec is not configured");
  const tenant = loadTenantFile();
  const lodgeName = tenant.name;
  const lodgeNumber = tenant.number;
  const apiMessages: Record<string, unknown>[] = [
    { role: "system", content: sisecSystemPrompt(lodgeName, lodgeNumber) },
    ...messages.map((m) => ({ role: m.role, content: m.content })),
  ];
  const proposals: SisecProposal[] = [];
  let text = "";
  for (let round = 0; round < 5; round++) {
    const res = await fetch(aiChatCompletionsUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: aiModel(),
        messages: apiMessages,
        tools: SISEC_TOOLS.filter((tool) => demoSisecToolAllowed(ctx.email, tool.function.name)),
        tool_choice: "auto",
        temperature: 0.3,
      }),
    });
    if (!res.ok) {
      const status = res.status;
      throw new Error(
        status === 401 || status === 403
          ? "The AI provider rejected the request. Check that AI_API_KEY (or XAI_API_KEY) is valid."
          : `The AI provider returned HTTP ${status}.`,
      );
    }
    const data = (await res.json()) as {
      choices?: {
        message?: {
          content?: string | null;
          tool_calls?: {
            id: string;
            function: { name: string; arguments: string };
          }[];
        };
      }[];
    };
    const msg = data.choices?.[0]?.message;
    if (!msg) throw new Error("Empty model response");
    const calls = msg.tool_calls || [];
    if (!calls.length) {
      text = (msg.content || "").trim();
      break;
    }
    apiMessages.push({
      role: "assistant",
      content: msg.content || "",
      tool_calls: calls,
    });
    for (const call of calls) {
      let result: unknown;
      try {
        result = await runTool(ctx, call.function.name, call.function.arguments);
        if (
          result &&
          typeof result === "object" &&
          "id" in result &&
          "diff" in result &&
          "previewHtml" in result
        ) {
          proposals.push(result as SisecProposal);
        }
      } catch (e) {
        result = { error: e instanceof Error ? e.message : "Tool failed" };
      }
      apiMessages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
    }
  }
  if (!text) {
    text = proposals.length
      ? "I staged a preview of the proposed change. Review the rendered text and the diff, then Confirm to publish or Cancel to discard. Nothing is live yet."
      : "I could not complete that request.";
  }
  return { text, proposals };
}

export { renderSafeMarkdown };
