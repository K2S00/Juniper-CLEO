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

## Run the checks

- `node --test tests/*.js` (Node 22): 33 tests
- `cd server && npm install && npm test`: 12 security tests

## Known limits

- The screens are not connected to the private server.
- The sign-in service is not chosen yet. `server/worker.js` is written for Cloudflare Access.
- AI suggestions have storage and approval rules, but no screen.
- Dialogs and the page background always use the Forest colors, in every theme. `main` does this too.
- Not tested on a real iPhone or with a screen reader.

## Working rules

One editor at a time: Claude edits, ChatGPT reviews, Becks decides. No real contact data, keys or tokens in this repository.
