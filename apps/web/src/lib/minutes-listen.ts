/**
 * Meeting minutes by listening.
 *
 * Recording is impossible unless an officer has stored that this lodge's
 * rules permit it. The flag defaults off. Starting a recording is a separate
 * officer action; nothing records by itself.
 *
 * Audio is never written to disk. Transcription uses only the lodge's
 * configured AI (AI_API_KEY / XAI_API_KEY and AI_BASE_URL). The result is a
 * draft. Publishing into MinutesDoc requires the existing minutes permission.
 */
import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { OfficerContext } from "@/lib/officer-auth";
import { canWriteMinutes } from "@/lib/roles";
import { aiApiKey, aiBaseUrl, aiChatCompletionsUrl, aiConfigured, aiModel } from "@/lib/ai-provider";
import { logContentChange } from "@/lib/content-log";

export type Db = PrismaClient;

export const MINUTES_KINDS = ["stated", "special", "emergent"] as const;
export type MinutesKind = (typeof MINUTES_KINDS)[number];

export class MinutesListenError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function normalizeMinutesKind(raw: string | null | undefined): MinutesKind {
  const k = (raw || "").trim().toLowerCase();
  if (k === "special" || k === "emergent") return k;
  return "stated";
}

/** Drop a "tyled" label. The draft must not invent one. */
export function guardMinutesText(text: string): string {
  return text.replace(/\btyled\b/gi, "[not stated in the transcript]");
}

export function audioTranscriptionBlocker(): string | null {
  if (!aiConfigured()) {
    return (
      "No AI API key is configured for this lodge (AI_API_KEY or XAI_API_KEY). " +
      "The recording was not sent anywhere. Keep or discard it on this device."
    );
  }
  return null;
}

export function transcribeModel(): string {
  return process.env.AI_TRANSCRIBE_MODEL?.trim() || "whisper-1";
}

export function aiTranscriptionsUrl(): string {
  return `${aiBaseUrl()}/audio/transcriptions`;
}

const STRUCTURE_PROMPT = [
  "You turn a lodge meeting transcript into draft minutes.",
  "Reply with JSON only: {\"title\": string, \"meetingDate\": \"YYYY-MM-DD\", \"kind\": \"stated\"|\"special\"|\"emergent\", \"summary\": string}.",
  "kind is stated, special, or emergent. Never use the word tyled. Do not label degree work.",
  "Do not invent ritual, obligations, who was present, or how anyone voted.",
  "If a name, motion, or vote is unclear, write that the transcript is unclear instead of guessing.",
  "This is a draft. Do not say it has been approved or published.",
].join(" ");

export function minutesStructurePrompt(): string {
  return STRUCTURE_PROMPT;
}

export function fallbackMinutesDraft(transcript: string, recordedAt: Date) {
  const clean = guardMinutesText(transcript).trim();
  const unclear = clean.length < 20;
  const summary = unclear
    ? "The recording was unclear. No names, votes, or actions were drafted from it."
    : [
        "Draft only. Not published.",
        "Unclear names and votes were not guessed. Do not treat this as a record of who was present.",
        "",
        clean,
      ].join("\n");
  return {
    title: "Draft minutes",
    meetingDate: recordedAt.toISOString().slice(0, 10),
    kind: "stated" as MinutesKind,
    summary: guardMinutesText(summary),
  };
}

export function parseStructuredMinutes(raw: string, transcript: string, recordedAt: Date) {
  const fallback = fallbackMinutesDraft(transcript, recordedAt);
  try {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return fallback;
    const data = JSON.parse(raw.slice(start, end + 1)) as {
      title?: string;
      meetingDate?: string;
      kind?: string;
      summary?: string;
    };
    const title = guardMinutesText(String(data.title || "").trim()).slice(0, 200) || fallback.title;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(data.meetingDate || ""))
      ? String(data.meetingDate)
      : fallback.meetingDate;
    const summary = guardMinutesText(String(data.summary || "").trim()) || fallback.summary;
    return { title, meetingDate: date, kind: normalizeMinutesKind(data.kind), summary };
  } catch {
    return fallback;
  }
}

