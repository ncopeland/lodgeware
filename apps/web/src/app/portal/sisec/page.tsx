import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { getLodge, getModules } from "@/lib/tenant";
import { aiMissingKeyMessage } from "@/lib/ai-provider";
import {
  SISEC_HEADER,
  isSisecAvailable,
  listPendingForOfficer,
} from "@/lib/sisec";
import { loadOfficerHistory } from "@/lib/sisec-history";
import {
  parseThreadCookie,
  SISEC_THREAD_COOKIE,
  type SisecThreadSummary,
  type SisecTranscriptMessage,
} from "@/lib/sisec-transcript";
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
  let threads: SisecThreadSummary[] = [];
  let initialThreadId: string | null = null;
  let initialMessages: SisecTranscriptMessage[] = [];
  if (available) {
    try {
      const jar = await cookies();
      const wanted = parseThreadCookie(jar.get(SISEC_THREAD_COOKIE)?.value);
      const history = await loadOfficerHistory(officer, wanted);
      threads = history.threads;
      initialThreadId = history.threadId;
      initialMessages = history.messages;
    } catch {
      // History tables may be missing until migrate. Pending previews and sign-in still work.
      threads = [];
      initialThreadId = null;
      initialMessages = [];
    }
  }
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
        is on, it can preview a QIF, CSV, or OFX import. Every change is a
        preview with a diff. Nothing is published until you confirm. Cancel
        discards the draft. Your chats are saved for you on this lodge and
        stay after a refresh. New chat keeps the previous one.
      </p>
      {available ? (
        <>
          <MinutesListenPanel returnTo="/portal/sisec" />
          <SisecChat
            lodgeName={name}
            userId={officer.userId}
            initialPending={pending}
            initialThreads={threads}
            initialThreadId={initialThreadId}
            initialMessages={initialMessages}
          />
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
