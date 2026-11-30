import { prisma } from "@/lib/db";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { canWriteMinutes } from "@/lib/roles";
import { getLodge } from "@/lib/tenant";
import { activeRecording } from "@/lib/minutes-listen";
import { MinutesListen } from "@/components/MinutesListen";

export async function MinutesListenPanel({
  returnTo,
}: {
  returnTo: "/portal/minutes" | "/portal/sisec";
}) {
  const officer = await getOfficerOrNull();
  if (!officer) return null;
  const lodge = await getLodge();
  if (lodge.id !== officer.lodgeId) return null;
  const user = await prisma.user.findUnique({ where: { id: officer.userId } });
  const canPublish = canWriteMinutes(officer.role);
  const drafts = await prisma.minutesDraft.findMany({
    where: canPublish
      ? { lodgeId: lodge.id, status: "draft" }
      : { lodgeId: lodge.id, authorId: officer.userId, status: "draft" },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const live = await activeRecording(lodge.id);
  return (
    <MinutesListen
      returnTo={returnTo}
      allowed={lodge.minutesRecordingAllowed}
      allowedAt={lodge.minutesRecordingAllowedAt?.toISOString() ?? null}
      allowedBy={lodge.minutesRecordingAllowedBy}
      canToggle={canPublish}
      canPublish={canPublish}
      officerName={user?.name || officer.email}
      active={
        live
          ? { userName: live.userName, userEmail: live.userEmail, startedAt: live.startedAt.toISOString() }
          : null
      }
      drafts={drafts.map((d) => ({
        id: d.id,
        title: d.title,
        meetingDate: d.meetingDate.toISOString().slice(0, 10),
        kind: d.kind,
        summary: d.summary,
      }))}
    />
  );
}
