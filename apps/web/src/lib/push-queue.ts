import type { MeetingSnapshot } from "@/lib/meeting-push";
import { safePushError } from "@/lib/web-push-util";

/** Fire-and-forget. A push failure must not fail the page save. */
export function queueMeetingPush(opts: {
  lodgeId: string;
  kind: "created" | "updated";
  before: MeetingSnapshot | null;
  after: MeetingSnapshot;
}): void {
  void import("@/lib/web-push")
    .then((mod) => mod.notifyMeetingWrite(opts))
    .catch((err) => {
      console.error("meeting push skipped:", safePushError(err));
    });
}

/** Fire-and-forget. A push failure must not fail the announcement save. */
export function queueAnnouncementPush(opts: { lodgeId: string; title: string }): void {
  void import("@/lib/web-push")
    .then((mod) => mod.notifyNewAnnouncement(opts))
    .catch((err) => {
      console.error("announcement push skipped:", safePushError(err));
    });
}
