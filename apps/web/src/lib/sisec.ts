/**
 * Super Intelligent Secretary (SISec).
 *
 * Tools may only read this lodge's public web content or STAGE a pending
 * change. Publishing requires a separate confirm call from the same officer
 * session. Model output is untrusted; these functions enforce scope.
 */
import { prisma } from "@/lib/db";
import { logContentChange } from "@/lib/content-log";
import type { OfficerContext } from "@/lib/officer-auth";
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
import { clearTenantCache, getLodge, getModules, loadTenantFile } from "@/lib/tenant";
import { canUseLedger } from "@/lib/roles";
import {
  DEFAULT_XAI_BASE,
  DEFAULT_XAI_MODEL,
  aiApiKey,
  aiChatCompletionsUrl,
  aiConfigured,
  aiModel,
} from "@/lib/ai-provider";
import {
  HOME_COPY_FIELDS,
  applyCustomProposal,
  applyHomeCopy,
  assertHomeCopyEditor,
  listSiteContent,
  previewCustomPage,
  previewHomeCopy,
  previewRetireCustomPage,
  readSitePage,
} from "@/lib/sisec-site";
import {
  applyStagedLedgerImport,
  listAccounts,
  previewImport,
  register,
  summary,
  type StagedPosting,
} from "@/lib/ledger";
import { providerContent, type PreparedAttachment } from "@/lib/sisec-attachments";
import { applyStagedHelpdeskTicket, buildHelpdeskProposal } from "@/lib/sisec-helpdesk";
import type { ContentTargetType } from "@/lib/content-log";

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

export type PendingKind =
  | "page"
  | "gallery"
  | "event"
  | "custom_page"
  | "home_copy"
  | "ledger_import"
  | "helpdesk_ticket";

function logTarget(kind: PendingKind): ContentTargetType {
  if (kind === "custom_page" || kind === "home_copy") return "page";
  if (kind === "ledger_import") return "ledger";
  if (kind === "helpdesk_ticket") return "helpdesk";
  return kind;
}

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
    targetType: logTarget(opts.kind),
    targetId: opts.targetId,
    summary: `SISec proposal: ${opts.summary}`,
    before: opts.before,
    after: opts.after,
    source: "ai_assistant",
  });
  return asProposal(row);
}

export async function listReadablePages(ctx: OfficerContext) {
  return listSiteContent(ctx.lodgeId);
}

