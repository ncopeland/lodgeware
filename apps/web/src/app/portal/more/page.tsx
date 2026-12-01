import Link from "next/link";
import type { Metadata } from "next";
import { getEnabledModules } from "@/lib/modules";
import { getSession } from "@/lib/auth";
import { isOfficer } from "@/lib/roles";
import { demoSessionMayOpen } from "@/lib/demo-mode";

export const metadata: Metadata = { title: "More" };

export default async function PortalMorePage() {
  const modules = await getEnabledModules();
  const session = await getSession();
  const officer = isOfficer(session?.user?.role);
  const links: { href: string; title: string; hint: string; show: boolean }[] = [
    { href: "/portal/tasks", title: "Tasks", hint: "Lodge tasks · GV syncable", show: modules.tasks },
    { href: "/portal/chat", title: "Group chat", hint: "Lodge & officers channels", show: modules.chat },
    { href: "/portal/trestleboard", title: "Trestleboard", hint: "Announcements", show: modules.trestleboard },
    { href: "/portal/calendar", title: "Calendar", hint: "Meetings & events", show: modules.calendar },
    { href: "/portal/site", title: "Website", hint: "Public pages, gallery, and events", show: officer },
    { href: "/portal/mail", title: "Email", hint: "Sender, recipients, and a test message", show: officer },
    { href: "/portal/sisec", title: "SISec", hint: "Super Intelligent Secretary", show: officer && modules.ai_assistant },
    { href: "/portal/minutes", title: "Minutes", hint: "Meeting archive", show: modules.minutes },
    { href: "/portal/bylaws", title: "Bylaws", hint: "Governing documents · members only", show: true },
    { href: "/portal/pipeline", title: "Pipeline", hint: "Candidates & degrees", show: modules.pipeline },
    { href: "/portal/officers", title: "Officers", hint: "Line & succession", show: modules.officers },
    { href: "/portal/roster", title: "Roster", hint: "Brothers contact list", show: modules.roster },
    { href: "/portal/dues", title: "Dues", hint: "Charges, payments, remittances", show: modules.dues },
    { href: "/install", title: "Install app", hint: "Add to home screen", show: true },
    { href: "/", title: "Public site", hint: "Brochure pages", show: true },
    { href: "/api/auth/signout", title: "Sign out", hint: "", show: true },
  ];
  return (
    <>
      <h1>More</h1>
      <p className="muted">Officer tools and archives.</p>
      <div className="list" style={{ marginTop: "1rem" }}>
        {links
          .filter((l) => l.show && demoSessionMayOpen(session?.user?.email, l.href))
          .map((l) => (
            <Link className="card tap-card" href={l.href} key={l.href}>
              <strong>{l.title}</strong>
              {l.hint ? <span className="muted tiny">{l.hint}</span> : null}
            </Link>
          ))}
      </div>
    </>
  );
}
