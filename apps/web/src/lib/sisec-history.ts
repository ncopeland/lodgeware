/**
 * Server store for one officer's SISec chats.
 * Every read and write is scoped to that officer and that lodge.
 * Proposal status is always read from SisecPendingChange.
 */
import { prisma } from "@/lib/db";
import type { OfficerContext } from "@/lib/officer-auth";
import {
  compactImageDataUrl,
  safeAttachmentName,
  type PreparedAttachment,
} from "@/lib/sisec-attachments";
import {
  isSisecThreadId,
  modelHistoryContent,
  safeThumb,
  threadTitle,
  type SisecOutcome,
  type SisecStoredAttachment,
  type SisecThreadSummary,
  type SisecTranscriptMessage,
} from "@/lib/sisec-transcript";

export class SisecHistoryError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "SisecHistoryError";
    this.status = status;
  }
}

export type HistoryTurnMessage = {
  role: "user" | "assistant";
  content: string;
  attachments?: PreparedAttachment[];
};

export type HistoryProposalRef = {
  id: string;
  kind: string;
  summary: string;
  status: string;
  expiresAt: string;
};

const USER_MAX = 8000;
const ASSISTANT_MAX = 20_000;
const THREAD_LIST = 50;
const MESSAGE_CAP = 400;
const MODEL_PRIOR = 15;

type MessageRow = {
  id: string;
  role: string;
  content: string;
  attachmentsJson: string;
  proposalIdsJson: string;
  createdAt: Date;
};

function clip(text: string, max: number): string {
  return text.replace(/\u0000/g, "").trim().slice(0, max);
}

export function parseStoredAttachments(json: string): SisecStoredAttachment[] {
  try {
    const raw = JSON.parse(json) as unknown;
    if (!Array.isArray(raw)) return [];
    const out: SisecStoredAttachment[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const rec = item as { name?: unknown; kind?: unknown; thumb?: unknown };
      const name = typeof rec.name === "string" ? rec.name.slice(0, 120) : "";
      if (!name) continue;
      const kind = rec.kind === "image" ? "image" : "file";
      const thumb = kind === "image" && typeof rec.thumb === "string" ? safeThumb(rec.thumb) : undefined;
      out.push(thumb ? { name, kind, thumb } : { name, kind });
    }
    return out;
  } catch {
    return [];
  }
}

function parseProposalIds(json: string): string[] {
  try {
    const raw = JSON.parse(json) as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((id): id is string => typeof id === "string" && isSisecThreadId(id))
      .slice(0, 20);
  } catch {
    return [];
  }
}

/** Keep filenames and a small thumb. Drop original photo bytes and file text. */
export function storedAttachments(
  prepared: PreparedAttachment[],
  thumbs: { name?: unknown; dataUrl?: unknown }[] | undefined,
): SisecStoredAttachment[] {
  const queue = new Map<string, string[]>();
  for (const thumb of thumbs || []) {
    const name = safeAttachmentName(String(thumb.name || ""));
    const dataUrl = typeof thumb.dataUrl === "string" ? compactImageDataUrl(thumb.dataUrl) : undefined;
    if (!dataUrl) continue;
    const list = queue.get(name) || [];
    list.push(dataUrl);
    queue.set(name, list);
  }
  return prepared.map((item) => {
    const kind = item.kind === "image" ? "image" : "file";
    const stored: SisecStoredAttachment = { name: item.name, kind };
    if (kind === "image") {
      const thumb = queue.get(item.name)?.shift();
      if (thumb) stored.thumb = thumb;
    }
    return stored;
  });
}

