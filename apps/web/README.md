# LodgeWare web app

This is the Next.js application for [LodgeWare](../../README.md) (`lodgeware-web`).

For product overview, modules, tenant config, production, and self-hosting, start at the repository root README.

## Commands

```bash
# From this directory (apps/web)
cp .env.example .env   # then set NEXTAUTH_SECRET, LODGEWARE_ROOT, and TENANT_SLUG=example
npm install
ADMIN_PASSWORD='dev-only-password' npm run db:push && npm run db:seed
npm run dev            # http://localhost:3047
npm test
npm run lint
npm run typecheck
npm run build && npm run start
```

`LODGEWARE_ROOT` must point at the repo root (the folder that contains `tenants/`). `TENANT_SLUG` selects `tenants/<slug>.json`.

`DATABASE_URL=file:./prisma/dev.db` is resolved relative to the Prisma schema directory, so the SQLite file lives at `prisma/prisma/dev.db`.

Default development port is 3047 (not 3000). The Docker image listens on 3000.
