import { reminderSchedulerMode, safePushError } from "@/lib/web-push-util";

const FIRST_DELAY_MS = 30_000;
const INTERVAL_MS = 5 * 60 * 1000;

export async function runDueMeetingReminders(now = new Date()) {
  if (reminderSchedulerMode(process.env.WEB_PUSH_SCHEDULER) === "off") {
    return { sent: 0, skipped: 0, duplicate: 0, failed: 0 };
  }
  const { executeDueReminders } = await import("@/lib/web-push");
  return executeDueReminders(now);
}

/**
 * In-process reminder check. One timer per Node process, which is one lodge
 * in Docker and in a systemd unit. WEB_PUSH_SCHEDULER=external or off skips it.
 */
export function startPushScheduler(): void {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.npm_lifecycle_event === "build") return;
  const mode = reminderSchedulerMode(process.env.WEB_PUSH_SCHEDULER);
  if (mode !== "inline") return;
  const g = globalThis as { __lodgewarePushScheduler?: boolean };
  if (g.__lodgewarePushScheduler) return;
  g.__lodgewarePushScheduler = true;
  const tick = () => {
    void runDueMeetingReminders().catch((err) => {
      console.error("meeting reminder tick skipped:", safePushError(err));
    });
  };
  const first = setTimeout(tick, FIRST_DELAY_MS);
  const every = setInterval(tick, INTERVAL_MS);
  first.unref?.();
  every.unref?.();
}
