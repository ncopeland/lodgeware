"use client";

import Link from "next/link";
import { useState } from "react";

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
          <Link href="/history">History</Link>
          <Link href="/gallery">Gallery</Link>
          {showCalendar ? <Link href="/calendar">Calendar</Link> : null}
          <Link href="/visit">Visit</Link>
          <Link href="/join">Join</Link>
          <Link href="/what-is-masonry">Masonry</Link>
          {inlinePages.map((p) => (
            <Link key={p.slug} href={`/p/${p.slug}`}>
              {p.title}
            </Link>
          ))}
          {morePages.length ? (
            <details className="nav-more">
              <summary>More</summary>
              <div className="nav-more-menu">
                {morePages.map((p) => (
                  <Link key={p.slug} href={`/p/${p.slug}`}>
                    {p.title}
                  </Link>
                ))}
              </div>
            </details>
          ) : null}
          <Link href="/portal" className="nav-cta">
            Members
          </Link>
          <Link href="/install" className="nav-install">
            Get the app
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter({
  footerLine,
  jurisdictionUrl,
  jurisdictionLinkText,
  showCalendar = true,
}: {
  footerLine: string;
  jurisdictionUrl?: string;
  jurisdictionLinkText?: string;
  showCalendar?: boolean;
}) {
  return (
    <footer className="site-footer">
      <div className="wrap footer-inner">
        <p>
          {footerLine}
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
