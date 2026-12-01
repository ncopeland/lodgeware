"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { EDIT_COOKIE, type EditMode } from "@/lib/site-regions";

const EditModeContext = createContext<{ allowed: boolean; on: boolean; toggle: () => void } | null>(null);

export function useEditChrome(): boolean {
  const ctx = useContext(EditModeContext);
  if (!ctx) return true;
  return ctx.allowed && ctx.on;
}

function writeMode(on: boolean) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  if (on) {
    document.cookie = `${EDIT_COOKIE}=edit; Path=/; Max-Age=${60 * 60 * 8}; SameSite=Lax${secure}`;
  } else {
    document.cookie = `${EDIT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  }
  try {
    localStorage.setItem(EDIT_COOKIE, on ? "edit" : "off");
  } catch {
    /* private mode */
  }
}

export function EditModeProvider({
  allowed,
  initialMode,
  children,
}: {
  allowed: boolean;
  initialMode: EditMode;
  children: ReactNode;
}) {
  const [on, setOn] = useState(allowed && initialMode !== "off");
  useEffect(() => {
    if (!allowed) return;
    try {
      const saved = localStorage.getItem(EDIT_COOKIE);
      if (saved === "edit" && !on) setOn(true);
      if (saved === "off" && on) setOn(false);
    } catch {
      /* ignore */
    }
    // Hydration already matched the server cookie. Sync a later local choice once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);
  return (
    <EditModeContext.Provider
      value={{
        allowed,
        on,
        toggle: () => {
          setOn((current) => {
            writeMode(!current);
            return !current;
          });
        },
      }}
    >
      {children}
    </EditModeContext.Provider>
  );
}

/** Edit controls stay in the page and appear only while edit mode is on. */
export function EditOnly({ children }: { children: ReactNode }) {
  const chrome = useEditChrome();
  if (!chrome) return null;
  return <>{children}</>;
}

/** Swaps the public page for the editor without a reload. */
export function WhenEditing({ editing, viewing }: { editing: ReactNode; viewing: ReactNode }) {
  const chrome = useEditChrome();
  return chrome ? editing : viewing;
}

export function EditModeToggle() {
  const ctx = useContext(EditModeContext);
  if (!ctx?.allowed) return null;
  return (
    <button
      type="button"
      className="edit-mode-toggle"
      aria-pressed={ctx.on}
      aria-label="Edit mode on/off"
      onClick={ctx.toggle}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
        />
      </svg>
    </button>
  );
}
