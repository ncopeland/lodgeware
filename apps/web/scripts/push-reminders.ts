import { safePushError } from "../src/lib/web-push-util";
import { runDueMeetingReminders } from "../src/lib/push-scheduler";

/**
 * One reminder pass for this lodge's database.
 * Used when WEB_PUSH_SCHEDULER=external. Prints counts only.
 */
runDueMeetingReminders()
  .then((result) => {
    console.log(
      `meeting reminders: sent=${result.sent} skipped=${result.skipped} duplicate=${result.duplicate} failed=${result.failed}`,
    );
  })
  .catch((err) => {
    console.error("meeting reminders failed:", safePushError(err));
    process.exit(1);
  });
