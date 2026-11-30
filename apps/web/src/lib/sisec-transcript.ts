/**
 * Pure helpers for SISec chat history.
 * Safe to import from the browser. No database and no photo bytes.
 */

export const SISEC_THREAD_COOKIE = "sisec_thread";

export type SisecStoredAttachment = {
  name: string;
  kind: "image" | "file";
  thumb?: string;
};

export type SisecOutcome = {
  id: string;
  status: string;
  kind: string;
  summary: string;
  expiresAt?: string;
};

export type SisecTranscriptMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachments: SisecStoredAttachment[];
  outcomes: SisecOutcome[];
  createdAt: string;
};

export type SisecThreadSummary = {
  id: string;
  title: string;
  updatedAt: string;
};

const THREAD_ID = /^[a-z0-9_-]{8,40}$/i;

export function sisecDraftKey(userId: string, threadId: string | null): string {
  return `lw-sisec-draft:${userId}:${threadId || "new"}`;
}

export function sisecActiveKey(userId: string): string {
  return `lw-sisec-active:${userId}`;
}

export function sisecThreadCookieHeader(value: string): string {
  return `${SISEC_THREAD_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=34560000; SameSite=Lax`;
}

/** Cookie value: a thread id, "new", or null when it should be ignored. */
export function parseThreadCookie(raw: string | undefined | null): string | "new" | null {
  if (!raw) return null;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (value === "new") return "new";
  if (THREAD_ID.test(value)) return value;
  return null;
}

export function isSisecThreadId(value: string): boolean {
  return THREAD_ID.test(value);
}

/** Prior-turn photos and files become short placeholders. The original bytes are not repeated. */
export function modelHistoryContent(
  content: string,
  attachments: { name: string; kind: "image" | "file" }[],
): string {
  const notes = attachments.map((a) =>
    a.kind === "image" ? `[photo: ${a.name}]` : `[file: ${a.name}]`,
  );
  const base = content.trim();
  const extra = notes.filter((note) => note && !base.includes(note));
  return [base, ...extra].filter(Boolean).join("\n").slice(0, 8000);
}

export function threadTitle(content: string, attachments: { name: string }[]): string {
  const text = content.replace(/\s+/g, " ").trim();
  const base = text || attachments[0]?.name || "Chat";
  return base.slice(0, 80);
}

/**
 * Status text for a proposal that is no longer waiting.
 * A still-pending preview returns null so history does not draw a Confirm button.
 * The waiting cards come from SisecPendingChange, not from this line.
 */
export function visibleOutcomeLine(outcome: {
  status: string;
  kind: string;
  expiresAt?: string;
}): string | null {
  const expired =
    outcome.status === "expired" ||
    (outcome.status === "pending" &&
      Boolean(outcome.expiresAt) &&
      Date.parse(outcome.expiresAt || "") <= Date.now());
  if (outcome.status === "pending" && !expired) return null;
  if (expired) return "This preview expired. Nothing was published.";
  if (outcome.status === "confirmed") {
    return outcome.kind === "ledger_import"
      ? "Posted to Lemur Ledger after your confirmation."
      : "Published after your confirmation.";
  }
  if (outcome.status === "cancelled") return "Discarded. Nothing live was changed.";
  return null;
}

/** Only a small image data URL may be used as a saved thumb. */
export function safeThumb(value: string | undefined | null): string | undefined {
  if (!value || value.length > 40_000) return;
  if (!/^data:image\/(jpeg|png|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return;
  return value;
}
