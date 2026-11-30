Tenant JSON lives at the repository root, not here.

  $LODGEWARE_ROOT/tenants/<slug>.json

`loadTenantFile()` only reads `$LODGEWARE_ROOT/tenants` (or `../../tenants` when the current directory is `apps/web`).
Do not put a second copy in this directory.

This public tree ships two sample tenants, `example` and `testlodge`. Neither is a real lodge. Replace or copy `tenants/example.json` for your lodge, and point `TENANT_SLUG` at your slug.

A lodge emblem belongs in the tenant file (`branding.mark`, a site-relative path such as `/api/media/site/logo.png`), not in LodgeWare's default icons.

## Authentik groups

`authentikGroups` maps a portal role key to an identity-provider group name. Every key is optional. An empty object is email-and-password sign-in.

Legacy keys still work: `member`, `officer`, `admin`, `wm`, `sw`, `jw`, `treasurer`, `secretary`, `sd`, `jd`.

Optional keys for the current role codes: `PM`, `MM`, `EA`, `FC`, `WM`, `SW`, `JW`, `SD`, `JD`, `SS`, `JS`, `SEC`, `TREAS`, `CHAP`, `WEBM`. A matching legacy chair group is stored as the new code (`wm` becomes `WM`, `secretary` becomes `SEC`). `member` stays `member` and is not treated as `MM`, because that brother may be an Entered Apprentice or a Fellow Craft. `officer` stays `officer` and is not treated as `PM`. `admin` stays `admin`.

A lodge that already names groups `lodgeware-<slug>-<role>` can add an optional `pm` or `PM` entry in the same way. The value is that lodge's own group name. LodgeWare does not create identity-provider groups.

Lodge affiliation is not a group and is not stored inside the role. It is the separate Lodge field on the user (`lodgeName`).
