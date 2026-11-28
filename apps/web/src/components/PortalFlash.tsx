"use client";

import { useEffect, useRef } from "react";

/**
 * Success / error message shown next to the thing that was saved. On mount it
 * scrolls itself into view (server-action redirects drop the #anchor).
 */
export function PortalFlash({
  kind,
  children,
}: {
  kind: "ok" | "err";
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "center" });
  }, []);
  return (
    <p
      ref={ref}
      className={`flash ${kind === "ok" ? "flash-ok" : "flash-error"}`}
      role={kind === "ok" ? "status" : "alert"}
    >
      {children}
    </p>
  );
}

/**
 * Keeps --sticky-top equal to the bottom of the site header so the Website
 * page's jump bar sits flush under it at any header height.
 */
export function StickyHeaderOffset() {
  useEffect(() => {
    const header = document.querySelector("header");
    if (!header) return;
    const set = () =>
      document.documentElement.style.setProperty(
        "--sticky-top",
        `${Math.round(header.getBoundingClientRect().height)}px`,
      );
    set();
    const ro = new ResizeObserver(set);
    ro.observe(header);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty("--sticky-top");
    };
  }, []);
  return null;
}
