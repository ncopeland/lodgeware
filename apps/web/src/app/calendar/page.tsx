import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { requireModule } from "@/lib/modules";
import { EditableRegion } from "@/components/EditableRegion";
import { CalendarAddEvent, CalendarEventTools } from "@/components/CalendarEventTools";
import { EditOnly } from "@/components/EditMode";
import { PageBlocks } from "@/components/PageBlocks";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";

export async function generateMetadata(): Promise<Metadata> {
  const { lodgeDisplayName, getPublicCopy } = await import("@/lib/public-copy");
  const { loadTenantFile } = await import("@/lib/tenant");
  const tenant = loadTenantFile();
  const copy = getPublicCopy(tenant);
  return {
    title: "Calendar of Events",
    description:
      copy.calendarDescription ??
      `Upcoming stated meetings, dinners, and events at ${lodgeDisplayName(tenant)}, ${tenant.city}, ${tenant.state}.`,
  };
}

export const dynamic = "force-dynamic";

const TZ = "America/Chicago";

function kindLabel(kind: string) {
  switch (kind) {
    case "stated":
      return "Stated meeting";
    case "degree":
      return "Degree";
    case "dinner":
      return "Dinner";
    case "special":
      return "Special";
    default:
      return "Event";
  }
}

/** Annual lodge elections — every November stated communication. */
function isNovemberElection(startsAt: Date, kind: string) {
  if (kind !== "stated") return false;
  const month = Number(
    startsAt.toLocaleString("en-US", { month: "numeric", timeZone: TZ }),
  );
  return month === 11;
}

function formatWhen(d: Date) {
  return {
    weekday: d.toLocaleDateString("en-US", {
      weekday: "long",
      timeZone: TZ,
    }),
    date: d.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: TZ,
    }),
    time: d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: TZ,
    }),
    monthKey: d.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: TZ,
    }),
  };
}

function formatTimeRange(startsAt: Date, endsAt: Date | null) {
  const start = formatWhen(startsAt).time;
  if (!endsAt) return start;
  const end = endsAt.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: TZ,
  });
  return `${start} – ${end}`;
}

