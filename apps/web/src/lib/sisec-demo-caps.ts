/**
 * SISec request and token caps for the Demo Secretary.
 * One call: checkAndRecord. Copy this file and that call onto a customized SISec route.
 * Defaults are 12 requests / 24,000 tokens per session and 40 / 80,000 per day.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { demoSessionId } from "@/lib/demo-session";
import { isDemoSecretaryEmail } from "@/lib/demo-access";
import { demoAutoLoginEnabled, type DemoEnv } from "@/lib/demo-mode";

export const DEMO_SISEC_SESSION_MESSAGE =
  "This demo session has reached its SISec limit. Start a new demo visit later.";
export const DEMO_SISEC_DAILY_MESSAGE =
  "This demo has reached its daily SISec limit. It resets tomorrow.";

type Usage = { requests: number; tokens: number };
type FileShape = Record<string, Usage>;

function flagInt(value: string | undefined, fallback: number): number {
  const n = Number((value ?? "").trim());
  if (!Number.isInteger(n) || n < 1) return fallback;
  return n;
}

function caps(env: DemoEnv) {
  return {
    sessionRequests: flagInt(env.DEMO_SISEC_SESSION_REQUESTS, 12),
    sessionTokens: flagInt(env.DEMO_SISEC_SESSION_TOKENS, 24_000),
    dailyRequests: flagInt(env.DEMO_SISEC_DAILY_REQUESTS, 40),
    dailyTokens: flagInt(env.DEMO_SISEC_DAILY_TOKENS, 80_000),
    reserveTokens: flagInt(env.DEMO_SISEC_RESERVE_TOKENS, 1_500),
  };
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(Array.from(text).length / 4));
}

function usagePath(): string {
  const root = process.env.UPLOAD_DIR?.trim() || path.join(process.cwd(), "uploads");
  return path.join(root, "demo-sisec-usage.json");
}

function load(): FileShape {
  try {
    const parsed = JSON.parse(readFileSync(usagePath(), "utf8")) as FileShape;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function save(data: FileShape) {
  const file = usagePath();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data));
}

function readUsage(data: FileShape, key: string): Usage {
  const row = data[key];
  if (!row || typeof row.requests !== "number" || typeof row.tokens !== "number") return { requests: 0, tokens: 0 };
  return { requests: row.requests, tokens: row.tokens };
}

function dayStamp(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Count one SISec call for the Demo Secretary. Other accounts are not counted.
 * Returns a visitor-facing message when a cap is already reached. Does not call the model.
 */
export async function checkAndRecord(opts: {
  request: Request;
  lodgeId: string;
  userId: string;
  email?: string | null;
  prompt: string;
  env?: DemoEnv;
  now?: Date;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const env = opts.env ?? process.env;
  if (!demoAutoLoginEnabled(env) || !isDemoSecretaryEmail(opts.email)) return { ok: true };
  const limits = caps(env);
  const sessionId = (await demoSessionId(opts.request, env.NEXTAUTH_SECRET)) || opts.userId;
  const data = load();
  const now = opts.now ?? new Date();
  const sessionKey = `${opts.lodgeId}:session:${sessionId}`;
  const dayKey = `${opts.lodgeId}:day:${dayStamp(now)}`;
  const add = estimateTokens(opts.prompt) + limits.reserveTokens;
  const session = {
    requests: readUsage(data, sessionKey).requests + 1,
    tokens: readUsage(data, sessionKey).tokens + add,
  };
  const daily = {
    requests: readUsage(data, dayKey).requests + 1,
    tokens: readUsage(data, dayKey).tokens + add,
  };
  if (session.requests > limits.sessionRequests || session.tokens > limits.sessionTokens) {
    return { ok: false, message: DEMO_SISEC_SESSION_MESSAGE };
  }
  if (daily.requests > limits.dailyRequests || daily.tokens > limits.dailyTokens) {
    return { ok: false, message: DEMO_SISEC_DAILY_MESSAGE };
  }
  data[sessionKey] = session;
  data[dayKey] = daily;
  save(data);
  return { ok: true };
}
