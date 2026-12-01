"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { navItemIsActive } from "../lib/nav-active";

function NavLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "/";
  const active = navItemIsActive(href, pathname);
  const classes = [className, active ? "is-active" : null].filter(Boolean).join(" ");
  return (
    <Link
      href={href}
      className={classes || undefined}
      aria-current={active ? "page" : undefined}
    >
      {children}
    </Link>
  );
}

export function SiteHeader({
  lodgeName,
  number,
  headerLine,
  showCalendar = true,
  pages = [],
  markSrc = "/brand-mark-72.webp",
}: {
  lodgeName: string;
  number: string;
  headerLine: string;
  showCalendar?: boolean;
  /** Visible officer-created pages (/p/<address>), in their set order. */
  pages?: { slug: string; title: string }[];
  /** Lodge emblem if the tenant provided one; otherwise the default LodgeWare mark. */
  markSrc?: string;
}) {
  const [open, setOpen] = useState(false);
  // Up to two custom pages sit inline; three or more go under "More".
  const inlinePages = pages.length <= 2 ? pages : [];
  const morePages = pages.length > 2 ? pages : [];

  return (
    <header className="site-header">
      <div className="wrap header-inner">
        <Link href="/" className="brand" onClick={() => setOpen(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="brand-mark"
            src={markSrc}
            alt=""
            width={36}
            height={36}
            aria-hidden
          />
          <span>
            <strong>
              {lodgeName} No. {number}
            </strong>
            <em>{headerLine}</em>
          </span>
        </Link>
        <button
          type="button"
          className="nav-toggle"
          aria-expanded={open}
          aria-controls="site-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((v) => !v)}
        >
          <span />
          <span />
          <span />
        </button>
        <nav
          id="site-nav"
          className={`nav${open ? " is-open" : ""}`}
          onClick={(e) => {
            const t = e.target as HTMLElement;
            // Opening "More" must not close the phone menu.
            if (t.closest("summary")) return;
            t.closest("details")?.removeAttribute("open");
            setOpen(false);
          }}
        >
          <NavLink href="/history">History</NavLink>
          <NavLink href="/gallery">Gallery</NavLink>
          {showCalendar ? <NavLink href="/calendar">Calendar</NavLink> : null}
          <NavLink href="/visit">Visit</NavLink>
          <NavLink href="/join">Join</NavLink>
          <NavLink href="/what-is-masonry">Masonry</NavLink>
          {inlinePages.map((p) => (
            <NavLink key={p.slug} href={`/p/${p.slug}`}>
              {p.title}
            </NavLink>
          ))}
          {morePages.length ? (
            <details className="nav-more">
              <summary>More</summary>
              <div className="nav-more-menu">
                {morePages.map((p) => (
                  <NavLink key={p.slug} href={`/p/${p.slug}`}>
                    {p.title}
                  </NavLink>
                ))}
              </div>
            </details>
          ) : null}
          <NavLink href="/portal" className="nav-cta">
            Members
          </NavLink>
          <NavLink href="/install" className="nav-install">
            Get the app
          </NavLink>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter({
  footerLine,
  footerSlot,
  jurisdictionUrl,
  jurisdictionLinkText,
  showCalendar = true,
}: {
  footerLine: string;
  footerSlot?: ReactNode;
  jurisdictionUrl?: string;
  jurisdictionLinkText?: string;
  showCalendar?: boolean;
}) {
  return (
    <footer className="site-footer">
      <div className="wrap footer-inner">
        <p>
          {footerSlot ?? footerLine}
          {jurisdictionUrl && jurisdictionLinkText ? (
            <>
              {" "}
              · under the{" "}
              <a
                href={jurisdictionUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {jurisdictionLinkText}
              </a>
            </>
          ) : null}
        </p>
        <p className="muted footer-actions">
          {showCalendar ? (
            <a className="tap-link" href="/calendar">
              Calendar of events
            </a>
          ) : null}
          <a className="tap-link" href="/join">
            Petition to join
          </a>
          <a className="tap-link" href="/visit#contact">
            Contact the lodge
          </a>
          <a className="tap-link" href="/install">
            Install app
          </a>
        </p>
        <p className="muted tiny">
          Powered by{" "}
          <a href="https://lodgeware.net">LodgeWare</a>
        </p>
      </div>
    </footer>
  );
}
