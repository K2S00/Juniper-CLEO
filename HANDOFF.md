# Handoff: rolodex-foundation

For review only. Not for merging to `main` or deploying yet. Everyone and every company in the tests and samples is made up.

## Try it

- Open the folder with any local web server and add `?sample=nurse` or `?sample=teacher` to the address.
- Path to check: Today, find a person, open the profile, Log it, see the next step change.

## Where to look

| File | What it decides |
| --- | --- |
| `js/rules.js` | Who needs attention, why, and how responsive someone is |
| `js/store.js` | Saving, backup, restore, five separate data areas, record owners |
| `js/rolodex.js` | Today, Person and Log it |
| `js/quick-entry.js` | Turns a sentence into a draft to review |
| `js/app.js` | Existing Juniper, with repairs |
| `server/worker.js` | Private server: sign-in check and per-person records. Not deployed |

## How data is protected

- A detail changed in two windows is never overwritten. The saved value stays, both answers are kept, and Juniper asks.
- A deletion does not beat an edit or a new conversation made somewhere else. Juniper keeps the record and asks.
- The copy from before the move is only read, never changed. Later changes to it are offered, not applied.
- When the browser is full, nothing saved is touched. Juniper offers smaller photo copies or a backup.
- A photo changes only when someone chooses or removes one.

## Run the checks

- `node --test tests/*.js` (Node 22): 46 tests, including the move from the live version
- `cd server && npm install && npm test`: 12 security tests

## Known limits

- The screens are not connected to the private server.
- `server/worker.js` still accepts only Cloudflare Access. Google sign-in is approved but not built.
- The server does not store unanswered questions about two different answers yet. That comes with the connection.
- AI suggestions have storage and approval rules, but no screen.
- Windows and the page background always use the Forest colors, in every theme. `main` does this too.
- Not tested on a real iPhone, with VoiceOver, or with a real microphone.

## Working rules

One editor at a time: Claude edits, ChatGPT reviews, Becks decides. No real contact data, keys or tokens in this repository.
