# Jurisdiction registry

LodgeWare looks up a lodge's Grand Lodge from the lodge **state** and the
**style / affiliation** chosen at first-time setup (`/setup`) or later in
Website settings (`/portal/site`).

The public “Install the app” page at `/install` is unchanged — it remains the
PWA install guide. New lodges set their style at `/setup`.

## How resolution works

1. If `tenant.json` has `"jurisdictionAuto": false`, the registry is not used
   (this is how Test Lodge No. 999 stays sample data even though its state is
   `IA`).
2. The state is taken from `tenant.state`, then `address.state`, then
   `mailing.state`, then an **offline** ZIP prefix lookup of `address.zip` /
   `mailing.zip`. City alone is not used (too many shared names). There is no
   paid geocoding API.
3. Affiliation selects the family:
   - `A.F. & A.M.` or `F. & A.M.` → the state's **mainstream** Grand Lodge
   - `Prince Hall (PHA)` → the **Prince Hall** Grand Lodge for that state
     (or a neighboring PHA Grand Lodge that also serves it)
   - `Other` → no automatic Grand Lodge; use tenant overrides if you need links
4. Explicit `publicCopy` and `petition` fields in `tenant.json` always win,
   including an empty string (used to keep a footer free of an auto-inserted
   Grand Lodge link).
5. If the state is missing or not in the registry, the lodge-neutral defaults
   from v0.5.8 apply and the server logs a `[lodgeware:jurisdiction]` warning.

Iowa is filled in completely (name, website, path-to-membership, petition
wording, and Iowa Form 8) so Iowa lodges can keep the same public Grand Lodge copy
without hard-coding those strings in shared code. Other U.S. jurisdictions
include the official name and website only where those were verified from
the sources below; petition forms and membership paths are left empty until
someone verifies them.

## Adding a state

Add **one object** to the `JURISDICTIONS` array in
`apps/web/src/lib/jurisdiction-registry.ts`. For a state that also has a
Prince Hall Grand Lodge, add a second object with `"family": "pha"`.

```ts
{
  state: "MN",
  family: "mainstream",
  name: "Grand Lodge of Minnesota A.F. & A.M.",
  shortName: "Grand Lodge of Minnesota",
  website: "https://www.mn-masons.org/",
  usualStyle: "A.F. & A.M.",
  // Optional, only after you have verified them:
  // pathToMembershipUrl, pathToMembershipLinkText, whatIsMasonryText,
  // petitionPreset, petitionPdfPath, petitionPdfEnabled,
  // petitionJurisdictionLabel, petitionPdfIntro
},
```

If a Prince Hall Grand Lodge also covers neighboring states, set
`alsoServes: ["ID", "MT"]` on that entry rather than duplicating it.

Do not invent a petition PDF or a “path to membership” URL. Prefer official
Grand Lodge or MSANA / PHA directory sources, and note the source in the
file header if you change the convention.

## Sources (2026-11-24)

- Mainstream websites: [MSANA jurisdictional websites](https://msana.com/services/jurisdictional-websites/)
- Mainstream usual style: [Grand Lodge of Connecticut, Recognized Grand Lodges](https://ctfreemasons.net/recognized-grand-lodges/)
- Prince Hall names and websites: [MWPHGL directory](https://www.mwphgl.org/grand-lodge-directory/)
- Iowa petition / path-to-membership wording: published by the Grand Lodge of Iowa for subordinate lodges
