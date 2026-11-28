Tenant JSON lives at the repository root, not here.

  $LODGEWARE_ROOT/tenants/<slug>.json

`loadTenantFile()` only reads `$LODGEWARE_ROOT/tenants` (or `../../tenants` when the current directory is `apps/web`).
Do not put a second copy in this directory.

This public tree ships two sample tenants, `example` and `testlodge`. Neither is a real lodge. Replace or copy `tenants/example.json` for your lodge, and point `TENANT_SLUG` at your slug.

A lodge emblem belongs in the tenant file (`branding.mark`, a site-relative path such as `/api/media/site/logo.png`), not in LodgeWare's default icons.
