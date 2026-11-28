# LodgeWare release process

This is the process for a versioned LodgeWare release. Nothing in this file authorizes a push to GitHub or to a container registry. Publishing needs a separate, explicit go-ahead.

## Versioning

- Semantic versioning: `MAJOR.MINOR.PATCH` (and optional pre-release, for example `0.8.1-rc.1`)
- The application version in the root `package.json` and `apps/web/package.json` must match the git tag
- Tags are `v` plus the version: `v0.8.0`
- Branch scheme:
  - `main` — stable history of released work
  - `release/vX.Y` — optional stabilization branch for a minor line
  - feature work on short-lived branches, merged before the tag

## Local steps (automated)

`scripts/release.sh` runs the local gates. It does **not** push tags, create a GitHub release, or push a container image.

```bash
scripts/release.sh --version 0.8.0 --dry-run
scripts/release.sh --version 0.8.0
```

The script:

1. Checks that the working tree is clean and the version matches `package.json`
2. Checks that `CHANGELOG.md` has a heading for this version
3. Runs `npm ci`, `npm run lint`, `npm run typecheck`, and `npm test` in `apps/web`
4. Runs a secret scan (gitleaks if installed, plus a grep for known env names). Hits are reported as file and line counts; values are not printed
5. Builds the web app (`npm run build`)
6. Optionally builds the Docker image tagged `lodgeware:vX.Y.Z` and `ghcr.io/<owner>/lodgeware:vX.Y.Z` locally (not pushed)
7. Creates an annotated git tag `vX.Y.Z` if it does not already exist (skipped under `--dry-run`)

## Secret scan (mandatory on every public sync)

Before any commit is added to the public repository, and again before a tag:

- Run gitleaks (or trufflehog) on the tree
- Grep for `XAI_API_KEY`, `LINODE_TOKEN`, `STRIPE`, `NEXTAUTH_SECRET`, and password assignments that are not placeholders
- Confirm there is no real lodge `tenant.json`, no `.env` (only `.env.example`), no `*.db`, no member photos, and no host secrets
- Confirm default brand assets still have no Masonic emblem

If the scan reports a real secret, stop. Do not tag or publish. Rotate the secret if it was ever used.

## Sync from the private working repo to the public repo

The private history may contain secrets and lodge data, so **do not push the private git history** to the public remote.

1. Check out the release tag in the private repo (read-only)
2. Export a clean tree (`git archive` or rsync of the worktree, excluding `.git`, `node_modules`, `.next`, data, and backups)
3. Apply the public-tree scrub: sample tenants only, emblem-free default marks, no lodge photos, generic deploy docs, GPL license files
4. Run the secret scan
5. Copy the scrubbed tree onto a fresh public clone (or this public repository), as a new commit on `main` — not a merge of private history
6. Run `scripts/release.sh` on that public clone
7. Stop and have the maintainer review the diff, the scan report, and the draft notes
8. Only after explicit approval: `git push` the commit and tag, create the GitHub Release, and optionally `docker push` to GHCR

## Docker image

Build locally:

```bash
docker build -t lodgeware:v0.8.0 -t ghcr.io/ncopeland/lodgeware:v0.8.0 .
```

Sign the image when publishing (for example `cosign sign ghcr.io/ncopeland/lodgeware:v0.8.0`). Do not push from a host that also holds lodge data or production `.env` files. A published image must not contain `.env` files, secrets, or another lodge's data; the Dockerfile copies only the application and the sample `tenants/` files.

## Continuous delivery (after the public repository exists)

`.github/workflows/docker.yml` runs on every push and pull request to `main`. It builds the image and runs `scripts/docker-smoke.sh` (compose up with dummy env and no third-party keys, public site and login return 200, contact form does not crash, data survives a container recreate). That job does **not** push an image.

When a `v*` tag is pushed, the same smoke tests run, then CI builds a multi-arch image (`linux/amd64` and `linux/arm64`) and pushes:

- `ghcr.io/ncopeland/lodgeware:vX.Y.Z`
- `ghcr.io/ncopeland/lodgeware:X.Y.Z`
- `ghcr.io/ncopeland/lodgeware:latest`

using `GITHUB_TOKEN` (`packages: write`). It also creates or updates the GitHub Release for that tag. `scripts/release.sh` still does not push; once you have reviewed a local tag, publishing is `git push origin main` and `git push origin vX.Y.Z` from a machine that does not hold lodge data. CI performs the image publish.

Do not run `docker push` from a host that also holds lodge data or production `.env` files.

## GitHub Release notes template

```markdown
## LodgeWare vX.Y.Z

### Highlights
- …

### Upgrading
- **Docker:** back up the `/data` volume, pull or build `lodgeware:vX.Y.Z`, recreate the container with the same volume. Migrations run on start.
- **systemd:** `deploy/upgrade.sh --slug <slug> --ref vX.Y.Z` (backs up, migrates, smokes, rolls back on failure).

### Changes
See CHANGELOG.md for the full list.

### License
GPL-2.0-or-later.
```

## Hosted instance upgrades

On a multi-instance systemd host, use the existing upgrade script, with a backup before each instance:

```bash
sudo deploy/upgrade.sh --slug testlodge --ref v0.8.0
# then the next instance, primary production last if LODGEWARE_UPGRADE_LAST is set
```

The script writes a run directory under `$LODGEWARE_BACKUP_ROOT/upgrade-<timestamp>/`. Do not skip the backup, and do not point one lodge at another's data directory. Optional Pay Now stays off for any lodge that has not opted in.
