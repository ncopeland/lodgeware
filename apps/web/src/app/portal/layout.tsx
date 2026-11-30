import Link from "next/link";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getLodge, getModules } from "@/lib/tenant";
import { canUseLedger, isOfficer } from "@/lib/roles";
import { PortalBottomNav } from "@/components/PortalBottomNav";
import { ChatUnreadProvider } from "@/components/ChatUnread";
import { PortalChatNavLink } from "@/components/PortalChatNavLink";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session?.user) {
    redirect("/login?callbackUrl=/portal");
  }
  const lodge = await getLodge();
  const modules = getModules(lodge);

  return (
    <ChatUnreadProvider>
      <div className="portal-page">
        <div className="wrap portal-shell">
          <aside className="portal-nav portal-nav-desktop">
            <p className="tiny muted" style={{ marginTop: 0 }}>
              Signed in as {session.user.email}
              <br />
              Role: {session.user.role ?? "member"}
            </p>
            <Link href="/portal">Dashboard</Link>
            {modules.trestleboard ? <Link href="/portal/trestleboard">Trestleboard</Link> : null}
            {modules.calendar ? <Link href="/portal/calendar">Calendar</Link> : null}
            {modules.tasks ? <Link href="/portal/tasks">Tasks</Link> : null}
            {modules.chat ? <PortalChatNavLink /> : null}
            {modules.minutes ? <Link href="/portal/minutes">Minutes</Link> : null}
            <Link href="/portal/bylaws">Bylaws</Link>
            {modules.pipeline ? <Link href="/portal/pipeline">Pipeline</Link> : null}
            {modules.dues ? <Link href="/portal/dues">Dues</Link> : null}
            {modules.officers ? <Link href="/portal/officers">Officers</Link> : null}
            {isOfficer(session.user.role) ? <Link href="/portal/site">Website</Link> : null}
            {isOfficer(session.user.role) && modules.ai_assistant ? (
              <Link href="/portal/sisec">SISec</Link>
            ) : null}
            {canUseLedger(session.user.role) && modules.ledger ? (
              <Link href="/portal/ledger">Lemur Ledger</Link>
            ) : null}
            {modules.roster ? <Link href="/portal/roster">Roster</Link> : null}
            <Link href="/install">Install app</Link>
            <Link href="/api/auth/signout">Sign out</Link>
            <Link href="/" className="muted">
              ← Public site
            </Link>
          </aside>
          <div className="portal-main">{children}</div>
        </div>
        <PortalBottomNav modules={modules} />
      </div>
    </ChatUnreadProvider>
  );
}
