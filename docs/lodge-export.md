# Portable lodge data

A lodge can be moved between LodgeWare instances as one self-contained archive: a versioned JSON manifest, the tenant config, a database dump, and a media folder, packed as `tar.gz`.

Nothing in the archive is tied to a hostname. Source site URLs (`SITE_URL` / `NEXTAUTH_URL`) are rewritten to the placeholder `{{SITE_URL}}` on export and expanded to the target origin on import. IDs are remapped on import so two lodges never share primary keys.

## Commands

From `apps/web`, with the *source* instance environment loaded (`DATABASE_URL`, `TENANT_SLUG`, `UPLOAD_DIR`, `LODGEWARE_ROOT` or `LODGEWARE_DATA`, `SITE_URL`):

```bash
npm run lodge:export -- --lodge example --out /tmp/example-export.tgz
```

`--lodge` accepts a slug or a lodge id.

Import into a **fresh** database (empty, or at least no row with the target slug):

```bash
# Point DATABASE_URL / UPLOAD_DIR / LODGEWARE_DATA at the destination instance first.
npm run lodge:import -- --in /tmp/example-export.tgz --slug newlodge --data-dir /opt/lodgeware/data/newlodge
```

The import refuses to overwrite an existing slug.

## Secrets

- **Never included:** Stripe keys, xAI keys, webhook secrets, `NEXTAUTH_SECRET`, `ADMIN_PASSWORD`, OIDC secrets, and any tenant-file value whose key or value looks like a secret.
- **Omitted by default:** user `passwordHash` and `authentikSub`. Members are imported without passwords and must use a new reset link (or SSO) on the destination.
- **`--include-auth`:** adds password hashes to the archive. Treat that file like a secret. The admin download button never uses this flag.
- **Always omitted:** password-reset tokens and Grand View sync-run cache.

## Archive layout (`formatVersion` 1)

```
manifest.json      format, app version, source slug/name, counts, include flags
tenant.json        tenant config (slug rewritten on import; secrets scrubbed)
data.json          Lodge row plus every lodge-scoped table
media-index.json   which files were packed, with original paths
media/             gallery, minutes, and document files (not public app assets)
```

`data.json` stores dates as `{"$date":"<ISO-8601>"}`. Public photos that already ship in the app (`/gallery/...`) are referenced but not duplicated; uploaded files are stored and given new `/api/media/...` paths on import.

## Admin download

Lodge **admins** can download the same archive (without `--include-auth`) from the Website page in the portal, or `GET /api/portal/export`. Officers who are not admins cannot.

## What is copied

Tenant branding and module flags, content pages, events, gallery (plus media), officers, roster, minutes and bylaws files, dues ledger (years, charges, payments, remittances), pipeline and petitions, tasks, chat, announcements, and website change logs. Lodge settings on the `Lodge` row (colors, meeting, dues amounts, module flags) are included. Destination `.env` is never taken from the archive — configure the new instance yourself.
