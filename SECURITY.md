# Security policy

## Reporting a vulnerability

Please email **hello@ilionit.com** with a description of the issue, the affected version or commit, and steps or a proof of concept if you can share one safely.

- Do not open a public GitHub issue for a vulnerability
- We will acknowledge the report and work with you on a fix and a disclosure timeline
- This is a volunteer-maintained project; we will still treat reports seriously

## Scope

In scope: the LodgeWare application, its Docker image, deploy scripts, and the handling of lodge data (roster, dues, minutes, uploads, session secrets).

Out of scope: a lodge's own server configuration that we do not control, and third-party services (Stripe, a Grand Lodge system, an identity provider) except where LodgeWare mishandles their integration.

## Practice

- Each instance must have a unique `NEXTAUTH_SECRET`
- Do not reuse one lodge's `.env`, Stripe keys, or database on another lodge
- Upgrades should go through `deploy/upgrade.sh` (or a Docker volume-preserving recreate) so a failed start can roll back
