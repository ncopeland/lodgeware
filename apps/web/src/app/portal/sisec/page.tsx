import { notFound } from "next/navigation";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { getLodge, getModules } from "@/lib/tenant";
import { aiMissingKeyMessage } from "@/lib/ai-provider";
import {
  SISEC_HEADER,
  isSisecAvailable,
  listPendingForOfficer,
} from "@/lib/sisec";
import { SisecChat } from "@/components/SisecChat";
import { MinutesListenPanel } from "@/components/MinutesListenPanel";

export const dynamic = "force-dynamic";

export default async function SisecPage() {
  const officer = await getOfficerOrNull();
  if (!officer) notFound();
  const lodge = await getLodge();
  const modules = getModules(lodge);
  if (!modules.ai_assistant) notFound();

  const available = await isSisecAvailable();
  const pending = available ? await listPendingForOfficer(officer) : [];
  const name = `${lodge.name} No. ${lodge.number}`;

  return (
    <>
      <h1>{SISEC_HEADER}</h1>
      <p className="muted">
        An officer-only assistant for {lodge.name} No. {lodge.number}&apos;s
        public website. It can propose pages, home and visit text, the public
        header line and footer line, custom pages, gallery captions, and public
        event text. A header or footer change is not published until the
        Worshipful Master, Secretary, or an admin confirms it. When Lemur Ledger
        is on, it can preview a QIF, CSV, or OFX import. The Worshipful Master,
        Secretary, or an admin can stage a helpdesk ticket about the public site,
        the officer portal, or LodgeWare hosting. Every change is a preview with
        a diff. Nothing is published, posted, or filed until you confirm. Cancel
        discards the draft.
      </p>
      {available ? (
        <>
          <MinutesListenPanel returnTo="/portal/sisec" />
          <SisecChat lodgeName={name} initialPending={pending} />
        </>
      ) : (
        <article className="card" style={{ marginTop: "1rem" }}>
          <p style={{ margin: 0 }}>
            {aiMissingKeyMessage()}
          </p>
        </article>
      )}
    </>
  );
}
