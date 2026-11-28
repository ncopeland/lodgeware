import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { getLodge, loadTenantFile } from "@/lib/tenant";
import { AffiliationForm } from "@/components/AffiliationForm";
import { usualStyleForState } from "@/lib/jurisdiction";

export const metadata: Metadata = { title: "Lodge setup" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const session = await getSession();
  if (!session?.user) {
    redirect("/login?callbackUrl=/setup");
  }
  const officer = await getOfficerOrNull();
  if (!officer) {
    redirect("/portal");
  }
  const lodge = await getLodge();
  const tenant = loadTenantFile();
  const suggested = usualStyleForState(tenant.state || lodge.state);

  return (
    <div className="wrap section" style={{ maxWidth: 40 * 16 }}>
      <h1>Lodge style &amp; jurisdiction</h1>
      <p className="lead" style={{ maxWidth: "40rem" }}>
        Tell us how {lodge.name} No. {lodge.number} styles its name and which
        Grand Lodge it belongs to. We look up the Grand Lodge from the lodge
        state; Prince Hall lodges are matched to the Prince Hall Grand Lodge
        for that state, not the mainstream one.
      </p>
      {suggested ? (
        <p className="muted">
          The usual mainstream style in {(tenant.state || lodge.state || "").toUpperCase()} is{" "}
          <strong>{suggested}</strong>. You can accept that or choose a different one.
        </p>
      ) : null}
      <AffiliationForm
        state={tenant.state || lodge.state}
        affiliation={tenant.affiliation}
        style={tenant.style}
        returnTo="/setup?saved=1"
        submitLabel="Save lodge style"
      />
      <p className="muted tiny">
        You can change this later under{" "}
        <a href="/portal/site">Website settings</a>.
      </p>
    </div>
  );
}
