"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

type BadgeNav = Navigator & {
  setAppBadge?: (n?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

const ChatUnreadContext = createContext(0);

async function applyAppBadge(count: number) {
  const nav = navigator as BadgeNav;
  try {
    if (count > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(count);
    } else if (typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    }
  } catch {
    /* unsupported / permission */
  }
}

export function ChatUnreadProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/portal/chat/unread", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as { count?: number };
      const n = Math.max(0, Number(data.count) || 0);
      setCount(n);
      await applyAppBadge(n);
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh(), 45_000);
    const onFocus = () => void refresh();
    const onVis = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("lodgeware:chat-read", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("lodgeware:chat-read", onFocus);
    };
  }, [refresh]);

  return (
    <ChatUnreadContext.Provider value={count}>
      {children}
    </ChatUnreadContext.Provider>
  );
}

export function useChatUnread() {
  return useContext(ChatUnreadContext);
}

export function ChatUnreadPill() {
  const count = useChatUnread();
  if (count <= 0) return null;
  return (
    <span className="nav-unread" aria-label={`${count} unread chat messages`}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
