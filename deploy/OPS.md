# LodgeWare operations

This file is a short map of a self-hosted or systemd install. Docker users should start with `docs/self-hosting.md` (and `docs/docker.md`).

## Layout

Override the defaults with environment variables if you use a different prefix (for example a multi-instance host).

| Item | Default path |
| --- | --- |
| Application tree | `/opt/lodgeware` (`LODGEWARE_REPO`) |
| Per-lodge state | `/opt/lodgeware/data/<slug>/` (`LODGEWARE_DATA_ROOT`) — `tenant.json`, `.env`, `dev.db`, `uploads/`, `current` |
| Built releases | `/opt/lodgeware/releases/<tag>` (`LODGEWARE_RELEASES`) |
| Backups | `/opt/lodgeware/backups/` (`LODGEWARE_BACKUP_ROOT`) |
| Sample tenant | `tenants/example.json` |

Never commit `.env` files, databases, or uploads. `deploy/check-secrets.sh` can confirm each instance has its own `NEXTAUTH_SECRET` (it compares hashes and does not print values).

## systemd

`deploy/lodgeware.service.tmpl` is the unit template. `deploy/install-unit.sh` installs a unit for one slug. Example units with placeholders are in `deploy/examples/`.

## Upgrades

`deploy/upgrade.sh` backs up each selected instance, builds in a release directory, runs `deploy/release-check.sh`, flips the `current` symlink, restarts the unit, smokes the instance, and rolls back on failure. See `RELEASE.md`.

    deploy/upgrade.sh --slug example --ref v0.8.0

Optional: `LODGEWARE_UPGRADE_FIRST`, `LODGEWARE_UPGRADE_LAST`, and `LODGEWARE_PROTECTED_UNIT` control restart order and a sibling-unit guard during `--test-rollback`.

## Backups

`deploy/nightly-backup.sh` (and the matching timer) copies each lodge's database, uploads, tenant file, and env into the backup root. See `docs/backups.md`.
