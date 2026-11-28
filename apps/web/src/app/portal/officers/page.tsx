import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getIntegrations, getLodge } from "@/lib/tenant";
import { canManageOfficers } from "@/lib/roles";
import { requireModule } from "@/lib/modules";
import { canLocallyEdit } from "@/lib/source-of-truth";
import { addOfficerSeat, removeOfficerSeat, saveOfficerSeat } from "@/lib/records-actions";
import { dateInputValue, flashFrom, formatDay, isPrincipalOffice } from "@/lib/record-rules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";

export default async function OfficersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule("officers");
  const session = await getSession();
  const lodge = await getLodge();
  const flash = flashFrom((await searchParams) || {});
  const seats = await prisma.officerSeat.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { sortOrder: "asc" },
  });
  const canEdit = canManageOfficers(session?.user?.role);
  const local = canLocallyEdit(getIntegrations(), "officers");
  const flashFor = (anchor: string) =>
    flash.at === anchor && (flash.ok || flash.err) ? (
      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
    ) : null;
  const topFlash =
    (flash.ok || flash.err) && !seats.some((s) => flash.at === `seat-${s.id}`) && flash.at !== "add-seat";

  return (
    <>
      <h1>Officers &amp; succession</h1>
      <p className="muted">
        Officer chairs with terms and handoff notes for succession.
        {canEdit ? " The seven principal chairs can be cleared but not removed; other seats can be added and removed." : ""}
        {!local ? " Names and terms come from Grand View for this lodge; handoff notes stay local." : ""}
      </p>
      {topFlash ? (
        <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
      ) : null}
      <div className="list" style={{ marginTop: "1rem" }}>
        {seats.map((s) => {
          const term =
            s.termStart || s.termEnd
              ? `Term ${formatDay(s.termStart) || "?"} – ${formatDay(s.termEnd) || "present"}`
              : "";
          return (
            <article className="card" key={s.id} id={`seat-${s.id}`}>
              <h3>
                {s.office} — {s.title}
              </h3>
              <p>
                <strong>{s.holderName ?? "Vacant / TBD"}</strong>
                {s.holderEmail && (
                  <>
                    <br />
                    <a href={`mailto:${s.holderEmail}`}>{s.holderEmail}</a>
                  </>
                )}
                {term ? (
                  <>
                    <br />
                    <span className="tiny muted">{term}</span>
                  </>
                ) : null}
              </p>
              {s.handoffNotes && (
                <p className="muted">
                  <strong>Handoff:</strong> {s.handoffNotes}
                </p>
              )}
              {flashFor(`seat-${s.id}`)}
              {canEdit && (
                <details className="edit-details">
                  <summary>Edit {s.office}</summary>
                  <form className="stack" action={saveOfficerSeat}>
                    <input type="hidden" name="id" value={s.id} />
                    {local ? (
                      <>
                        <label>
                          Title
                          <input name="title" required maxLength={80} defaultValue={s.title} />
                        </label>
                        <label>
                          Holder name
                          <input name="holderName" maxLength={120} defaultValue={s.holderName ?? ""} />
                        </label>
                        <label>
                          Email
                          <input name="holderEmail" type="email" defaultValue={s.holderEmail ?? ""} />
                        </label>
                        <div className="field-pair">
                          <label>
                            Term start
                            <input name="termStart" type="date" defaultValue={dateInputValue(s.termStart)} />
                          </label>
                          <label>
                            Term end
                            <input name="termEnd" type="date" defaultValue={dateInputValue(s.termEnd)} />
                          </label>
                        </div>
                      </>
                    ) : null}
                    <label>
                      Handoff checklist / notes
                      <textarea name="handoffNotes" rows={3} defaultValue={s.handoffNotes ?? ""} />
                    </label>
                    <button type="submit">Save {s.office}</button>
                  </form>
                  {local && !isPrincipalOffice(s.office) ? (
                    <form action={removeOfficerSeat} className="danger-row">
                      <input type="hidden" name="id" value={s.id} />
                      <ConfirmButton message={`Remove the ${s.title} seat? Its holder, term, and handoff notes are removed too.`}>
                        Remove seat
                      </ConfirmButton>
                    </form>
                  ) : null}
                </details>
              )}
            </article>
          );
        })}
      </div>

      {canEdit && local ? (
        <form className="stack card" action={addOfficerSeat} id="add-seat" style={{ marginTop: "1.25rem" }}>
          <h3 style={{ margin: 0 }}>Add a seat</h3>
          <p className="tiny muted" style={{ margin: 0 }}>
            For example Chaplain (Chap), Senior Steward (SS), Junior Steward (JS), Marshal, or Tyler.
          </p>
          {flashFor("add-seat")}
          <div className="field-pair">
            <label>
              Seat code
              <input name="office" required maxLength={12} pattern="[A-Za-z][A-Za-z0-9.\-]{0,11}" placeholder="Chap" />
            </label>
            <label>
              Title
              <input name="title" required maxLength={80} placeholder="Chaplain" />
            </label>
          </div>
          <label>
            Holder name
            <input name="holderName" maxLength={120} />
          </label>
          <label>
            Email
            <input name="holderEmail" type="email" />
          </label>
          <div className="field-pair">
            <label>
              Term start
              <input name="termStart" type="date" />
            </label>
            <label>
              Term end
              <input name="termEnd" type="date" />
            </label>
          </div>
          <button type="submit">Add seat</button>
        </form>
      ) : null}
    </>
  );
}
