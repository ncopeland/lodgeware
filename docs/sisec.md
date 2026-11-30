# Super Intelligent Secretary (SISec)

SISec is an officer-only assistant for one lodge’s public website, and, when Lemur Ledger is on, for previewing a statement import. The compact label is **SISec**. The page and chat header is **Super Intelligent Secretary (SISec)**.

The internal module flag remains `modules.ai_assistant`. The chat is available only when that flag is on **and** you have set your own `AI_API_KEY` (or the alias `XAI_API_KEY`) in the instance `.env`. LodgeWare does not ship a shared key or proxy. If the module is on but the key is missing, officers see a short explanation and the chat stays disabled.

The message microphone dictates into the chat box. It does not record a meeting. Meeting recording is a separate control and stays off until an officer stores that the lodge rules permit it. See below.

## What it can propose

Proposals stay inside what the officer website editor already allows:

- History and What is Masonry
- Home and visit text: intro, badge, picture caption and alt text, history box, officers-list heading, and the visit-page contact lead. Worshipful Master, Secretary, or an admin only, same as Website settings. It does not change colors, dues, identity, or module flags.
- The public header line and footer line (`publicCopy.headerLine` and `publicCopy.footerLine`), the same fields as Website settings → Appearance. SISec reads the line the public sees, including the automatic line when the stored value is blank. A copyright request keeps the rest of that line. Blank still means automatic. The stored value is never the placeholder “Automatic: …”. Propose and confirm both require the Worshipful Master, Secretary, or an admin. If another officer asks, SISec says who can confirm.
- Custom pages at `/p/<slug>`: propose a new page, an update, or retiring one. The page title is the menu label. A new page is not created until you confirm.
- Gallery titles, captions, and short attributions. Prefer a short credit with a markdown link, not a long raw URL. SISec cannot upload a photo.
- Public event titles and descriptions for events that already exist. It does not create events and does not label degree work “tyled”.

It cannot change dues, users, roles, passwords, other lodges, the filesystem, or module flags (including minutes-recording permission and `modules.ledger`). It can propose the header and footer lines. It does not invent officers, past masters, photos, or events.

