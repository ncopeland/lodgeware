# LodgeWare ↔ Grand View

## Modes

| Mode | Behavior |
|------|----------|
| **Without GV** (`integrations.grandview.enabled: false`) | LodgeWare is full SoT. Officers populate roster, officers, settings, dues, pipeline, tasks, chat manually. |
| **With GV** (`enabled: true` + API key) | GV is SoT **only** for configured `scopes`. Local rows become a cache (`source=grandview`, `externalId`, `lastSyncedAt`). |

## Sync scopes

| Scope | Direction | Notes |
|------|-----------|-------|
| `lodge_settings` | pull | Address, meeting, contact |
| `officers` | pull | Line seats; handoff notes stay local |
| `roster` | pull | Members of record |
| `meetings` | pull (optional) | Stated/special calendar |
| **`tasks`** | **pull + push** | GV **Tasks Created by Lodge** — assignable ops (dues notices, audits, etc.) |
| **`petitions`** | **push only** | Web Form 8 / configurable petition → GV prospect + **Petitioned** (or configured event). Pipeline stays LodgeWare SoT. |

## Always LodgeWare-owned (even if GV is on)

- **Dues** — charges & member payments (lodge collects)
- **GL remittances** — what the lodge remits to Grand Lodge
- **Candidate pipeline** — inquiry → petition → EA/FC/MM (web petitions land here first; optional GV push is outbound notify)
- **Group chat** — Lodge + Officers channels (not a GV domain)
- Trestleboard, minutes archive UX, succession handoff notes, gallery, dinners/RSVPs

## Config (`tenants/<slug>.json`)

```json
"integrations": {
  "grandview": {
    "enabled": false,
    "host": "ia.grandview.systems",
    "ouId": "111",
    "scopes": ["lodge_settings", "officers", "roster", "tasks", "petitions"],
    "allowLocalHandoffNotes": true,
    "allowLocalOnlyEvents": true
  }
},
"petition": {
  "enabled": true,
  "pdfEnabled": true,
  "pdfPath": "/forms/Form-8-Petition-for-Membership.pdf",
  "onlineEnabled": true,
  "grandviewSync": true,
  "grandviewEventType": "Petitioned"
}
```

Env when enabling: `GRANDVIEW_API_KEY=...`

### Petition forms

- Default field set = **Iowa Official Form No. 8** (`lib/petition.ts` → `IOWA_FORM_8`)
- Override / build-your-own via `petition.form.sections[]` in tenant JSON (labels, types, `showWhen`, prefills)
- `/join` offers **PDF download** and/or **online form** independently (`pdfEnabled` / `onlineEnabled`)
- Submissions → `PetitionSubmission` + `PipelinePerson` (stage `petition`); email to `CONTACT_TO`
- When GV on + `petitions` in scopes + `grandviewSync` + API key: `GrandViewClient.pushPetition`

Client: `apps/web/src/lib/integrations/grandview.ts` (`pullTasks` / `pushTask` / `pushPetition`)  
SoT: `apps/web/src/lib/source-of-truth.ts`