export async function transcribeConfiguredAudio(
  buf: Buffer,
  mime: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const block = audioTranscriptionBlocker();
  if (block) throw new MinutesListenError(block);
  if (!buf.length) throw new MinutesListenError("The recording was empty.");
  if (buf.length > 25 * 1024 * 1024) throw new MinutesListenError("The recording is larger than 25 MB.");
  const form = new FormData();
  const type = mime || "audio/webm";
  form.append("file", new Blob([new Uint8Array(buf)], { type }), "meeting.webm");
  form.append("model", transcribeModel());
  let res: Response;
  try {
    res = await fetchImpl(aiTranscriptionsUrl(), {
      method: "POST",
      headers: { Authorization: `Bearer ${aiApiKey()}` },
      body: form,
    });
  } catch {
    throw new MinutesListenError(
      "This lodge's AI provider could not be reached for transcription. Nothing was stored. Keep or discard the recording on this device.",
    );
  }
  if (!res.ok) {
    throw new MinutesListenError(
      `This lodge's AI provider cannot transcribe audio (HTTP ${res.status}). Nothing was stored. Keep or discard the recording on this device.`,
    );
  }
  const data = (await res.json().catch(() => ({}))) as { text?: string };
  const text = typeof data.text === "string" ? data.text.trim() : "";
  if (!text) {
    throw new MinutesListenError(
      "The AI provider returned an empty transcript. Nothing was stored. Keep or discard the recording on this device.",
    );
  }
  return text;
}

export async function structureMinutesTranscript(
  transcript: string,
  recordedAt: Date,
  fetchImpl: typeof fetch = fetch,
) {
  const block = audioTranscriptionBlocker();
  if (block) return fallbackMinutesDraft(transcript, recordedAt);
  try {
    const res = await fetchImpl(aiChatCompletionsUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${aiApiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: aiModel(),
        temperature: 0.2,
        messages: [
          { role: "system", content: STRUCTURE_PROMPT },
          { role: "user", content: transcript.slice(0, 20000) },
        ],
      }),
    });
    if (!res.ok) return fallbackMinutesDraft(transcript, recordedAt);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content || "";
    return parseStructuredMinutes(content, transcript, recordedAt);
  } catch {
    return fallbackMinutesDraft(transcript, recordedAt);
  }
}

async function lodgeRow(lodgeId: string, client: Db) {
  const lodge = await client.lodge.findUnique({ where: { id: lodgeId } });
  if (!lodge) throw new MinutesListenError("Lodge not found", 404);
  return lodge;
}

export async function startMinutesRecording(
  ctx: OfficerContext,
  userName: string | null,
  client: Db = prisma,
) {
  const lodge = await lodgeRow(ctx.lodgeId, client);
  if (!lodge.minutesRecordingAllowed) {
    throw new MinutesListenError(
      "This lodge has not allowed recording meetings to draft minutes.",
      403,
    );
  }
  const active = await client.minutesRecording.findFirst({
    where: { lodgeId: ctx.lodgeId, status: "recording" },
    orderBy: { startedAt: "desc" },
  });
  if (active) return active;
  return client.minutesRecording.create({
    data: {
      lodgeId: ctx.lodgeId,
      userId: ctx.userId,
      userEmail: ctx.email,
      userName,
      status: "recording",
    },
  });
}

export async function stopMinutesRecording(ctx: OfficerContext, client: Db = prisma) {
  const active = await client.minutesRecording.findFirst({
    where: { lodgeId: ctx.lodgeId, status: "recording" },
    orderBy: { startedAt: "desc" },
  });
  if (!active) return null;
  return client.minutesRecording.update({
    where: { id: active.id },
    data: { status: "stopped", stoppedAt: new Date() },
  });
}

export async function activeRecording(lodgeId: string, client: Db = prisma) {
  return client.minutesRecording.findFirst({
    where: { lodgeId, status: "recording" },
    orderBy: { startedAt: "desc" },
  });
}

