"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChatUnreadPill, useChatUnread } from "@/components/ChatUnread";
import type { LodgeModuleFlags } from "@/lib/tenant";
import { demoSessionMayOpen } from "@/lib/demo-access";

type Tab = {
  href: string;
  label: string;
  match: (p: string) => boolean;
  badge?: boolean;
  module?: keyof LodgeModuleFlags;
};

const ALL_TABS: Tab[] = [
  { href: "/portal", label: "Home", match: (p) => p === "/portal" },
  {
    href: "/portal/tasks",
    label: "Tasks",
    match: (p) => p.startsWith("/portal/tasks"),
    module: "tasks",
  },
  {
    href: "/portal/chat",
    label: "Chat",
    match: (p) => p.startsWith("/portal/chat"),
    badge: true,
    module: "chat",
  },
  {
    href: "/portal/dues",
    label: "Dues",
    match: (p) => p.startsWith("/portal/dues"),
    module: "dues",
  },
  {
    href: "/portal/sisec",
    label: "SISec",
    match: (p) => p.startsWith("/portal/sisec"),
    module: "ai_assistant",
  },
  {
    href: "/portal/more",
    label: "More",
    match: (p) =>
      p.startsWith("/portal/more") ||
      p.startsWith("/portal/minutes") ||
      p.startsWith("/portal/pipeline") ||
      p.startsWith("/portal/officers") ||
      p.startsWith("/portal/roster") ||
      p.startsWith("/portal/trestleboard") ||
      p.startsWith("/portal/calendar") ||
      p.startsWith("/portal/bylaws") ||
      p.startsWith("/portal/site"),
  },
];

export function PortalBottomNav({ modules, email }: { modules: LodgeModuleFlags; email?: string | null }) {
  const pathname = usePathname() || "";
  const unread = useChatUnread();
  const tabs = ALL_TABS.filter((t) => demoSessionMayOpen(email, t.href) && (!t.module || modules[t.module]));
  return (
    <nav className="portal-bottom-nav" aria-label="Member portal">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={t.match(pathname) ? "is-active" : undefined}
        >
          <span
            className={`tab-dot${t.badge && unread > 0 ? " has-unread" : ""}`}
            aria-hidden
          />
          <span className="tab-label">
            {t.label}
            {t.badge ? <ChatUnreadPill /> : null}
          </span>
        </Link>
      ))}
    </nav>
  );
}
