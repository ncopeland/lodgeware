# LodgeWare — self-host vs Ilion-hosted

## What it is

LodgeWare is a lodge-scoped ops platform: public brochure site, member trestleboard, calendar, minutes archive, officer succession, and a light roster. It **complements** Grand View (membership of record) rather than replacing it.

## Ilion-hosted (~$10/mo target)

- We run the LXC/app, TLS, backups, and Authentik SSO wiring.
- Your lodge gets `yourlodge.ilionit.com` (or custom domain).
- Modules toggled per tenant JSON.

## Self-host

- Debian 12 LXC (or bare metal/VM) via `deploy/lxc/provision-ct.sh`.
- You bring Postgres or keep SQLite; Authentik/OIDC optional (bootstrap password for officers).
- You handle DNS, TLS, and backups.

## Modules (feature flags)

`trestleboard` · `calendar` · `minutes` · `officers` · `roster` · `dues` · `pipeline` · `tasks` · `chat` · `stripe` · `ai_assistant` · `push`

Flags live in `tenants/<slug>.json` and on the `Lodge` row. The UI hides routes when a flag is off. `stripe`, `ai_assistant`, and `push` stay off unless a lodge opts in and supplies its own keys. Web Push uses lodge-generated VAPID keys and does not use a shared push service.

## Not included

Grand View live sync (client is a stub awaiting partner API access), multi-lodge billing UI, ritual content. Dues ledger is built; online card payments require `modules.stripe` plus lodge-owned keys.