function toSummary(row: { id: string; title: string; updatedAt: Date }): SisecThreadSummary {
  return {
    id: row.id,
    title: row.title || "Chat",
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMessage(row: MessageRow, outcomes: SisecOutcome[]): SisecTranscriptMessage {
  const role = row.role === "assistant" ? "assistant" : "user";
  return {
    id: row.id,
    role,
    content: row.content,
    attachments: role === "user" ? parseStoredAttachments(row.attachmentsJson) : [],
    outcomes: role === "assistant" ? outcomes : [],
    createdAt: row.createdAt.toISOString(),
  };
}

async function outcomesFor(
  ctx: OfficerContext,
  rows: MessageRow[],
): Promise<Map<string, SisecOutcome[]>> {
  const ids = [...new Set(rows.flatMap((row) => parseProposalIds(row.proposalIdsJson)))];
  const found = new Map<string, SisecOutcome>();
  if (ids.length) {
    const pending = await prisma.sisecPendingChange.findMany({
      where: { id: { in: ids }, lodgeId: ctx.lodgeId, userId: ctx.userId },
      select: { id: true, status: true, kind: true, summary: true, expiresAt: true },
    });
    for (const row of pending) {
      found.set(row.id, {
        id: row.id,
        status: row.status,
        kind: row.kind,
        summary: row.summary,
        expiresAt: row.expiresAt.toISOString(),
      });
    }
  }
  const byMessage = new Map<string, SisecOutcome[]>();
  for (const row of rows) {
    const outcomes = parseProposalIds(row.proposalIdsJson)
      .map((id) => found.get(id))
      .filter((item): item is SisecOutcome => Boolean(item));
    byMessage.set(row.id, outcomes);
  }
  return byMessage;
}

export async function listSisecThreads(ctx: OfficerContext): Promise<SisecThreadSummary[]> {
  const rows = await prisma.sisecThread.findMany({
    where: { lodgeId: ctx.lodgeId, userId: ctx.userId },
    orderBy: { updatedAt: "desc" },
    take: THREAD_LIST,
    select: { id: true, title: true, updatedAt: true },
  });
  return rows.map(toSummary);
}

export async function getSisecThread(
  ctx: OfficerContext,
  threadId: string,
): Promise<{ thread: SisecThreadSummary; messages: SisecTranscriptMessage[] } | null> {
  if (!isSisecThreadId(threadId)) return null;
  const thread = await prisma.sisecThread.findFirst({
    where: { id: threadId, lodgeId: ctx.lodgeId, userId: ctx.userId },
  });
  if (!thread) return null;
  const rows = await prisma.sisecMessage.findMany({
    where: { threadId: thread.id, lodgeId: ctx.lodgeId, userId: ctx.userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MESSAGE_CAP,
  });
  rows.reverse();
  const outcomes = await outcomesFor(ctx, rows);
  return {
    thread: toSummary(thread),
    messages: rows.map((row) => toMessage(row, outcomes.get(row.id) || [])),
  };
}

/** Latest thread, the requested one when it belongs to this officer, or a blank new chat. */
export async function loadOfficerHistory(
  ctx: OfficerContext,
  wanted: string | "new" | null,
): Promise<{ threads: SisecThreadSummary[]; threadId: string | null; messages: SisecTranscriptMessage[] }> {
  const threads = await listSisecThreads(ctx);
  if (wanted === "new") return { threads, threadId: null, messages: [] };
  const id = wanted && threads.some((thread) => thread.id === wanted) ? wanted : threads[0]?.id || null;
  if (!id) return { threads, threadId: null, messages: [] };
  const full = await getSisecThread(ctx, id);
  if (!full) return { threads, threadId: null, messages: [] };
  return { threads, threadId: full.thread.id, messages: full.messages };
}

async function messagesForModel(ctx: OfficerContext, threadId: string): Promise<HistoryTurnMessage[]> {
  const rows = await prisma.sisecMessage.findMany({
    where: { threadId, lodgeId: ctx.lodgeId, userId: ctx.userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MODEL_PRIOR,
  });
  rows.reverse();
  const out: HistoryTurnMessage[] = [];
  for (const row of rows) {
    if (row.role !== "user" && row.role !== "assistant") continue;
    const content =
      row.role === "user"
        ? modelHistoryContent(row.content, parseStoredAttachments(row.attachmentsJson))
        : clip(row.content, USER_MAX);
    if (!content) continue;
    out.push({ role: row.role, content });
  }
  return out;
}

async function requireOwnedThread(ctx: OfficerContext, threadId: string) {
  if (!isSisecThreadId(threadId)) {
    throw new SisecHistoryError("That chat was not found.", 404);
  }
  const row = await prisma.sisecThread.findFirst({
    where: { id: threadId, lodgeId: ctx.lodgeId, userId: ctx.userId },
  });
  if (!row) throw new SisecHistoryError("That chat was not found.", 404);
  return row;
}

/**
 * Run one turn. The model sees stored history plus this message.
 * User and assistant rows are written only after the model returns.
 * A thrown model error leaves the database unchanged.
 */
export async function recordSisecTurn(
  ctx: OfficerContext,
  input: {
    threadId?: string | null;
    content: string;
    attachments: PreparedAttachment[];
    thumbs?: { name?: unknown; dataUrl?: unknown }[];
  },
  run: (messages: HistoryTurnMessage[]) => Promise<{ text: string; proposals?: HistoryProposalRef[] }>,
): Promise<{
  persisted: boolean;
  text: string;
  proposals: HistoryProposalRef[];
  thread: SisecThreadSummary | null;
  userMessage: SisecTranscriptMessage | null;
  assistantMessage: SisecTranscriptMessage | null;
}> {
  const content = clip(input.content || "", USER_MAX);
  if (!content && input.attachments.length === 0) {
    throw new SisecHistoryError("Write a message or add a file.", 400);
  }
  const threadId = input.threadId || null;
  let prior: HistoryTurnMessage[] = [];
  if (threadId) {
    await requireOwnedThread(ctx, threadId);
    prior = await messagesForModel(ctx, threadId);
  }
  const modelMessages = [
    ...prior,
    { role: "user" as const, content, attachments: input.attachments },
  ].slice(-16);
  const result = await run(modelMessages);
  const proposals = (result.proposals || []).slice(0, 20);
  const text = clip(result.text || "", ASSISTANT_MAX);
  try {
    const saved = await saveCompletedTurn(ctx, {
      threadId,
      content,
      attachments: storedAttachments(input.attachments, input.thumbs),
      assistantText: text,
      proposals,
    });
    return { persisted: true, text, proposals, ...saved };
  } catch {
    // The model may already have staged a preview. Do not claim the transcript was saved.
    return {
      persisted: false,
      text,
      proposals,
      thread: null,
      userMessage: null,
      assistantMessage: null,
    };
  }
}

async function saveCompletedTurn(
  ctx: OfficerContext,
  input: {
    threadId: string | null;
    content: string;
    attachments: SisecStoredAttachment[];
    assistantText: string;
    proposals: HistoryProposalRef[];
  },
): Promise<{
  thread: SisecThreadSummary;
  userMessage: SisecTranscriptMessage;
  assistantMessage: SisecTranscriptMessage;
}> {
  const title = threadTitle(input.content, input.attachments);
  const proposalIds = input.proposals.map((item) => item.id).filter((id) => isSisecThreadId(id));
  const saved = await prisma.$transaction(async (tx) => {
    let thread = input.threadId
      ? await tx.sisecThread.findFirst({
          where: { id: input.threadId, lodgeId: ctx.lodgeId, userId: ctx.userId },
        })
      : null;
    if (input.threadId && !thread) {
      throw new SisecHistoryError("That chat was not found.", 404);
    }
    const nextTitle = thread?.title || title;
    if (!thread) {
      thread = await tx.sisecThread.create({
        data: { lodgeId: ctx.lodgeId, userId: ctx.userId, title: nextTitle },
      });
    } else {
      thread = await tx.sisecThread.update({
        where: { id: thread.id },
        data: { title: nextTitle },
      });
    }
    const started = new Date();
    const userRow = await tx.sisecMessage.create({
      data: {
        threadId: thread.id,
        lodgeId: ctx.lodgeId,
        userId: ctx.userId,
        role: "user",
        content: input.content,
        attachmentsJson: JSON.stringify(input.attachments),
        proposalIdsJson: "[]",
        createdAt: started,
      },
    });
    const assistantRow = await tx.sisecMessage.create({
      data: {
        threadId: thread.id,
        lodgeId: ctx.lodgeId,
        userId: ctx.userId,
        role: "assistant",
        content: input.assistantText,
        attachmentsJson: "[]",
        proposalIdsJson: JSON.stringify(proposalIds),
        createdAt: new Date(started.getTime() + 1),
      },
    });
    return { thread, userRow, assistantRow };
  });
  const outcomes: SisecOutcome[] = input.proposals
    .filter((item) => proposalIds.includes(item.id))
    .map((item) => ({
      id: item.id,
      status: item.status,
      kind: item.kind,
      summary: item.summary,
      expiresAt: item.expiresAt,
    }));
  return {
    thread: toSummary(saved.thread),
    userMessage: toMessage(saved.userRow, []),
    assistantMessage: toMessage(saved.assistantRow, outcomes),
  };
}
