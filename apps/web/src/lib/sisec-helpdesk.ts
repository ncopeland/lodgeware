/**
 * SISec helpdesk preview. Nothing is sent to Zammad until confirm.
 * Worshipful Master, Secretary, and admin only — the same gate as website settings.
 */
import { prisma } from "@/lib/db";
import type { OfficerContext } from "@/lib/officer-auth";
import { canManageSiteSettings } from "@/lib/roles";
import {
  TITLE_MAX,
  escapeHtml,
  renderSafeMarkdown,
  sanitizeMultiline,
  sanitizePlainText,
} from "@/lib/content-sanitize";
import { clearTenantCache, loadTenantFile } from "@/lib/tenant";
import { fileWebsiteTicket, helpdeskStatus, type FiledTicket } from "@/lib/zammad";

export const HELPDESK_DENIED =
  "Only the Worshipful Master, Secretary, or an admin can file a helpdesk ticket from SISec.";

export const HELPDESK_SCOPE =
  "Helpdesk tickets from SISec are only for the public website, the officer portal, or LodgeWare hosting.";

const BODY_MAX = 8000;

export const HELPDESK_AREAS = {
  public_site: "Public website",
  portal: "Officer portal",
  hosting: "LodgeWare hosting",
} as const;

export type HelpdeskArea = keyof typeof HELPDESK_AREAS;

export function assertCanFileHelpdesk(ctx: OfficerContext) {
  if (!canManageSiteSettings(ctx.role)) throw new Error(HELPDESK_DENIED);
}

function isArea(value: string): value is HelpdeskArea {
  return Object.prototype.hasOwnProperty.call(HELPDESK_AREAS, value);
}

function roleLabel(role: string): string {
  if (role === "wm") return "Worshipful Master";
  if (role === "secretary") return "Secretary";
  if (role === "admin") return "admin";
  return role;
}

function displayEmail(email: string): string {
  return email.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
}

function lodgeLine(): string {
  clearTenantCache();
  const tenant = loadTenantFile();
  const name = sanitizePlainText(tenant.name || "This lodge", 200);
  const number = sanitizePlainText(tenant.number || "", 40);
  const place = [tenant.city, tenant.state]
    .map((part) => sanitizePlainText(part || "", 80))
    .filter(Boolean)
    .join(", ");
  const titled = number ? `${name} No. ${number}` : name;
  return place ? `${titled} — ${place}` : titled;
}

async function filedBy(ctx: OfficerContext): Promise<string> {
  const user = await prisma.user.findFirst({
    where: { id: ctx.userId, lodgeId: ctx.lodgeId },
    select: { name: true },
  });
  const name = sanitizePlainText(user?.name || "", 120);
  const email = displayEmail(ctx.email);
  const role = roleLabel(ctx.role);
  if (name && email) return `${name} <${email}> (${role})`;
  if (email) return `${email} (${role})`;
  return role;
}

function websiteTicketNote(input: {
  lodge: string;
  area: string;
  filedBy: string;
  message: string;
  origin: FiledTicket["origin"];
  ambiguous: boolean;
}): string {
  const origin =
    input.origin === "officer"
      ? "Origin: the signed-in officer's own helpdesk user."
      : "Origin: LodgeWare/SISec. No helpdesk user matched the signed-in officer, so this was not filed as a new or guessed customer.";
  const lines = [
    "LodgeWare / SISec",
    "An officer asked the LodgeWare helpdesk about this lodge's website. LodgeWare did not send email.",
    `Lodge: ${input.lodge}`,
    `Area: ${input.area}`,
    `Filed by: ${input.filedBy}`,
    origin,
  ];
  if (input.ambiguous) {
    lines.push("The officer email matched more than one helpdesk user, so none of them was selected.");
  }
  lines.push("", input.message);
  return lines.join("\n");
}