export default async function PublicCalendarPage() {
  await requireModule('calendar');
  const lodge = await getLodge();
  const now = new Date();
  const horizon = new Date(now);
  horizon.setMonth(horizon.getMonth() + 14);

  const events = await prisma.event.findMany({
    where: {
      lodgeId: lodge.id,
      isPublic: true,
      OR: [{ dateTbd: true }, { startsAt: { gte: now, lte: horizon } }],
    },
    orderBy: { startsAt: "asc" },
  });

  const byMonth = new Map<string, typeof events>();
  for (const e of events) {
    const key = e.dateTbd ? "Date TBD" : formatWhen(e.startsAt).monthKey;
    const list = byMonth.get(key) ?? [];
    list.push(e);
    byMonth.set(key, list);
  }

  const edit = await pageEditState();
  const titleDraft = edit.canEdit ? await getOpenDraft(lodge.id, "calendarPage:title") : null;
  const introDraft = edit.canEdit ? await getOpenDraft(lodge.id, "calendarPage:intro") : null;
  const { getPublicCopy } = await import("@/lib/public-copy");
  const copy = getPublicCopy();
  const title =
    edit.mode === "preview" && titleDraft?.body ? titleDraft.body : copy.calendarTitle || "Calendar of events";
  const intro =
    edit.mode === "preview" && introDraft
      ? introDraft.body
      : copy.calendarIntro ||
        `Public calendar for ${lodge.name} No. ${lodge.number}.`;
  const blocksDraft = edit.canEdit ? await getOpenDraft(lodge.id, "blocks:calendar") : null;

  return (
    <div className="wrap section">
      <EditableRegion
        regionKey="calendarPage:title"
        label="calendar heading"
        canEdit={edit.canEdit}
        kind="text"
        body={titleDraft?.body ?? copy.calendarTitle ?? "Calendar of events"}
        baseBody={copy.calendarTitle ?? "Calendar of events"}
      >
        <h1>{title}</h1>
      </EditableRegion>
      <EditableRegion
        regionKey="calendarPage:intro"
        label="calendar intro"
        canEdit={edit.canEdit}
        kind="text"
        body={introDraft?.body ?? copy.calendarIntro ?? intro}
        baseBody={copy.calendarIntro ?? intro}
      >
        <p className="lead" style={{ maxWidth: "40rem" }}>{intro}</p>
      </EditableRegion>
      {edit.canEdit ? <EditOnly><CalendarAddEvent /></EditOnly> : null}
      <p className="lead" style={{ maxWidth: "40rem" }}>
        {lodge.statedMeeting ? (
          <>
            {" "}
            Stated meetings are normally the{" "}
            {lodge.statedMeeting.toLowerCase()}
            {lodge.meetingTime ? <> at {lodge.meetingTime}</> : null}.
          </>
        ) : lodge.meetingTime ? (
          <> Stated meetings are normally at {lodge.meetingTime}.</>
        ) : null}
      </p>
      <p className="muted">
        {lodge.street}, {lodge.city}, {lodge.state} {lodge.zip}
        {lodge.venueNote ? ` — ${lodge.venueNote}` : ""}
        {" · "}
        <Link href="/visit">Visit &amp; contact</Link>
      </p>

      {events.length === 0 ? (
        <article className="card" style={{ marginTop: "1.25rem" }}>
          <p style={{ margin: 0 }}>
            No upcoming public events posted yet. Check back, or{" "}
            <Link href="/visit#contact">contact the lodge</Link>.
          </p>
        </article>
      ) : (
        <div className="calendar-months" style={{ marginTop: "1.5rem" }}>
          {[...byMonth.entries()].map(([month, list]) => (
            <section key={month} className="calendar-month">
              <h2>{month}</h2>
              <ul className="calendar-list">
                {list.map((e) => {
                  const when = formatWhen(e.startsAt);
                  const election = !e.dateTbd && isNovemberElection(e.startsAt, e.kind);
                  return (
                    <li
                      key={e.id}
                      className={`calendar-item${election ? " is-election" : ""}`}
                    >
                      <div className="calendar-when">
                        <span className="calendar-day">{e.dateTbd ? "TBD" : when.weekday}</span>
                        <span className="calendar-date">{e.dateTbd ? "Date TBD" : when.date}</span>
                        <span className="calendar-time">
                          {e.dateTbd ? "Time TBD" : formatTimeRange(e.startsAt, e.endsAt)}
                        </span>
                      </div>
                      <div className="calendar-body">
                        <div className="calendar-badges">
                          <span className="badge">{kindLabel(e.kind)}</span>
                          {election && (
                            <span className="sticker sticker-election">
                              Elections
                            </span>
                          )}
                        </div>
                        <h3>{e.title}</h3>
                        {e.description && (
                          <p className="muted">{e.description}</p>
                        )}
                        {election && !e.description?.toLowerCase().includes("election") && (
                          <p className="muted">
                            Annual election of lodge officers.
                          </p>
                        )}
                        {e.location && (
                          <p className="tiny muted">{e.location}</p>
                        )}
                        {edit.canEdit ? (
                          <EditOnly>
                          <CalendarEventTools
                            event={{
                              id: e.id,
                              title: e.title,
                              description: e.description ?? "",
                              kind: e.kind,
                              startsAt: e.startsAt.toISOString().slice(0, 16),
                              location: e.location ?? "",
                            }}
                          />
                          </EditOnly>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <PageBlocks
        regionKey="blocks:calendar"
        returnTo="/calendar"
        published={copy.calendarBlocks ?? ""}
        draftBody={blocksDraft?.body}
        canEdit={edit.canEdit}
        preview={edit.mode === "preview"}
        gallery={[]}
        draftId={blocksDraft?.id}
      />
      <p className="muted tiny" style={{ marginTop: "1.75rem" }}>
        Members see the full calendar (including closed events) in the{" "}
        <Link href="/portal/calendar">member portal</Link>.
      </p>
    </div>
  );
}