export async function readPage(ctx: OfficerContext, slug: string) {
  if (isPublicPageSlug(slug)) {
    const page = await getPublicPage(ctx.lodgeId, slug);
    if (!page) return { slug, title: "", body: "", exists: false };
    return { slug: page.slug, title: page.title, body: page.body, exists: true };
  }
  if (slug === "home") return readSitePage(ctx.lodgeId, slug);
  const page = await readSitePage(ctx.lodgeId, slug);
  if (!page.exists || !("custom" in page) || !page.custom) {
    throw new Error("That page cannot be read here");
  }
  return page;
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

export async function proposeCustomPage(
  ctx: OfficerContext,
  input: { id?: string; title: string; body: string; slug?: string; published?: boolean },
) {
  const preview = await previewCustomPage(ctx.lodgeId, input);
  return stagePending(ctx, {
    kind: "custom_page",
    action: preview.action,
    targetId: preview.targetId,
    summary: preview.summary,
    before: preview.before,
    after: preview.after,
    previewHtml: preview.previewHtml,
  });
}

export async function proposeRetireCustomPage(ctx: OfficerContext, id: string) {
  const preview = await previewRetireCustomPage(ctx.lodgeId, id);
  return stagePending(ctx, {
    kind: "custom_page",
    action: preview.action,
    targetId: preview.targetId,
    summary: preview.summary,
    before: preview.before,
    after: preview.after,
    previewHtml: preview.previewHtml,
  });
}

export async function proposeHomeCopy(ctx: OfficerContext, fields: Record<string, unknown>) {
  assertHomeCopyEditor(ctx, fields);
  clearTenantCache();
  const preview = previewHomeCopy(loadTenantFile(), fields);
  return stagePending(ctx, {
    kind: "home_copy",
    action: preview.action,
    targetId: preview.targetId,
    summary: preview.summary,
    before: preview.before,
    after: preview.after,
    previewHtml: preview.previewHtml,
  });
}

async function assertLedgerFor(ctx: OfficerContext) {
  const lodge = await prisma.lodge.findUnique({ where: { id: ctx.lodgeId } });
  if (!lodge || getModules(lodge).ledger !== true) {
    throw new Error("Lemur Ledger is turned off for this lodge.");
  }
  if (!canUseLedger(ctx.role)) throw new Error("You cannot use Lemur Ledger.");
}

export async function proposeLedgerImport(
  ctx: OfficerContext,
  input: {
    account: string;
    content: string;
    format?: string;
    filename?: string;
    counter_in?: string | null;
    counter_out?: string | null;
    invert?: boolean;
  },
) {
  await assertLedgerFor(ctx);
  const preview = await previewImport(ctx.lodgeId, { ...input, dry_run: true });
  const lines = preview.rows
    .map(
      (r) =>
        `${r.date}  ${r.description}  ${r.amount}  ${r.suggested_account}${r.duplicate ? "  DUPLICATE" : ""}${r.uncategorized ? "  uncategorized" : ""}`,
    )
    .join("\n");
  const table = preview.rows
    .map(
      (r) =>
        `<tr><td>${escapeForPreview(r.date)}</td><td>${escapeForPreview(r.description)}${r.duplicate ? " (duplicate — will not post)" : ""}</td><td>${escapeForPreview(r.amount)}</td><td>${escapeForPreview(r.suggested_account)}</td></tr>`,
    )
    .join("");
  return stagePending(ctx, {
    kind: "ledger_import",
    action: "import_ledger",
    targetId: input.account,
    summary: `Preview ${preview.format.toUpperCase()} import (${preview.rows.length} shown, ${preview.duplicates} duplicates). Not posted.`,
    before: { summary: "Nothing posted yet." },
    after: {
      summary: lines || "(no rows parsed)",
      format: preview.format,
      postingsJson: JSON.stringify(preview.postings),
    },
    previewHtml: `<p>Preview only. Nothing is posted until you confirm.</p><table><thead><tr><th>Date</th><th>Payee</th><th>Amount</th><th>Suggested account</th></tr></thead><tbody>${table}</tbody></table>`,
  });
}

export async function proposeHelpdeskTicket(
  ctx: OfficerContext,
  input: { title: string; body: string; area: string },
) {
  const preview = await buildHelpdeskProposal(ctx, input);
  return stagePending(ctx, {
    kind: "helpdesk_ticket",
    action: "file_helpdesk_ticket",
    targetId: preview.targetId,
    summary: preview.summary,
    before: preview.before,
    after: preview.after,
    previewHtml: preview.previewHtml,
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
  let after = JSON.parse(row.afterJson) as Record<string, unknown>;
  if (row.kind === "page") {
    await applyPageUpdate(
      ctx,
      row.targetId,
      String(after.title || ""),
      String(after.body || ""),
      "ai_assistant",
    );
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
  } else if (row.kind === "custom_page") {
    await applyCustomProposal(ctx, row.action, row.targetId, after);
  } else if (row.kind === "home_copy") {
    assertHomeCopyEditor(ctx, after);
    clearTenantCache();
    await applyHomeCopy(ctx, after);
  } else if (row.kind === "ledger_import") {
    await assertLedgerFor(ctx);
    const postings = JSON.parse(String(after.postingsJson || "[]")) as StagedPosting[];
    await applyStagedLedgerImport(ctx, { summary: String(after.summary || ""), postings });
  } else if (row.kind === "helpdesk_ticket") {
    after = await applyStagedHelpdeskTicket(ctx, row.id, after);
  } else {
    throw new Error("Unknown change type");
  }
  const updated = await prisma.sisecPendingChange.update({
    where: { id: row.id },
    data: { status: "confirmed", resolvedAt: new Date() },
  });
  await logContentChange({
    ctx,
    action: row.kind === "helpdesk_ticket" ? "file_helpdesk_ticket" : `publish_${row.kind}`,
    targetType: logTarget(row.kind as PendingKind),
    targetId: row.targetId,
    summary:
      row.kind === "helpdesk_ticket"
        ? `SISec filed helpdesk ticket: ${row.summary}`
        : `SISec published: ${row.summary}`,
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
    targetType: logTarget(row.kind as PendingKind),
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
      description:
        "List this lodge's public pages, custom pages, home text, and the current public header and footer lines (including the automatic line).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_page",
      description:
        "Read one page. slug is history, what-is-masonry, home, header, footer, or the address of an existing custom page. header and footer include the automatic line when the stored value is blank. Does not invent pages.",
      parameters: {
        type: "object",
        properties: {
          slug: { type: "string" },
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
        "Stage a preview of a gallery title, caption, or attribution. This does NOT publish. Prefer a short credit with a markdown link, such as Photo: [Name](https://example.com). Do not paste a long or raw URL. Do not invent photos.",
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
        "Stage a preview of an existing public event's title or description. This does NOT publish and does not create events. Never label degree work as tyled.",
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
  {
    type: "function" as const,
    function: {
      name: "propose_custom_page",
      description:
        "Stage a new custom page or an update to an existing one at /p/<slug>. The title is the navigation label. This does NOT publish. Pass id to update. Do not invent a page type outside custom pages.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          slug: { type: "string" },
          body: { type: "string" },
          published: { type: "boolean" },
        },
        required: ["title", "body"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_retire_custom_page",
      description:
        "Stage removal of an existing custom page. This does NOT delete it until the officer confirms.",
      parameters: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_home_copy",
      description: `Stage home or visit page text (${HOME_COPY_FIELDS.join(", ")}), or the public headerLine and footerLine. Read the current footer and header first. Nothing is published until the Worshipful Master, Secretary, or an admin confirms. Does not change colors, dues, lodge name, or module flags.`,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          [...HOME_COPY_FIELDS, "headerLine", "footerLine"].map((k) => [k, { type: "string" }]),
        ),
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_ledger_accounts",
      description: "List this lodge's Lemur Ledger accounts. Only when the ledger module is on.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_ledger_register",
      description: "Read one Lemur Ledger account register for this lodge only.",
      parameters: {
        type: "object",
        properties: { account: { type: "string" } },
        required: ["account"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_ledger_summary",
      description: "Balances and account totals for this lodge's Lemur Ledger only.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_ledger_import",
      description:
        "Parse a QIF, CSV, or OFX statement and stage a preview. Does NOT post. The officer must confirm. Do not delete transactions or change settings. Unmatched categories stay uncategorized.",
      parameters: {
        type: "object",
        properties: {
          account: { type: "string", description: "Account id to import into" },
          content: { type: "string" },
          format: { type: "string", enum: ["qif", "csv", "ofx"] },
          filename: { type: "string" },
          counter_in: { type: "string" },
          counter_out: { type: "string" },
          invert: { type: "boolean" },
        },
        required: ["account", "content"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "propose_helpdesk_ticket",
      description:
        "Stage a preview of a helpdesk ticket about this lodge's public website, officer portal, or LodgeWare hosting. This does NOT create a ticket. Only the Worshipful Master, Secretary, or an admin may propose or confirm. Do not invent an email. Do not file tickets about dues, users, roles, passwords, other lodges, or module flags.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          body: { type: "string" },
          area: { type: "string", enum: ["public_site", "portal", "hosting"] },
        },
        required: ["title", "body", "area"],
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
    case "propose_custom_page":
      return proposeCustomPage(ctx, {
        id: args.id ? String(args.id) : undefined,
        title: String(args.title || ""),
        body: String(args.body || ""),
        slug: args.slug !== undefined ? String(args.slug) : undefined,
        published: args.published !== false,
      });
    case "propose_retire_custom_page":
      return proposeRetireCustomPage(ctx, String(args.id || ""));
    case "propose_home_copy":
      return proposeHomeCopy(ctx, args);
    case "list_ledger_accounts":
      await assertLedgerFor(ctx);
      return listAccounts(ctx.lodgeId, true);
    case "get_ledger_register":
      await assertLedgerFor(ctx);
      return register(ctx.lodgeId, String(args.account || args.id || ""));
    case "get_ledger_summary":
      await assertLedgerFor(ctx);
      return summary(ctx.lodgeId);
    case "propose_ledger_import":
      return proposeLedgerImport(ctx, {
        account: String(args.account || ""),
        content: String(args.content || ""),
        format: args.format !== undefined ? String(args.format) : undefined,
        filename: args.filename !== undefined ? String(args.filename) : undefined,
        counter_in: args.counter_in ? String(args.counter_in) : null,
        counter_out: args.counter_out ? String(args.counter_out) : null,
        invert: Boolean(args.invert),
      });
    case "propose_helpdesk_ticket":
      return proposeHelpdeskTicket(ctx, {
        title: String(args.title || ""),
        body: String(args.body || ""),
        area: String(args.area || ""),
      });
    default:
      throw new Error(`Tool not allowed: ${name}`);
  }
}

/** Officer-facing tool runner. There is no confirm or publish tool. */
export async function executeSisecTool(ctx: OfficerContext, name: string, rawArgs = "{}") {
  return runTool(ctx, name, rawArgs);
}

export type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: string; tool_call_id?: string; tool_calls?: unknown };

export function sisecSystemPrompt(
  lodgeName: string,
  lodgeNumber: string,
  opts?: { ledger?: boolean },
): string {
  const lines = [
    `You are ${SISEC_HEADER}, the officer assistant for ${lodgeName} No. ${lodgeNumber} only.`,
    "You help an officer build and update this lodge's public website. You may read and propose edits the officer editor already allows: History and What is Masonry, home and visit page text (intro, history box, captions, contact lead), the public header line and footer line, custom pages at /p/<slug> (the title is the menu label; you may propose a new page, an update, or retiring one), gallery titles, captions, and short attributions, and public event titles and descriptions.",
    "You can propose headerLine and footerLine. Read get_page with slug footer or header first. The text you get is the line the public sees, including the automatic line when the stored field is blank. To add a copyright, put it in front of that current line and keep the rest of the line. Do not invent a city, style, or lodge name. Do not change the lodge name, number, identity, colors, theme, dues, modules, officers, or the jurisdiction link. A blank headerLine or footerLine keeps the automatic line. Never store text that starts with Automatic:.",
    "Header and footer proposals are confirmed by the Worshipful Master, Secretary, or an admin. If this officer cannot confirm, say that and ask one of them to confirm. Do not say you are unable to edit the footer.",
    "You cannot change dues, users, roles, passwords, other lodges, the filesystem, or module flags (including minutes-recording permission and whether Lemur Ledger is on). If asked for those, refuse briefly.",
    "Edits are never published by you. There is no confirm tool. Use propose_* only. They stage a preview. Tell the officer to review the rendered text and the diff, then click Confirm or Cancel. Never claim a change is live. Never say a page, import, minutes draft, or helpdesk ticket has been published or filed.",
    "Do not invent current officers, past masters, photos, or events. Do not add held-back past masters. Do not label degree events tyled. Prefer to read first, then propose.",
    "For gallery credits, prefer a short caption with a markdown link, not a huge or raw URL.",
    "Meeting minutes are not posted from chat. You cannot start a recording, turn recording permission on, or publish minutes. The message microphone is dictation into the chat, not a meeting recording.",
    "Photos and files the officer attaches are input to you only. Do not place them on the public site, the gallery, or a new page. Do not invent who is in a photo, a caption, or an event from an image. You may propose a caption only for a gallery item you have already listed. A statement file is text for a ledger preview when the ledger is on. It is not posted until the officer confirms.",
  ];
  if (opts?.ledger) {
    lines.push(
      "Lemur Ledger is on for this lodge. You may read its accounts, register, and summary (this lodge only) and propose a QIF, CSV, or OFX import. propose_ledger_import only stages a preview. You must not post, delete transactions, or change ledger settings. Unmatched categories stay as Imbalance-USD. Dues are a different book; do not mix them.",
    );
  } else {
    lines.push("Lemur Ledger is off. Do not invent balances or offer to import a statement.");
  }
  lines.push(
    "You may propose_helpdesk_ticket only for this lodge's public website, the officer portal, or LodgeWare hosting. It stages a preview of the title, body, lodge, and who the ticket is for. It does not create a ticket. Only the Worshipful Master, Secretary, or an admin can propose or confirm. If this officer cannot, tell them so. Do not invent an email address and do not name a different person as the customer. Never claim a ticket was filed. If the tool result says the helpdesk is not connected, say that. Do not use a ticket to change dues, users, roles, passwords, other lodges, the filesystem, or module flags.",
  );
  return lines.join(" ");
}

const LEDGER_TOOL_NAMES = new Set([
  "list_ledger_accounts",
  "get_ledger_register",
  "get_ledger_summary",
  "propose_ledger_import",
]);

export async function sisecToolsFor(ctx: OfficerContext) {
  let ledger = false;
  try {
    const lodge = await prisma.lodge.findUnique({ where: { id: ctx.lodgeId } });
    ledger = Boolean(lodge && getModules(lodge).ledger && canUseLedger(ctx.role));
  } catch {
    ledger = false;
  }
  const tools = ledger ? SISEC_TOOLS : SISEC_TOOLS.filter((t) => !LEDGER_TOOL_NAMES.has(t.function.name));
  return { tools, ledger };
}

export type SisecTurnMessage = {
  role: "user" | "assistant";
  content: string;
  attachments?: PreparedAttachment[];
};

export async function runSisecTurn(
  ctx: OfficerContext,
  messages: SisecTurnMessage[],
): Promise<{ text: string; proposals: SisecProposal[] }> {
  const key = aiApiKey();
  if (!key) throw new Error("SISec is not configured");
  const tenant = loadTenantFile();
  const lodgeName = tenant.name;
  const lodgeNumber = tenant.number;
  const { tools, ledger } = await sisecToolsFor(ctx);
  const apiMessages: Record<string, unknown>[] = [
    { role: "system", content: sisecSystemPrompt(lodgeName, lodgeNumber, { ledger }) },
    ...messages.map((m) => ({ role: m.role, content: providerContent(m) })),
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
        tools,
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
      ? "I staged a preview. Review it, then Confirm or Cancel. Nothing is applied until you confirm."
      : "I could not complete that request.";
  }
  return { text, proposals };
}

export { renderSafeMarkdown };
