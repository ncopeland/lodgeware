## LodgeWare v0.8.2

Security and polish release on top of v0.8.1.

### Security

- Signed-out visitors can no longer reach the members portal, `/setup`, `/admin`, `/api/portal`, or `/api/push`. Requests are rejected in middleware before any page or API handler runs: browsers are redirected to sign in, and members APIs return 401. This includes RSC and prefetch requests.
- The sign-in redirect is built from the lodge's configured public URL (`NEXTAUTH_URL`), not from request headers.

### Changes

- New per-lodge setting `homeOfficersList` (default on) to hide the officers list on the home page. Found in Website settings, Home.
- The current page in the public navigation gets the gold underline, on desktop and phone.
- "LodgeWare" in the footer links to https://lodgeware.net.

### Upgrading

- **Docker:** back up the `/data` volume, pull or build `lodgeware:v0.8.2`, recreate the container with the same volume. Migrations run on start. See `docs/docker.md`.
- **systemd:** `deploy/upgrade.sh --slug <slug> --ref v0.8.2` (backs up, migrates, smokes, rolls back on failure). See `RELEASE.md`.
- No database migrations in this release. Make sure `NEXTAUTH_URL` is set to your public site URL.

See CHANGELOG.md for the full list.

### License

GPL-2.0-or-later.
