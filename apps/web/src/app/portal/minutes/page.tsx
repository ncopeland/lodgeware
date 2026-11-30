import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canWriteMinutes, isOfficer } from "@/lib/roles";
import { requireModule } from "@/lib/modules";
import { deleteMinutes, saveMinutes } from "@/lib/records-actions";
import { dateInputValue, flashFrom, formatDay } from "@/lib/record-rules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";
import { MinutesListenPanel } from "@/components/MinutesListenPanel";

const KIND_LABEL: Record<string, string> = { stated: "Stated", special: "Special", emergent: "Emergent" };
const ACCEPT = ".pdf,.doc,.docx,.txt";

export default async function MinutesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule("minutes");
  const session = await getSession();
  const lodge = await getLodge();
  const flash = flashFrom((await searchParams) || {});
  const docs = await prisma.minutesDoc.findMany({
    where: { lodgeId: lodge.id },
    orderBy: { meetingDate: "desc" },
  });
  const canWrite = canWriteMinutes(session?.user?.role);
  const flashFor = (anchor: string) =>
    flash.at === anchor && (flash.ok || flash.err) ? (
      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
    ) : null;
  const topFlash =
    (flash.ok || flash.err) && flash.at !== "add-minutes" && !docs.some((d) => flash.at === `min-${d.id}`);

  return (
    <>
      <h1>Minutes &amp; archive</h1>
      <p className="muted">
        Digital archive of lodge minutes. The Secretary and Worshipful Master can
        add, edit, and delete them.
      </p>
      {topFlash ? <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash> : null}
      {isOfficer(session?.user?.role) ? <MinutesListenPanel returnTo="/portal/minutes" /> : null}
      {canWrite && (
        <details className="card edit-details" id="add-minutes" open={flash.at === "add-minutes" && !!flash.err} style={{ margin: "1rem 0" }}>
          <summary>Add minutes</summary>
          {flashFor("add-minutes")}
          <form className="stack" action={saveMinutes}>
            <label>
              Title
              <input name="title" required maxLength={200} placeholder="Stated Meeting minutes" />
            </label>
            <div className="field-pair">
              <label>
                Meeting date
                <input name="meetingDate" type="date" required />
              </label>
              <label>
                Kind
                <select name="kind" defaultValue="stated">
                  <option value="stated">Stated</option>
                  <option value="special">Special</option>
                  <option value="emergent">Emergent</option>
                </select>
              </label>
            </div>
            <label>
              Summary (optional)
              <textarea name="summary" rows={3} />
            </label>
            <label>
              File (PDF, Word, or text; up to 25 MB; optional)
              <input name="file" type="file" accept={ACCEPT} />
            </label>
            <button type="submit">Save</button>
          </form>
        </details>
      )}

      <div className="list" style={{ marginTop: "1rem" }}>
        {docs.map((d) => (
          <article className="card" key={d.id} id={`min-${d.id}`}>
            <p className="tiny muted" style={{ margin: 0 }}>
              {formatDay(d.meetingDate)} · {KIND_LABEL[d.kind] ?? d.kind}
            </p>
            <h3 style={{ margin: "0.25rem 0" }}>{d.title}</h3>
            {d.summary && <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{d.summary}</p>}
            {d.filePath ? (
              <p style={{ margin: "0.5rem 0 0" }}>
                <a className="btn btn-secondary" href={`/api/portal/minutes/${d.id}`} target="_blank" rel="noreferrer">
                  Open
                </a>{" "}
                <a className="btn btn-secondary" href={`/api/portal/minutes/${d.id}?download=1`} download={d.fileName ?? undefined}>
                  Download
                </a>{" "}
                <span className="tiny muted wrap-anywhere">{d.fileName}</span>
              </p>
            ) : (
              <p className="tiny muted" style={{ margin: "0.5rem 0 0" }}>No file attached.</p>
            )}
            {flashFor(`min-${d.id}`)}
            {canWrite && (
              <details className="edit-details">
                <summary>Edit</summary>
                <form className="stack" action={saveMinutes}>
                  <input type="hidden" name="id" value={d.id} />
                  <label>
                    Title
                    <input name="title" required maxLength={200} defaultValue={d.title} />
                  </label>
                  <div className="field-pair">
                    <label>
                      Meeting date
                      <input name="meetingDate" type="date" required defaultValue={dateInputValue(d.meetingDate)} />
                    </label>
                    <label>
                      Kind
                      <select name="kind" defaultValue={d.kind}>
                        <option value="stated">Stated</option>
                        <option value="special">Special</option>
                        <option value="emergent">Emergent</option>
                      </select>
                    </label>
                  </div>
                  <label>
                    Summary
                    <textarea name="summary" rows={3} defaultValue={d.summary ?? ""} />
                  </label>
                  <label>
                    {d.filePath ? "Replace file (optional)" : "Attach a file (optional)"}
                    <input name="file" type="file" accept={ACCEPT} />
                  </label>
                  {d.filePath ? (
                    <label className="check-row">
                      <input type="checkbox" name="removeFile" /> Remove the attached file
                    </label>
                  ) : null}
                  <button type="submit">Save changes</button>
                </form>
                <form action={deleteMinutes} className="danger-row">
                  <input type="hidden" name="id" value={d.id} />
                  <ConfirmButton message={`Delete “${d.title}”? This removes the minutes from the archive.`}>
                    Delete minutes
                  </ConfirmButton>
                </form>
              </details>
            )}
          </article>
        ))}
        {!docs.length && <p className="muted">No minutes yet.</p>}
      </div>
    </>
  );
}
