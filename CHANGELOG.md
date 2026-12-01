# Changelog

LodgeWare versions follow [semver](https://semver.org). Each production host can run one versioned codebase; per-lodge state (tenant file, `.env`, database, uploads) lives in a data directory and is not replaced by an upgrade.

## Unreleased

- Any account can be granted Web editor without changing its role. Worshipful Master, Secretary, and admin turn that grant on or off from the roster. The editor uses the parchment or celestial theme. A floating pencil shows or hides edit controls without reloading. Gallery heading, intro, album labels, and credit, plus the calendar heading and intro, save as drafts. Calendar events can be added, edited, or deleted from the public calendar with a confirm step.
- What is Masonry (the Masonry navigation item) can be edited in place as blocks: sections, text, images, links, callouts, and the slideshow. Slides can be added, removed, and reordered. Each slide has an image from an upload or the gallery, a title, body text, alt text, and a short linked credit with a date. The page’s existing text, photos, and links are the starting blocks and slides. Changes stay drafts until Confirm publish. Revert to draft loads an earlier version and still needs confirm.
- Officers can open a point-and-click preview from Website and edit home copy, History, What is Masonry, and custom pages in place. The preview updates as they type and stays officer-only (not indexed). Nothing goes live until Save, which uses the same permission checks, sanitizing, atomic tenant write, change log, and revalidation as the form editor. Gallery, events, and the other settings stay on their current editors. This is the first slice of on-page editing, not a finished visual CMS.
- Worshipful Master, Secretary, and admin can turn on Edit mode on the public pages. Outlined regions (home intro and badge, history box, History, What is Masonry, custom pages, visit intro, join intro, header and footer lines, and gallery captions) save as drafts. Preview shows the draft. Publish is a separate Confirm click. Each confirm keeps the previous text so it can be loaded back as a draft. Photo credits show a short description and a linked source name, not the raw address. Sections can be added, moved, and deleted inside an existing page. SISec page proposals open in the same editor as a draft.

## v0.8.2 — 2026-11-28

- Security: unauthenticated requests to the members portal, `/setup`, `/admin`, `/api/portal`, and `/api/push` are rejected in middleware before any protected page or API handler runs. Signed-out visitors are redirected to sign in; members APIs return 401. The gate covers plain requests, RSC (`RSC: 1`), and prefetch (`?_rsc=`), so a 307 no longer includes portal page content in the body. Layouts and pages keep their session checks.
- The members-portal auth redirect uses the lodge's public site URL (`NEXTAUTH_URL`) when building the `Location` header, so signed-out visitors are sent to the public host rather than `localhost` on the internal listen port. Next.js middleware requires an absolute `Location`. A spoofed `X-Forwarded-Host` cannot override the configured origin.
- New per-lodge setting `homeOfficersList` (default on) controls whether the officers list appears on the home page. When off, the home page omits the list even if an officers heading is set. Editable in Website settings, Home section.
- The current page in the public site navigation is marked with the same gold underline used on hover, on desktop and in the phone menu. Nested paths such as `/calendar/events` keep the parent item current; a Home link matches only the exact home page. The current link also has `aria-current="page"`.
- The word “LodgeWare” in the “Powered by LodgeWare” footer is a same-tab link to https://lodgeware.net. “Powered by” stays plain text. The link uses the theme’s footer link style.

## v0.8.1 — 2026-11-28

- Security: update vulnerable dependencies. `next` and `eslint-config-next` move from 15.5.25 to 15.5.29 (image-optimization RCE, server-action DoS, cache poisoning, and related 15.5.x fixes). npm overrides pin `postcss` 8.5.34, `@auth/core` 0.41.3, `cookie` 0.7.2, `deepmerge-ts` 8.0.2, and `effect` 3.22.5 so `npm audit` is clean without a Prisma 7 or next-auth 5 major upgrade.

## v0.8.0 — 2026-11-27

First public source release.

- Relicensed as GPL-2.0-or-later (see `docs/licenses.md`). Earlier private copies were marked MIT
- Default LodgeWare logo, favicon, and app icons are an emblem-free “LW” monogram. A lodge emblem is optional and comes only from tenant config (`branding.mark`)
- Ships the Docker self-host image, Compose file, setup wizard, and first-run import that were tagged earlier on the v0.7.0 line, on top of the v0.5.18 application
- Public tree is a fresh git history. Real lodge tenants, member data, photos, and host-specific configuration were removed. Sample tenants are `example` and `testlodge` only
- Documented release process (`RELEASE.md`, `scripts/release.sh`) and GitHub Actions CI (lint, typecheck, tests, Docker build)

This tag is **v0.8.0**, not v0.6.0, because v0.6.0 and v0.7.0 already exist as earlier tags (new-lodge script and Docker package) on a branch that does not include the v0.5.14–v0.5.18 work. v0.8.0 is the next unused semver and is based on v0.5.18 plus that Docker work.

## v0.5.18 — 2026-11-27

- Dues: “Refund or correct…” on charges with payments. Officers can record a refund (amount up to what was paid, how it was paid back, optional reference, required reason) as a negative ledger entry, or mark any payment or refund as “entered in error” with a required reason; the entry stays in the ledger crossed out and stops counting, and the correction can be undone. Every refund, correction, and undo is in the change log. Ledger only: nothing is sent to Stripe or any processor. Balances, charge status, Pay Now amounts, and the void check all use the net paid amount. Plain payments must now be more than $0
- Custom pages move from the footer to the top menu (up to two inline; three or more under “More”). The phone menu lists them and scrolls if long
- Migration `20261127230000_dues_refunds_corrections`: additive columns on DuesPayment (`kind`, `reason`, `voidedAt`, `voidedBy`, `voidReason`)

## v0.5.17 — 2026-11-27

- Dues: officers who manage dues can void a charge with a required reason. The charge is kept (never deleted) with who voided it and when, and every void and undo is written to the change log. Void charges are excluded from the Outstanding and Collected totals, can't take payments or Pay Now, and are listed under “Voided charges” with an Undo button. Charges that already have payments can't be voided
- Custom pages: officers can add, edit, reorder, hide/show, and delete extra public pages from Website → Pages. Pages are served at `/p/<address>`
- Migration `20261127200000_dues_void_custom_pages`: additive columns only

## v0.5.16.3 — 2026-11-27

- Read embedded credentials from `document.URL` (Firefox hides them from `location.href` but still resolves fetches against them)

## v0.5.16.2 — 2026-11-27

- Fix the embedded-credentials reload check (read the address with `URL`; `Location` has no username field)

## v0.5.16.1 — 2026-11-27

- Hotfix: pages opened through a link with basic-auth credentials in the address now reload without them, so Firefox no longer blocks saves and session checks

## v0.5.16 — 2026-11-27

- Officers: edit title, holder, email, and term; add and remove seats (principal chairs can be cleared but not removed)
- Minutes, bylaws, roster, pipeline, and chat: edit and delete with confirmation; deleted files move to `uploads/.deleted`; every change is logged
- Roster and Minutes fit on a phone screen
- Website page: after a save, the success or error message appears in the section that was saved

## v0.5.15.3 — 2026-11-27

- Same embedded-credentials detection as v0.5.16.3, on the v0.5.15 line

## v0.5.15.2 — 2026-11-27

- Same fix as v0.5.16.2, on the v0.5.15 line

## v0.5.15.1 — 2026-11-27

- Hotfix for Firefox save failure when the URL has embedded credentials, on the v0.5.15 line

## v0.5.15 — 2026-11-27

- Fix Website page overflow on phones (jump bar stretched the portal column)
- On desktop the jump bar wraps and jump links leave room for it

## v0.5.14 — 2026-11-27

- Website settings redesign: anchored sections, sticky jump bar, and forms for identity, contact, meetings, home page, petition, social links, appearance, pages, gallery, and events
- Each save validates input, writes `tenant.json` atomically, updates matching Lodge columns, and revalidates pages without a restart
- Settings are limited to the Worshipful Master, Secretary, and admins; other officers can still edit pages and the gallery
- Gallery editor: albums and date-taken fields; events are edited on the calendar

## v0.5.13 — 2026-11-24

- Website editor: History and What is Masonry drafts autosave in the browser

## v0.5.12 — 2026-11-24

- An explicit empty `publicCopy.facebookLinkText` hides the intro Facebook text link while leaving the CTA button

## v0.5.11 — 2026-11-24

- Public `/join` PDF download is filled from the current lodge (name, number, city, petition fee) into Iowa Form 8 blanks

## v0.5.10 — 2026-11-24

- Honor the Iowa petition preset when `tenant.json` omits an explicit form

## v0.5.9 — 2026-11-24

- Resolve Grand Lodge defaults from lodge state and affiliation

## v0.5.8 — 2026-11-24

- Remove hidden fallback defaults in shared code in favor of per-tenant config

## v0.5.7 — 2026-11-24

- Make petition fee help config-driven instead of lodge-specific

## v0.5.6 — 2026-11-24

- Optional configured home-page hero image

## v0.5.5 — 2026-11-24

- Optional home-page officers list, contact links, and Facebook CTA

## v0.5.4 — 2026-11-24

- Open gallery photo links in a new browser tab

## v0.5.3 — 2026-11-24

- Gallery pagination: a one-page gap shows the missing page number

## v0.5.2 — 2026-11-23

- Replace the install page instructions with per-platform steps

## v0.5.1 — 2026-11-23

- Remove the Native companion roadmap card from the install page

## v0.7.0 — 2026-11-23

- Self-host Docker image, Compose file, Caddy TLS profile, and first-run import
- Tagged on the infrastructure line; application features continued on 0.5.x and are included in v0.8.0

## v0.6.0 — 2026-11-23

- `deploy/new-lodge.sh` to stand up a sandboxed lodge instance
- Tagged on the infrastructure line; see the note under v0.7.0

## v0.5.0 — 2026-11-23

- Unit tests for role gates, auth rate limits, lodge-scoped queries, SISec propose/confirm, and lodge export isolation. `npm test` runs in `deploy/release-check.sh`
- `deploy/smoke-instance.sh` after each instance restart during an upgrade
- Nightly instance backups (`deploy/nightly-backup.sh`)

## v0.4.0 — 2026-11-23

- Security hardening: each lodge runs as its own system user with systemd sandboxing
- Upgrades build in a release directory and flip `current` only after a successful build and release check
- Security headers and CSP; auth endpoints are rate limited
- `deploy/check-secrets.sh` requires a unique `NEXTAUTH_SECRET` per instance (hash compare; values are never printed)

## v0.3.0 — 2026-11-23

- Super Intelligent Secretary (SISec), dues Pay Now, and tenant-driven public copy for gallery and visit text

## v0.2.0 — 2026-11-23

- Portable lodge archives and a multi-instance upgrade path
- Officer website editor for pages, gallery, and events

## v0.1.0 — 2026-11-23

- Initial baseline of the LodgeWare codebase, tenant branding, and module flags