The Worshipful Master, Secretary, or an admin can ask SISec to `propose_helpdesk_ticket` about this lodge’s public site, the officer portal, or LodgeWare hosting. The preview shows the title, the body, the lodge, and who the ticket is for. Other officers are told they cannot file one from SISec. See [Helpdesk tickets](#helpdesk-tickets).

Photos and files you attach in the chat are input to SISec only. They are not added to the gallery or any public page. If a file type cannot be sent to the configured AI (for example HEIC or PDF), the chat says so and does not pretend the model read it. JPEG, PNG, GIF, WebP, and text files (`.txt`, `.csv`, `.qif`, `.ofx`, `.qfx`) can be sent. Up to 5 attachments, 4 MB per image, 8 MB together.

## Preview and confirm (required)

No tool path publishes live content or posts a ledger import. `propose_*` tools insert a `SisecPendingChange` row and return a rendered preview plus a diff. The officer must call:

- `POST /api/portal/sisec/pending/:id/confirm` — same officer, same lodge, still pending and unexpired — then the editor’s sanitize/apply/log path runs
- `POST /api/portal/sisec/pending/:id/cancel` — discards the draft

There is no confirm tool in the model allowlist. SISec cannot confirm its own change. Both the proposal and the publish (or cancel) are written to `ContentChangeLog`. Unconfirmed and cancelled drafts never change the public pages and never create a helpdesk ticket. Previews expire after two hours.

## Helpdesk tickets

`propose_helpdesk_ticket` only inserts a `SisecPendingChange`. Confirm is what files it, and only for the Worshipful Master, Secretary, or an admin (`canManageSiteSettings`).

The server calls Zammad only when `ZAMMAD_URL` and `ZAMMAD_API_TOKEN` are set (aliases: `ZAMMAD_BASE_URL` or `ZAMMAD_ENDPOINT`, and `ZAMMAD_TOKEN` or `ZAMMAD_HTTP_TOKEN`). The token stays on the server. It is not sent to the browser and not written to the log. Tests use a fake helpdesk and a fake token. If those variables are unset, Confirm says the helpdesk is not connected and does not pretend a ticket was filed. Cancel discards the preview and does not call Zammad.

Calls used:

- `GET /api/v1/users/search` for the signed-in officer’s email only. One exact match becomes the ticket customer. Several matches are not picked.
- `GET /api/v1/users/me` only when that email matches nobody, so the ticket can be filed as the connection’s own user.
- Optional `ZAMMAD_ORIGIN_USER_ID` is an existing helpdesk user id to use instead of `users/me` in that case. LodgeWare does not create the user.
- `POST /api/v1/tickets` creates one ticket. The article is a plain-text internal note (`type: note`, `internal: true`, sender `Customer`). The request sends `X-Zammad-Suppress-Notifications: true`. LodgeWare does not set an email To, Cc, or From, and does not send mail itself.
- `GET /api/v1/tickets/:id` reads the status of that ticket. Other people’s tickets are not listed.

The group name defaults to `Users`. Set `ZAMMAD_GROUP` if this Zammad uses another group. LodgeWare does not create groups, users, or organizations, does not change Zammad settings, does not close the ticket, and does not turn on Zammad’s AI. A ticket is labeled LodgeWare/SISec when it is not the officer’s own helpdesk user. Email addresses are not invented.

## Chat

- `POST /api/portal/sisec/chat` — officer chat; rate limited (20 requests / 10 minutes / officer). Body is `{ messages, attachments? }`. Attachments are base64 `{ name, mime, data }` on the latest message. A message may be attachments only.
- `POST /api/portal/sisec/dictate` — audio from the message microphone. Returns text for the box. It does not create minutes. Same rate limit and the same AI key. If the provider cannot transcribe audio, the response says so.
- `GET /api/portal/sisec/pending` — that officer’s open previews

Dictation prefers the lodge’s configured OpenAI-compatible audio endpoint (`AI_BASE_URL` + `/audio/transcriptions`, model `AI_TRANSCRIBE_MODEL` or `whisper-1`). Optional on-device speech is offered only after that call fails, and the box says the text did not come from the lodge AI.

The default chat provider is xAI (`AI_PROVIDER=xai`) at `https://api.x.ai/v1`, default model `grok-4.7`. You may instead set `AI_PROVIDER=openai` (default model `gpt-4o-mini`) or `AI_PROVIDER=custom` with any OpenAI-compatible `AI_BASE_URL` and `AI_MODEL`. `XAI_MODEL` is still accepted as an alias for `AI_MODEL`. See [self-hosting.md](self-hosting.md).

## Meeting minutes by listening

Default off for every lodge. An officer who can already publish minutes (Secretary, Worshipful Master, or admin) can turn on “Our lodge rules permit recording the meeting to draft minutes.” That stores their email and the time. It is not legal advice. Turning it on does not start a microphone.

An officer then presses **Record the meeting to draft minutes**. The page shows who started it, how long it has been running, and Stop. Leaving the page stops the browser recording. If the browser refuses the microphone, the page says so.

Audio is sent only to this lodge’s configured AI for transcription. It is not written to disk. If transcription fails, the recording stays in that browser with Discard and Download. The model’s result is a **draft** (title, date, kind stated/special/emergent, summary). It is not published. The Secretary, Worshipful Master, or an admin reviews it and publishes into the existing minutes archive. SISec cannot publish it.

## Lemur Ledger

When `modules.ledger` is on, an officer may ask SISec to read this lodge’s accounts, register, and summary, and to `propose_ledger_import` a QIF, CSV, or OFX file. The preview lists dates, payees, amounts, suggested accounts, and duplicates. Nothing posts until Confirm. SISec cannot delete transactions or change settings. See [lemur-ledger.md](lemur-ledger.md).

To test the confirm gate without the model:

```bash
cd apps/web
# with the instance env loaded
npx tsx scripts/sisec-gate-test.ts
```
