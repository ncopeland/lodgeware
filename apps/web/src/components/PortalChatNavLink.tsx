"use client";

import Link from "next/link";
import { ChatUnreadPill } from "@/components/ChatUnread";

export function PortalChatNavLink() {
  return (
    <Link href="/portal/chat" className="portal-nav-chat">
      Chat
      <ChatUnreadPill />
    </Link>
  );
}
