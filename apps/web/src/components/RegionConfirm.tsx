import { confirmRegionDraft, discardRegionDraft, revertRegionToDraft } from "@/lib/site-draft-actions";
import { masonryDocSummary } from "@/lib/masonry-document";
import { creditHref, visibleCredit } from "@/lib/site-regions";
import { SafeMarkdown } from "@/components/SafeMarkdown";

export function RegionConfirmList({
  drafts,
  revisions,
}: {
  drafts: { id: string; regionKey: string; title: string; body: string; extraJson: string; source: string }[];
  revisions: { id: string; regionKey: string; title: string; body: string; summary: string; createdAt: string }[];
}) {
  if (drafts.length === 0 && revisions.length === 0) return null;
  return (
    <section className="site-section" aria-label="Drafts to confirm">
      <h2>Drafts</h2>
      <p className="muted tiny">Nothing here is on the public site until you confirm it.</p>
      {drafts.map((draft) => {
        const href = creditHref(extraAttribution(draft.extraJson));
        const credit = visibleCredit(extraAttribution(draft.extraJson), draft.regionKey.startsWith("gallery:") ? draft.body : "");
        return (
          <article key={draft.id} className="card" id={`draft-${draft.regionKey}`}>
            <h3>{draft.regionKey}</h3>
            {draft.source === "ai_assistant" ? <p className="badge">SISec proposal</p> : null}
            {draft.title ? <p><strong>{draft.title}</strong></p> : null}
            {draft.regionKey.startsWith("gallery:") ? (
              <p>
                {credit}
                {href ? (
                  <>
                    {" "}
                    <a href={href}>Source</a>
                  </>
                ) : null}
              </p>
            ) : (
              <SafeMarkdown source={masonryDocSummary(draft.body) ?? (draft.body || draft.title)} />
            )}
            <div className="builder-actions">
              <form action={confirmRegionDraft}>
                <input type="hidden" name="regionKey" value={draft.regionKey} />
                <input type="hidden" name="confirm" value="yes" />
                <input type="hidden" name="returnTo" value="/portal/site/builder" />
                <button type="submit">Confirm publish</button>
              </form>
              <form action={discardRegionDraft}>
                <input type="hidden" name="regionKey" value={draft.regionKey} />
                <input type="hidden" name="returnTo" value="/portal/site/builder" />
                <button type="submit" className="builder-cancel">Discard draft</button>
              </form>
            </div>
          </article>
        );
      })}
      {revisions.length > 0 ? (
        <>
          <h3>Earlier versions</h3>
          <ul className="edit-revisions">
            {revisions.map((revision) => (
              <li key={revision.id}>
                <span>
                  {revision.regionKey}: {masonryDocSummary(revision.body)?.split("\n")[0] || revision.summary || revision.title || revision.body.slice(0, 80)}
                </span>
                <form action={revertRegionToDraft}>
                  <input type="hidden" name="revisionId" value={revision.id} />
                  <button type="submit">Revert to draft</button>
                </form>
              </li>
            ))}
          </ul>
          <p className="tiny muted">Revert loads that text as a draft. Confirm publish is still required.</p>
        </>
      ) : null}
    </section>
  );
}

function extraAttribution(raw: string): string {
  try {
    const value = JSON.parse(raw) as { attribution?: string };
    return value.attribution ?? "";
  } catch {
    return "";
  }
}
