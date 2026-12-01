import Link from "next/link";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { isDemoSecretaryEmail } from "@/lib/demo-mode";

export default async function PortalHome() {
  const session = await getSession();
  const demo = isDemoSecretaryEmail(session?.user?.email);
  const lodge = await getLodge();
  const [announcements, events, minutes] = await Promise.all([
    prisma.announcement.findMany({
      where: { lodgeId: lodge.id, published: true },
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 5,
    }),
    prisma.event.findMany({
      where: { lodgeId: lodge.id, startsAt: { gte: new Date() } },
      orderBy: { startsAt: "asc" },
      take: 5,
    }),
    demo
      ? Promise.resolve([])
      : prisma.minutesDoc.findMany({
          where: { lodgeId: lodge.id },
          orderBy: { meetingDate: "desc" },
          take: 3,
        }),
  ]);

  return (
    <>
      <h1>Member portal</h1>
      <p className="muted">
        Digital trestleboard and archive for {lodge.name} No. {lodge.number}.
        Membership of record remains in Grand View.
      </p>
      <div className="grid-2" style={{ marginTop: "1.25rem" }}>
        <section className="card">
          <h3>Trestleboard</h3>
          <div className="list">
            {announcements.map((a) => (
              <div key={a.id}>
                {a.pinned && <span className="badge">Pinned</span>}{" "}
                <strong>{a.title}</strong>
                <div className="tiny muted">
                  {a.createdAt.toLocaleDateString()}
                </div>
              </div>
            ))}
            {!announcements.length && <p className="muted">No posts yet.</p>}
          </div>
          <p style={{ marginTop: "0.75rem" }}>
            <Link href="/portal/trestleboard">All announcements →</Link>
          </p>
        </section>
        <section className="card">
          <h3>Upcoming</h3>
          <div className="list">
            {events.map((e) => (
              <div key={e.id}>
                <strong>{e.title}</strong>
                <div className="tiny muted">
                  {e.startsAt.toLocaleString()} · {e.kind}
                </div>
              </div>
            ))}
            {!events.length && <p className="muted">No upcoming events.</p>}
          </div>
          <p style={{ marginTop: "0.75rem" }}>
            <Link href="/portal/calendar">Full calendar →</Link>
          </p>
        </section>
      </div>
      {demo ? null : (
      <section className="card" style={{ marginTop: "1.25rem" }}>
        <h3>Recent minutes</h3>
        {minutes.length ? (
          <ul>
            {minutes.map((m) => (
              <li key={m.id}>
                {m.title} — {m.meetingDate.toLocaleDateString()}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            No minutes uploaded yet
            {session?.user?.role === "secretary" ||
            session?.user?.role === "wm" ||
            session?.user?.role === "admin"
              ? " — you can upload from Minutes."
              : "."}
          </p>
        )}
        <Link href="/portal/minutes">Minutes archive →</Link>
      </section>
      )}
      <section className="card" style={{ marginTop: "1.25rem" }}>
        <h3>Bylaws</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Lodge bylaws and governing documents — members only.
        </p>
        <Link href="/portal/bylaws">View bylaws →</Link>
      </section>
    </>
  );
}