export async function buildHelpdeskProposal(
  ctx: OfficerContext,
  input: { title: string; body: string; area: string },
) {
  assertCanFileHelpdesk(ctx);
  const areaKey = input.area.trim();
  if (!isArea(areaKey)) throw new Error(HELPDESK_SCOPE);
  const title = sanitizePlainText(input.title, TITLE_MAX);
  const body = sanitizeMultiline(input.body, BODY_MAX);
  if (!title || !body) throw new Error("A helpdesk ticket needs a title and a description of the website work.");
  const lodge = lodgeLine();
  const who = await filedBy(ctx);
  const area = HELPDESK_AREAS[areaKey];
  const forWhom = `LodgeWare helpdesk, filed by ${who}`;
  const status = helpdeskStatus();
  const notReady =
    status === "ready"
      ? ""
      : status === "invalid"
        ? "<p>The helpdesk address on this server is not usable. Confirm will not file a ticket.</p>"
        : "<p>The helpdesk is not connected. Confirm will not file a ticket.</p>";
  const summary =
    status === "ready"
      ? `Preview helpdesk ticket: ${title}. Not filed.`
      : `Preview helpdesk ticket: ${title}. The helpdesk is not connected, so Confirm will not file it.`;
  return {
    targetId: areaKey,
    summary,
    before: { title: "", body: "", lodge: "", forWhom: "", area: "" },
    after: { title, body, lodge, forWhom, area, areaKey },
    previewHtml:
      `<p><strong>Title:</strong> ${escapeHtml(title)}</p>` +
      `<p><strong>Lodge:</strong> ${escapeHtml(lodge)}</p>` +
      `<p><strong>For:</strong> ${escapeHtml(forWhom)}</p>` +
      `<p><strong>Area:</strong> ${escapeHtml(area)}</p>` +
      `<p>Nothing is filed until you confirm.</p>` +
      notReady +
      renderSafeMarkdown(body),
  };
}

function stagedText(after: Record<string, unknown>, key: string, max: number, multiline = false): string {
  const raw = typeof after[key] === "string" ? after[key] : "";
  return multiline ? sanitizeMultiline(raw, max) : sanitizePlainText(raw, max);
}

export async function applyStagedHelpdeskTicket(
  ctx: OfficerContext,
  pendingId: string,
  after: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  assertCanFileHelpdesk(ctx);
  const areaKey = typeof after.areaKey === "string" ? after.areaKey : "";
  if (!isArea(areaKey)) throw new Error(`${HELPDESK_SCOPE} No ticket was filed.`);
  const title = stagedText(after, "title", TITLE_MAX);
  const body = stagedText(after, "body", BODY_MAX, true);
  if (!title || !body) throw new Error("This preview has no title or description. No ticket was filed.");
  const alreadyFiled = after.helpdeskFiled === true;
  let existingTicketId: number | null = null;
  if (alreadyFiled) {
    const raw = after.ticketId;
    const id =
      typeof raw === "number" && Number.isInteger(raw) && raw > 0
        ? raw
        : typeof raw === "string" && /^[1-9][0-9]{0,11}$/.test(raw)
          ? Number(raw)
          : null;
    if (!id) {
      throw new Error("This preview was already sent to the helpdesk but has no ticket id. No new ticket was filed.");
    }
    existingTicketId = id;
  }
  const lodge = lodgeLine();
  const who = await filedBy(ctx);
  const area = HELPDESK_AREAS[areaKey];
  const forWhom = `LodgeWare helpdesk, filed by ${who}`;
  const existingOrigin = after.origin === "officer" || after.origin === "lodgeware" ? after.origin : null;
  const filed = await fileWebsiteTicket({
    title,
    articleBody: (choice) =>
      websiteTicketNote({
        lodge,
        area,
        filedBy: who,
        message: body,
        origin: choice.origin,
        ambiguous: choice.ambiguous,
      }),
    officerEmail: ctx.email,
    existingTicketId,
    existingOrigin,
  });
  const enriched: Record<string, unknown> = {
    title,
    body,
    lodge,
    forWhom,
    area,
    areaKey,
    ticketId: filed.ticketId,
    ticketNumber: filed.ticketNumber,
    state: filed.state,
    origin: filed.origin,
    helpdeskFiled: true,
  };
  const saved = await prisma.sisecPendingChange.updateMany({
    where: { id: pendingId, lodgeId: ctx.lodgeId, userId: ctx.userId, status: "pending" },
    data: { afterJson: JSON.stringify(enriched) },
  });
  if (saved.count !== 1) {
    const label = filed.ticketNumber || String(filed.ticketId);
    throw new Error(`Helpdesk ticket ${label} was filed, but the preview was no longer pending. Do not file it again.`);
  }
  return enriched;
}
