# Contributing to LodgeWare

Thank you for helping improve a tool for lodges. This project is licensed under GPL-2.0-or-later. By contributing, you agree that your contributions are licensed under the same terms, and that you will follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- Use the sample tenants (`example`, `testlodge`) only. Do not commit a real lodge's `tenant.json`, `.env`, database, uploads, member names, or photos
- Do not add a Masonic emblem (square and compasses, the letter G, and similar) to the default LodgeWare logo, favicon, or app icons. A lodge emblem belongs in that lodge's tenant config
- Never commit secrets. `deploy/check-secrets.sh` and a secret scan run before a release (see `RELEASE.md`)

## Development

```bash
cd apps/web
cp .env.example .env   # then set NEXTAUTH_SECRET and TENANT_SLUG=example
npm install
npm run db:push
ADMIN_PASSWORD='dev-only-password' npm run db:seed
npm run dev            # http://localhost:3047
```

Useful checks (all of these run in CI):

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

## Pull requests

- Keep changes focused. Mention the user-facing behavior in the description
- Update `CHANGELOG.md` under an "Unreleased" heading when the change is user-visible
- Add or extend tests when you change roles, tenant defaults, payments, petitions, or data isolation
- Do not include lodge data, even in fixtures. Use clearly fictional names and `@example.com` addresses

## Code of conduct

Be respectful. This software is used by volunteers in a fraternal setting. Disagreements about ritual or jurisdiction do not belong in the issue tracker; keep discussion to the software.
