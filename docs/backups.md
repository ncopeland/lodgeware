# Backups

Nightly backups are taken by `deploy/nightly-backup.sh`, usually from `deploy/lodgeware-nightly-backup.timer` (default 02:15 in the host timezone). Each lodge gets a SQLite `.backup` plus uploads, tenant file, and env, with 14 daily and 8 weekly copies under `$LODGEWARE_BACKUP_ROOT/nightly` (default `/opt/lodgeware/backups/nightly`):

    /opt/lodgeware/backups/nightly/daily/<slug>/YYYY-MM-DD/
    /opt/lodgeware/backups/nightly/weekly/<slug>/YYYY-Www/

Run one manually:

    sudo /opt/lodgeware/deploy/nightly-backup.sh
    sudo /opt/lodgeware/deploy/nightly-backup.sh --slug example

Upgrade-time backups (taken by `deploy/upgrade.sh` into `$LODGEWARE_BACKUP_ROOT/upgrade-<timestamp>/`) are separate and are not rotated by this timer.

## Restore a single slug

Restore one lodge at a time. Downtime should stay limited to the stop/start window.

1. Pick a daily (or weekly) folder, for example `/opt/lodgeware/backups/nightly/daily/example/2026-11-23/`
2. Stop that lodge's systemd unit only
3. Copy the files back into `/opt/lodgeware/data/<slug>/`:

```bash
SLUG=example
SRC=/opt/lodgeware/backups/nightly/daily/$SLUG/2026-11-23
DATA=/opt/lodgeware/data/$SLUG
cp -a "$SRC/dev.db" "$DATA/dev.db"
cp -a "$SRC/tenant.json" "$DATA/tenant.json"
cp -a "$SRC/.env" "$DATA/.env"
rm -rf "$DATA/uploads"
cp -a "$SRC/uploads" "$DATA/uploads"
```

4. Start the unit and smoke it:

```bash
systemctl start lodgeware-$SLUG.service
/opt/lodgeware/deploy/smoke-instance.sh --slug "$SLUG"
```

Do not restore one lodge's `.env` onto another lodge — session secrets and Stripe keys are per instance.
