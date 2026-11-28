## LodgeWare v0.8.1

Security release: dependency updates on top of v0.8.0. No application feature changes.

### Security

- `next` and `eslint-config-next` move from 15.5.25 to 15.5.29 (image-optimization RCE, server-action DoS, cache poisoning, and related 15.5.x fixes)
- npm overrides pin `postcss` 8.5.34, `@auth/core` 0.41.3, `cookie` 0.7.2, `deepmerge-ts` 8.0.2, and `effect` 3.22.5 so `npm audit` reports 0 vulnerabilities, without a Prisma 7 or next-auth 5 major upgrade

### Upgrading

- **Docker:** back up the `/data` volume, pull or build `lodgeware:v0.8.1`, recreate the container with the same volume. Migrations run on start. See `docs/docker.md`.
- **systemd:** `deploy/upgrade.sh --slug <slug> --ref v0.8.1` (backs up, migrates, smokes, rolls back on failure). See `RELEASE.md`.

### Changes

See CHANGELOG.md for the full list.

### License

GPL-2.0-or-later.
