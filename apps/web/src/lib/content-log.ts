import { prisma } from "@/lib/db";
import type { PrismaClient } from "@prisma/client";
import type { OfficerContext } from "@/lib/officer-auth";

export type ContentLogSource = "editor" | "ai_assistant";
export type ContentTargetType =
  | "page"
  | "gallery"
  | "event"
  | "settings"
  | "officer"
  | "minutes"
  | "document"
  | "roster"
  | "pipeline"
  | "chat"
  | "dues"
  | "ledger"
  | "helpdesk";

export async function logContentChange(opts: {
  ctx: OfficerContext;
  action: string;
  targetType: ContentTargetType;
  targetId: string;
  summary: string;
  before?: unknown;
  after?: unknown;
  source?: ContentLogSource;
  client?: PrismaClient;
}) {
  const db = opts.client ?? prisma;
  await db.contentChangeLog.create({
    data: {
      lodgeId: opts.ctx.lodgeId,
      userId: opts.ctx.userId,
      userEmail: opts.ctx.email,
      action: opts.action,
      targetType: opts.targetType,
      targetId: opts.targetId,
      summary: opts.summary.slice(0, 500),
      beforeJson: opts.before ? JSON.stringify(opts.before) : null,
      afterJson: opts.after ? JSON.stringify(opts.after) : null,
      source: opts.source ?? "editor",
    },
  });
}