export async function setMinutesRecordingAllowed(
  ctx: OfficerContext,
  allowed: boolean,
  confirmed: boolean,
  client: Db = prisma,
) {
  if (!canWriteMinutes(ctx.role)) {
    throw new MinutesListenError(
      "Only the Secretary, Worshipful Master, or an admin can change this.",
      403,
    );
  }
  if (allowed && !confirmed) {
    throw new MinutesListenError("Confirm that the lodge rules permit recording.");
  }
  return client.lodge.update({
    where: { id: ctx.lodgeId },
    data: allowed
      ? {
          minutesRecordingAllowed: true,
          minutesRecordingAllowedAt: new Date(),
          minutesRecordingAllowedBy: ctx.email,
        }
      : { minutesRecordingAllowed: false },
  });
}

export async function acceptRecordingAudio(opts: {
  ctx: OfficerContext;
  buf: Buffer;
  mime: string;
  recordedAt?: Date;
  client?: Db;
  fetchImpl?: typeof fetch;
}) {
  const client = opts.client ?? prisma;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const lodge = await lodgeRow(opts.ctx.lodgeId, client);
  if (!lodge.minutesRecordingAllowed) {
    throw new MinutesListenError(
      "This lodge has not allowed recording meetings to draft minutes.",
      403,
    );
  }
  const block = audioTranscriptionBlocker();
  if (block) throw new MinutesListenError(block);
  const transcript = await transcribeConfiguredAudio(opts.buf, opts.mime, fetchImpl);
  const recordedAt = opts.recordedAt ?? new Date();
  const draft = await structureMinutesTranscript(transcript, recordedAt, fetchImpl);
  const meetingDate = new Date(`${draft.meetingDate}T12:00:00.000Z`);
  return client.minutesDraft.create({
    data: {
      lodgeId: opts.ctx.lodgeId,
      authorId: opts.ctx.userId,
      title: draft.title,
      meetingDate,
      kind: draft.kind,
      summary: draft.summary,
      transcript: guardMinutesText(transcript),
      status: "draft",
    },
  });
}

export async function publishMinutesDraft(
  ctx: OfficerContext,
  draftId: string,
  edits: { title?: string; meetingDate?: string; kind?: string; summary?: string },
  client: Db = prisma,
) {
  if (!canWriteMinutes(ctx.role)) {
    throw new MinutesListenError(
      "Only the Secretary, Worshipful Master, or an admin can publish minutes.",
      403,
    );
  }
  const draft = await client.minutesDraft.findFirst({
    where: { id: draftId, lodgeId: ctx.lodgeId, status: "draft" },
  });
  if (!draft) throw new MinutesListenError("That draft is not available to publish.", 404);
  const title = guardMinutesText((edits.title ?? draft.title).trim()).slice(0, 200);
  if (!title) throw new MinutesListenError("Title is required");
  const dateRaw = edits.meetingDate || draft.meetingDate.toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) throw new MinutesListenError("Meeting date is required");
  const summary = guardMinutesText(edits.summary ?? draft.summary);
  const kind = normalizeMinutesKind(edits.kind ?? draft.kind);
  const doc = await client.minutesDoc.create({
    data: {
      lodgeId: ctx.lodgeId,
      authorId: ctx.userId,
      title,
      meetingDate: new Date(`${dateRaw}T12:00:00.000Z`),
      kind,
      summary,
    },
  });
  await client.minutesDraft.update({
    where: { id: draft.id },
    data: {
      status: "published",
      publishedId: doc.id,
      title,
      summary,
      kind,
      meetingDate: new Date(`${dateRaw}T12:00:00.000Z`),
    },
  });
  await logContentChange({
    ctx,
    action: "publish_minutes_draft",
    targetType: "minutes",
    targetId: doc.id,
    summary: `Published draft minutes “${title}”`,
    source: "editor",
    client,
  });
  return doc;
}

export async function discardMinutesDraft(ctx: OfficerContext, draftId: string, client: Db = prisma) {
  const draft = await client.minutesDraft.findFirst({
    where: { id: draftId, lodgeId: ctx.lodgeId, status: "draft" },
  });
  if (!draft) throw new MinutesListenError("That draft is not available.", 404);
  if (draft.authorId !== ctx.userId && !canWriteMinutes(ctx.role)) {
    throw new MinutesListenError("Forbidden", 403);
  }
  return client.minutesDraft.update({
    where: { id: draft.id },
    data: { status: "discarded" },
  });
}
