import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { lodgeUsesOfficialForm8 } from "@/lib/fill-petition-pdf";
import { getLodge, getPetitionConfig } from "@/lib/tenant";
import { canManagePipeline } from "@/lib/roles";
import { advancePipelineStage, upsertPipelinePerson } from "@/lib/actions";
import { requireModule } from "@/lib/modules";
import { deletePipelinePerson, savePipelinePerson } from "@/lib/records-actions";
import { dateInputValue, flashFrom, formatDay } from "@/lib/record-rules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";

const STAGES = [
  "inquiry",
  "petition",
  "investigating",
  "candidate",
  "ea",
  "fc",
  "mm",
  "withdrawn",
  "rejected",
] as const;

export default async function PipelinePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule('pipeline');
  const flash = flashFrom((await searchParams) || {});
  const session = await getSession();
  const lodge = await getLodge();
  const canEdit = canManagePipeline(session?.user?.role);
  const form8 = lodgeUsesOfficialForm8(getPetitionConfig());
  const people = await prisma.pipelinePerson.findMany({
    where: { lodgeId: lodge.id },
    orderBy: [{ stage: "asc" }, { name: "asc" }],
    include: {
      petitions: {
        orderBy: { createdAt: "desc" },
        select: { id: true, createdAt: true },
      },
    },
  });

  const flashFor = (anchor: string) =>
    flash.at === anchor && (flash.ok || flash.err) ? (
      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
    ) : null;
  const topFlash = (flash.ok || flash.err) && !people.some((p) => flash.at === `p-${p.id}`);

  const counts = Object.fromEntries(
    STAGES.map((s) => [s, people.filter((p) => p.stage === s).length])
  );

  return (
    <>
      <h1>Candidate pipeline</h1>
      <p className="muted">
        Lodge-owned petition → degree path. Online petition from{" "}
        <a href="/join">/join</a> lands here (optional Grand View push when
        credentials + <code>petitions</code> scope). You run the work here;
        complete ballot / recommenders in Grand View as required. Not synced
        from GV as SoT.
      </p>
      {topFlash ? <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash> : null}
      <div className="grid-2" style={{ marginTop: "1rem" }}>
        <article className="card">
          <h3>In progress</h3>
          <p className="tiny muted" style={{ margin: 0 }}>
            Inquiry {counts.inquiry} · Petition {counts.petition} · Investigating{" "}
            {counts.investigating} · Candidate {counts.candidate}
          </p>
          <p style={{ margin: "0.5rem 0 0" }}>
            EA {counts.ea} · FC {counts.fc}
          </p>
        </article>
        <article className="card">
          <h3>Raised (MM)</h3>
          <p style={{ fontSize: "1.6rem", margin: 0 }}>{counts.mm}</p>
        </article>
      </div>

      {canEdit && (
        <form className="stack card" action={upsertPipelinePerson} style={{ marginTop: "1rem" }}>
          <h3 style={{ margin: 0 }}>Add prospect / candidate</h3>
          <label>
            Name
            <input name="name" required />
          </label>
          <label>
            Email
            <input name="email" type="email" />
          </label>
          <label>
            Phone
            <input name="phone" />
          </label>
          <label>
            Stage
            <select name="stage" defaultValue="inquiry">
              {STAGES.filter((s) => !["withdrawn", "rejected", "mm"].includes(s)).map(
                (s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                )
              )}
            </select>
          </label>
          <label>
            Mentor
            <input name="mentorName" />
          </label>
          <label>
            Notes
            <textarea name="notes" rows={2} />
          </label>
          <button type="submit">Add</button>
        </form>
      )}

      <div className="list" style={{ marginTop: "1.25rem" }}>
        {people.map((p) => (
          <article className="card" key={p.id} id={`p-${p.id}`}>
            <h3 style={{ marginTop: 0 }}>
              {p.name} <span className="badge">{p.stage}</span>
            </h3>
            <p className="tiny muted">
              {p.email} {p.phone && `· ${p.phone}`}
              {p.mentorName && ` · Mentor: ${p.mentorName}`}
            </p>
            {p.notes && <p>{p.notes}</p>}
            {canEdit && form8 && p.petitions.length > 0 && (
              <p className="petition-pdf-links">
                {p.petitions.map((sub) => (
                  <a
                    key={sub.id}
                    className="btn btn-secondary"
                    href={`/api/portal/petitions/${sub.id}/pdf`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open prefilled Form No. 8
                    {p.petitions.length > 1 ? ` (${formatDay(sub.createdAt)})` : ""}
                  </a>
                ))}
              </p>
            )}
            <p className="tiny muted">
              Petition {formatDay(p.petitionAt) || "—"} · EA{" "}
              {formatDay(p.eaAt) || "—"} · FC{" "}
              {formatDay(p.fcAt) || "—"} · MM{" "}
              {formatDay(p.mmAt) || "—"}
            </p>
            {canEdit && !["mm", "withdrawn", "rejected"].includes(p.stage) && (
              <form action={advancePipelineStage} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <input type="hidden" name="id" value={p.id} />
                <select name="stage" defaultValue={nextStage(p.stage)}>
                  {STAGES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button type="submit">Update stage</button>
              </form>
            )}
            {flashFor(`p-${p.id}`)}
            {canEdit && (
              <details className="edit-details">
                <summary>Edit or delete</summary>
                <form className="stack" action={savePipelinePerson}>
                  <input type="hidden" name="id" value={p.id} />
                  <label>
                    Name
                    <input name="name" required maxLength={120} defaultValue={p.name} />
                  </label>
                  <div className="field-pair">
                    <label>
                      Email
                      <input name="email" type="email" defaultValue={p.email ?? ""} />
                    </label>
                    <label>
                      Phone
                      <input name="phone" defaultValue={p.phone ?? ""} />
                    </label>
                  </div>
                  <div className="field-pair">
                    <label>
                      Stage
                      <select name="stage" defaultValue={p.stage}>
                        {STAGES.filter((s) => s !== "mm" || p.stage === "mm").map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Mentor
                      <input name="mentorName" maxLength={120} defaultValue={p.mentorName ?? ""} />
                    </label>
                  </div>
                  <div className="field-pair">
                    <label>
                      Petition date
                      <input name="petitionAt" type="date" defaultValue={dateInputValue(p.petitionAt)} />
                    </label>
                    <label>
                      EA date
                      <input name="eaAt" type="date" defaultValue={dateInputValue(p.eaAt)} />
                    </label>
                  </div>
                  <div className="field-pair">
                    <label>
                      FC date
                      <input name="fcAt" type="date" defaultValue={dateInputValue(p.fcAt)} />
                    </label>
                    <label>
                      MM date
                      <input name="mmAt" type="date" defaultValue={dateInputValue(p.mmAt)} />
                    </label>
                  </div>
                  <label>
                    Notes
                    <textarea name="notes" rows={3} defaultValue={p.notes ?? ""} />
                  </label>
                  <button type="submit">Save changes</button>
                </form>
                <form action={deletePipelinePerson} className="danger-row">
                  <input type="hidden" name="id" value={p.id} />
                  <ConfirmButton
                    message={`Remove ${p.name} from the pipeline?${p.rosterMemberId ? " His roster entry is kept." : ""} Linked web petitions are kept.`}
                  >
                    Delete from pipeline
                  </ConfirmButton>
                </form>
              </details>
            )}
          </article>
        ))}
        {!people.length && <p className="muted">Pipeline empty.</p>}
      </div>
    </>
  );
}

function nextStage(current: string) {
  const order = [
    "inquiry",
    "petition",
    "investigating",
    "candidate",
    "ea",
    "fc",
    "mm",
  ];
  const i = order.indexOf(current);
  return i >= 0 && i < order.length - 1 ? order[i + 1] : current;
}
