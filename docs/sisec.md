# Super Intelligent Secretary (SISec)

SISec is an officer-only assistant for one lodge’s public website. The compact label is **SISec**. The page and chat header is **Super Intelligent Secretary (SISec)**.

The internal module flag remains `modules.ai_assistant`. The chat is available only when that flag is on **and** you have set your own `AI_API_KEY` (or the alias `XAI_API_KEY`) in the instance `.env`. LodgeWare does not ship a shared key or proxy. If the module is on but the key is missing, officers see a short explanation and the chat stays disabled.

## What it can do

It may read and *propose* edits to:

- Content pages: `history`, `what-is-masonry`
- Gallery titles, captions, and attributions
- Public event titles and descriptions

It cannot change dues, users, roles, settings, other lodges, or the filesystem. Tools are an allowlist enforced on the server, scoped to `session` / `getLodge()`. Model output is untrusted.

## Preview and confirm (required)

No tool path publishes live content. `propose_*` tools insert a `SisecPendingChange` row and return a rendered preview plus a diff. The officer must call:

- `POST /api/portal/sisec/pending/:id/confirm` — same officer, same lodge, still pending and unexpired — then the editor’s sanitize/apply/log path runs
- `POST /api/portal/sisec/pending/:id/cancel` — discards the draft

Both the proposal and the publish (or cancel) are written to `ContentChangeLog`. Unconfirmed and cancelled drafts never change the public pages. Previews expire after two hours.

## API

- `POST /api/portal/sisec/chat` — officer chat; rate limited (20 requests / 10 minutes / officer)
- `GET /api/portal/sisec/pending` — that officer’s open previews

The default provider is xAI (`AI_PROVIDER=xai`) at `https://api.x.ai/v1`, default model `grok-4.7`. You may instead set `AI_PROVIDER=openai` (default model `gpt-4o-mini`) or `AI_PROVIDER=custom` with any OpenAI-compatible `AI_BASE_URL` and `AI_MODEL`. `XAI_MODEL` is still accepted as an alias for `AI_MODEL`. See [self-hosting.md](self-hosting.md).

To test the confirm gate without the model:

```bash
cd apps/web
# with the instance env loaded
npx tsx scripts/sisec-gate-test.ts
```
