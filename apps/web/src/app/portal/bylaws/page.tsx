import type { Metadata } from "next";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { canManageDocuments } from "@/lib/roles";
import { uploadLodgeDocument } from "@/lib/actions";
import { lodgeDisplayName } from "@/lib/public-copy";
import { deleteDocumentVersion, saveDocumentDetails } from "@/lib/records-actions";
import { dateInputValue, flashFrom, formatDay } from "@/lib/record-rules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { PortalFlash } from "@/components/PortalFlash";

export const metadata: Metadata = { title: "Bylaws" };
export const dynamic = "force-dynamic";

function kindLabel(kind: string) {
  switch (kind) {
    case "bylaws":
      return "Bylaws";
    case "standing_rules":
      return "Standing rules";
    default:
      return "Document";
  }
}

type Doc = {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  effectiveAt: Date | null;
  current: boolean;
};

function DocEditor({ d }: { d: Doc }) {
  return (
    <details className="edit-details">
      <summary>Edit or delete</summary>
      <form className="stack" action={saveDocumentDetails}>
        <input type="hidden" name="id" value={d.id} />
        <label>
          Title
          <input name="title" required maxLength={200} defaultValue={d.title} />
        </label>
        <label>
          Effective date
          <input name="effectiveAt" type="date" defaultValue={dateInputValue(d.effectiveAt)} />
        </label>
        <label>
          Notes
          <textarea name="description" rows={2} defaultValue={d.description ?? ""} />
        </label>
        <button type="submit">Save details</button>
      </form>
      <form action={deleteDocumentVersion} className="danger-row">
        <input type="hidden" name="id" value={d.id} />
        <ConfirmButton
          message={
            d.current
              ? `Delete the current version of “${d.title}”? The most recent previous version (if any) becomes current.`
              : `Delete this previous version of “${d.title}”?`
          }
        >
          Delete this version
        </ConfirmButton>
      </form>
    </details>
  );
}

export default async function BylawsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const flash = flashFrom((await searchParams) || {});
  const session = await getSession();
  const lodge = await getLodge();
  const canManage = canManageDocuments(session?.user?.role);

  const docs = await prisma.lodgeDocument.findMany({
    where: { lodgeId: lodge.id },
    orderBy: [{ kind: "asc" }, { current: "desc" }, { createdAt: "desc" }],
  });

  const current = docs.filter((d) => d.current);
  const prior = docs.filter((d) => !d.current);
  const flashFor = (anchor: string) =>
    flash.at === anchor && (flash.ok || flash.err) ? (
      <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash>
    ) : null;
  const topFlash = (flash.ok || flash.err) && !docs.some((d) => flash.at === `doc-${d.id}`);

  return (
    <>
      <h1>Bylaws &amp; lodge documents</h1>
      <p className="muted">
        Members-only. Current bylaws and related governing documents for{" "}
        {lodge.name} No. {lodge.number}.
      </p>
      {topFlash ? <PortalFlash kind={flash.err ? "err" : "ok"}>{flash.err || flash.ok}</PortalFlash> : null}

      {current.length === 0 ? (
        <article className="card" style={{ marginTop: "1rem" }}>
          <p style={{ margin: 0 }}>
            No bylaws uploaded yet
            {canManage
              ? " — use the form below to publish the current PDF."
              : ". Ask the Secretary or Worshipful Master to post them."}
          </p>
        </article>
      ) : (
        <div className="list" style={{ marginTop: "1rem" }}>
          {current.map((d) => (
            <article key={d.id} className="card" id={`doc-${d.id}`}>
              <div className="calendar-badges">
                <span className="badge">{kindLabel(d.kind)}</span>
                <span className="badge">Current</span>
              </div>
              <h2 style={{ margin: "0.45rem 0 0.25rem", fontSize: "1.15rem" }}>
                {d.title}
              </h2>
              {d.description && <p className="muted">{d.description}</p>}
              <p className="tiny muted" style={{ margin: "0.35rem 0 0.75rem" }}>
                {d.effectiveAt
                  ? `Effective ${formatDay(d.effectiveAt)}`
                  : "Effective date not set"}
                {" · "}
                Uploaded {d.createdAt.toLocaleDateString()}
                {" · "}
                {d.fileName}
              </p>
              <p style={{ margin: 0 }}>
                <a
                  className="btn btn-primary"
                  href={`/api/portal/documents/${d.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open PDF
                </a>{" "}
                <a
                  className="btn btn-secondary"
                  href={`/api/portal/documents/${d.id}?download=1`}
                  download={d.fileName}
                >
                  Download
                </a>
              </p>
              {flashFor(`doc-${d.id}`)}
              {canManage ? <DocEditor d={d} /> : null}
            </article>
          ))}
        </div>
      )}

      {canManage && (
        <form
          className="stack card"
          action={uploadLodgeDocument}
          style={{ margin: "1.25rem 0" }}
        >
          <h3 style={{ margin: 0 }}>Upload / replace document</h3>
          <p className="tiny muted" style={{ margin: 0 }}>
            Publishing a new file of the same kind marks it current and keeps
            the previous version in history below.
          </p>
          <label>
            Title
            <input
              name="title"
              required
              defaultValue={`Bylaws of ${lodgeDisplayName()}`}
            />
          </label>
          <label>
            Kind
            <select name="kind" defaultValue="bylaws">
              <option value="bylaws">Bylaws</option>
              <option value="standing_rules">Standing rules</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Effective date (optional)
            <input name="effectiveAt" type="date" />
          </label>
          <label>
            Notes (optional)
            <textarea name="description" rows={2} />
          </label>
          <label>
            PDF
            <input name="file" type="file" accept=".pdf,.doc,.docx" required />
          </label>
          <button type="submit">Publish for members</button>
        </form>
      )}

      {prior.length > 0 && (
        <section style={{ marginTop: "1.5rem" }}>
          <h2 style={{ fontSize: "1.05rem" }}>Previous versions</h2>
          <div className="list">
            {prior.map((d) => (
              <article key={d.id} className="card" id={`doc-${d.id}`}>
                <p className="tiny muted" style={{ margin: 0 }}>
                  {kindLabel(d.kind)} · Uploaded {d.createdAt.toLocaleDateString()}
                  {d.effectiveAt ? ` · Effective ${formatDay(d.effectiveAt)}` : ""}
                </p>
                <h3 style={{ margin: "0.25rem 0", fontSize: "1rem" }}>{d.title}</h3>
                <p style={{ margin: 0 }}>
                  <a href={`/api/portal/documents/${d.id}`} target="_blank" rel="noreferrer" className="wrap-anywhere">
                    {d.fileName}
                  </a>{" "}
                  · <a href={`/api/portal/documents/${d.id}?download=1`} download={d.fileName}>Download</a>
                </p>
                {flashFor(`doc-${d.id}`)}
                {canManage ? <DocEditor d={d} /> : null}
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
