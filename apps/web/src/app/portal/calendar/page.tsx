import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canManageCalendar } from "@/lib/roles";
import {
  addPublicEvent,
  removePublicEvent,
  savePublicEvent,
} from "@/lib/site-actions";
import { requireModule } from "@/lib/modules";
import { ConfirmButton } from "@/components/ConfirmButton";

export const dynamic = "force-dynamic";

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default async function CalendarPage() {
  await requireModule("calendar");
  const session = await getSession();
  const lodge = await getLodge();
  const events = await prisma.event.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { startsAt: "asc" },
  });
  const canEdit = canManageCalendar(session?.user?.role);

  return (
    <>
      <h1>Calendar</h1>
      <p className="muted">
        Stated meetings, degrees, dinners, and special communications.{" "}
        <a href="/calendar">Public calendar →</a>
      </p>
      {canEdit && (
        <form className="stack card" action={addPublicEvent} style={{ margin: "1rem 0" }}>
          <h3 style={{ margin: 0 }}>Add event</h3>
          <label>
            Title
            <input name="title" required />
          </label>
          <label>
            Kind
            <select name="kind" defaultValue="stated">
              <option value="stated">Stated</option>
              <option value="degree">Degree</option>
              <option value="dinner">Dinner</option>
              <option value="special">Special</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Starts at
            <input name="startsAt" type="datetime-local" />
          </label>
          <label>
            Location
            <input
              name="location"
              defaultValue={[lodge.street, lodge.city, lodge.state].filter(Boolean).join(", ")}
            />
          </label>
          <label>
            Description
            <textarea name="description" rows={3} />
          </label>
          <label className="check-row">
            <input type="checkbox" name="isPublic" defaultChecked />
            <span>Show on public calendar (/calendar)</span>
          </label>
          <label className="check-row">
            <input type="checkbox" name="dateTbd" />
            <span>Date not set yet (shows &ldquo;Date TBD&rdquo; publicly; the date above is only used to sort it)</span>
          </label>
          <button type="submit">Save event</button>
        </form>
      )}
      {events.map((e) => (
        <div key={e.id} id={`event-${e.id}`} className="card" style={{ margin: "1rem 0" }}>
          {canEdit ? (
            <>
              <form className="stack" action={savePublicEvent}>
                <input type="hidden" name="id" value={e.id} />
                <label>
                  Title
                  <input name="title" required defaultValue={e.title} />
                </label>
                <label>
                  Kind
                  <select name="kind" defaultValue={e.kind}>
                    <option value="stated">Stated</option>
                    <option value="degree">Degree</option>
                    <option value="dinner">Dinner</option>
                    <option value="special">Special</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  Starts at
                  <input
                    name="startsAt"
                    type="datetime-local"
                    defaultValue={toLocalInput(e.startsAt)}
                  />
                </label>
                <label>
                  Location
                  <input name="location" defaultValue={e.location ?? ""} />
                </label>
                <label>
                  Description
                  <textarea
                    name="description"
                    rows={3}
                    defaultValue={e.description ?? ""}
                  />
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    name="isPublic"
                    defaultChecked={e.isPublic}
                  />
                  <span>Show on public calendar</span>
                </label>
                <label className="check-row">
                  <input type="checkbox" name="dateTbd" defaultChecked={e.dateTbd} />
                  <span>Date not set yet (shows &ldquo;Date TBD&rdquo; publicly)</span>
                </label>
                <button type="submit">Save event</button>
              </form>
              <form action={removePublicEvent} className="danger-row">
                <input type="hidden" name="id" value={e.id} />
                <ConfirmButton message={`Delete the event "${e.title}"? It will disappear from the calendar and cannot be undone.`}>
                  Delete event
                </ConfirmButton>
              </form>
            </>
          ) : (
            <>
              <h3 style={{ margin: 0 }}>{e.title}</h3>
              <p className="muted">
                {e.dateTbd ? "Date TBD" : e.startsAt.toLocaleString()} · {e.kind}
                {e.isPublic ? " · Public" : " · Members only"}
              </p>
              {e.location ? <p className="tiny muted">{e.location}</p> : null}
              {e.description ? <p>{e.description}</p> : null}
            </>
          )}
        </div>
      ))}
    </>
  );
}
