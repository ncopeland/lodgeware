# Security

LodgeWare is designed so that one lodge's data is not visible to another lodge's process, and so that upgrades cannot wipe a running build.

## Isolation

Code is built once per version into `$LODGEWARE_RELEASES/<tag>` (default `/opt/lodgeware/releases/<tag>`). Each lodge keeps its state in `$LODGEWARE_DATA_ROOT/<slug>/` and should run as its own system user, `lodgeware-<slug>`, so one lodge's process cannot read another lodge's database, uploads, or `.env`.

- `deploy/harden-instance.sh` creates the user if needed and tightens directory ownership and mode
- `deploy/install-unit.sh` renders `deploy/lodgeware.service.tmpl` into `/etc/systemd/system/<unit>`
- The unit uses systemd sandboxing (`NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp`, `ReadWritePaths` limited to that lodge's data dir)

## Secrets

- Never commit `.env` files. `NEXTAUTH_SECRET` must be unique per instance
- `deploy/check-secrets.sh` compares secret hashes and never prints values
- Stripe keys, if used, are lodge-owned and named only as environment variable *names* in the tenant file
- AI keys (`AI_API_KEY` or `XAI_API_KEY`) are optional, lodge-owned, and only used when `modules.ai_assistant` is on. There is no shared key or proxy.
- SMTP credentials, Stripe keys, Turnstile keys, and Grand View keys are likewise optional and lodge-owned. Missing keys disable that feature instead of crashing the site.
- Web Push VAPID keys are optional and lodge-owned. Push stays off unless `modules.push` is on and `WEB_PUSH_VAPID_PUBLIC_KEY` / `WEB_PUSH_VAPID_PRIVATE_KEY` are set. Endpoints, keys, and subscription secrets are not written to logs. The private key is stripped from lodge exports.

## Upgrades

`deploy/upgrade.sh` clones the requested git ref into a staging directory, runs `npm ci`, `prisma generate`, `next build`, and `deploy/release-check.sh`, and only then renames it into place. If any step fails, the staging dir is deleted and **no instance is touched**. After a good build, each selected lodge is backed up, migrated, hardened, then its `current` link is flipped atomically and its unit restarted. If a health check fails, the script restores that lodge's previous `current` target, database, uploads, tenant, and env, and restarts it.

To prove the rollback path on a non-primary instance:

    sudo /opt/lodgeware/deploy/upgrade.sh --slug example --test-rollback

This forces a failed release check (must not flip or restart anything) and then flips that instance to a deliberately broken probe release (must roll back and come back healthy). Set `LODGEWARE_PROTECTED_UNIT` if another unit on the same host must be shown not to restart.

## Headers and auth

Security headers and a Content-Security-Policy are applied on every response. Auth endpoints are rate limited (sign-in and password reset). Report vulnerabilities to hello@ilionit.com (see `SECURITY.md`).
