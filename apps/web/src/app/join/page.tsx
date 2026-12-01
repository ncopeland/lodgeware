import type { Metadata } from "next";
import Link from "next/link";
import { PetitionForm } from "@/components/PetitionForm";
import { getLodge, getPetitionConfig, loadTenantFile } from "@/lib/tenant";
import { lodgeStripeReady } from "@/lib/payments/config";
import { turnstileSiteKey } from "@/lib/turnstile";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";
import { EditableRegion } from "@/components/EditableRegion";
import { getOpenDraft, pageEditState } from "@/lib/site-draft-store";

export async function generateMetadata(): Promise<Metadata> {
  const tenant = loadTenantFile();
  const copy = getPublicCopy(tenant);
  const display = lodgeDisplayName(tenant);
  return {
    title: "Petition to Join",
    description:
      copy.joinDescription ??
      `Petition ${display} — download the Petition for the Degrees of Masonry or complete it online.`,
  };
}
export const dynamic = "force-dynamic";

export default async function JoinPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const petition = getPetitionConfig();
  const lodge = await getLodge();
  const tenant = loadTenantFile();
  const sp = (await searchParams) || {};
  const paid = String(sp.paid ?? "");

  if (!petition.enabled) {
    return (
      <div className="wrap section">
        <h1>Petition to join</h1>
        <p className="muted">
          Online petitions are not enabled for this lodge.{" "}
          <Link href="/visit#contact">Contact the lodge</Link> instead.
        </p>
      </div>
    );
  }

  const copy = getPublicCopy(tenant);
  const stripeOn = lodgeStripeReady(tenant);
  const edit = await pageEditState();
  const joinDraft = edit.canEdit ? await getOpenDraft(lodge.id, "join:joinDescription") : null;
  const publishedIntro = (tenant.publicCopy?.joinDescription ?? "").trim();
  const joinIntro = edit.mode === "preview" && joinDraft ? joinDraft.body : publishedIntro;

  return (
    <div className="wrap section">
      <h1>Petition to join</h1>
      <EditableRegion
        regionKey="join:joinDescription"
        label="join intro"
        canEdit={edit.canEdit}
        kind="text"
        body={joinDraft?.body ?? copy.joinDescription ?? ""}
        baseBody={copy.joinDescription ?? ""}
      >
        {joinIntro ? <p>{joinIntro}</p> : null}
      </EditableRegion>

      {paid === "1" && (
        <p className="flash" role="status">
          Thank you — petition received and card payment submitted. The lodge
          will follow up about recommenders and the investigating committee.
        </p>
      )}
      {paid === "0" && (
        <p className="flash" role="status">
          Petition was saved, but card checkout was cancelled. You can pay the
          petition fee to the lodge later (cash/check) or{" "}
          <Link href="/visit#contact">contact us</Link>.
        </p>
      )}

      <p className="lead" style={{ maxWidth: "42rem" }}>
        Two ways to petition {tenant.name} No. {tenant.number}: download{" "}
        {copy.petitionJurisdictionLabel ?? "the official"}{" "}
        <strong>Petition for the Degrees of Masonry</strong>, or complete the
        same questions online. Recommenders and the investigating committee are
        handled by the lodge after you submit.
        {stripeOn && petition.feeCheckout !== false
          ? " " + (copy.petitionFeeStripeNote ?? "Enter a Fee Enclosed amount to pay by card after submit.")
          : null}
      </p>

      <div className="grid-2" style={{ marginTop: "1.25rem" }}>
        {petition.pdfEnabled && petition.pdfPath && (
          <article className="card">
            <h2>Download the Petition (PDF)</h2>
            <p>
              {copy.petitionPdfIntro ?? "Official fillable PDF petition."} Print or fill
              digitally, then return it to the lodge — in person, via a brother,
              or attach it on the{" "}
              <Link href="/visit#contact">contact form</Link>.
            </p>
            <p style={{ marginTop: "1rem" }}>
              <a
                className="btn btn-primary"
                href="/api/petition/pdf"
                download={petition.pdfDownloadName || undefined}
              >
                {petition.pdfLabel || "Download the Petition (PDF)"}
              </a>
            </p>
          </article>
        )}

        <article className="card">
          <h2>What happens next</h2>
          <ol className="join-steps">
            <li>Submit the Petition (PDF or online).</li>
            <li>
              {stripeOn && petition.feeCheckout !== false
                ? "If you entered a fee online, complete Stripe Checkout."
                : (copy.petitionFeeCashNote ?? copy.petitionFeeHelp ?? "Pay the petition fee to the lodge by cash or check. Online payment is not accepted.")}
            </li>
            <li>Investigating committee meets with you.</li>
            <li>The lodge ballots on your petition.</li>
            <li>If elected: Entered Apprentice → Fellowcraft → Master Mason.</li>
          </ol>
          <p className="muted" style={{ marginTop: "1rem" }}>
            <Link href="/visit#contact">Contact the lodge</Link> ·{" "}
            <Link href="/what-is-masonry">What is Masonry?</Link>
            {copy.jurisdictionPathUrl ? (
              <>
                {" · "}
                <a
                  href={copy.jurisdictionPathUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {copy.jurisdictionPathLinkText ?? "Grand Lodge path to membership"}
                </a>
              </>
            ) : null}
          </p>
        </article>
      </div>

      {petition.onlineEnabled && (
        <article className="card" id="online" style={{ marginTop: "1.25rem" }}>
          <h2>{petition.form.title}</h2>
          <PetitionForm
            form={petition.form}
            prefills={{
              lodgeName: lodge.name,
              lodgeNumber: lodge.number,
              lodgeCity: lodge.city,
              lodgeState: lodge.state,
            }}
            turnstileSiteKey={turnstileSiteKey() || ""}
          />
        </article>
      )}
    </div>
  );
}
