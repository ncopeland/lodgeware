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
        public website. It can draft changes to History, What is Masonry,
        gallery captions, and public event text. Every change is staged as a
        preview with a diff; nothing is published until you confirm. Cancel
        discards the draft.
      </p>
      {available ? (
        <SisecChat lodgeName={name} initialPending={pending} />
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
