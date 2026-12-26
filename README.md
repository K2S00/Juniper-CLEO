# Juniper / CLEO

**Career Linkage & Engagement Organizer:** a career workspace for keeping job applications, contacts, companies and conversations together in one place.

Created by Rebecca Dearry, RN, through independent, AI-assisted development.

[Open the live demo](https://juniper-cleo.pages.dev/)

## What it does

- **Applications:** track roles, status, dates, sources and notes
- **Today:** see who needs a reply, a follow-up or a decision, and why
- **Rolodex:** open a person to see what happens next, what to remember and the full history
- **Log it:** record an email, call, meeting, LinkedIn message or note, and see the result before saving
- **Backup:** download a private backup file and restore it from My profile
- **Companies:** keep research, contacts and applications connected
- **Outreach:** record conversations and follow-up dates
- **Quick Entry:** describe what happened in your own words, then review the details before anything is saved
- **Profile:** record skills, goals and work preferences through a form or 12 optional questions
- **Voice input:** dictate into text fields in browsers that support speech recognition
- **Appearance:** choose from four visual themes, on desktop or mobile

## Status and limitations

This is a working proof of concept, not a finished product.

- Records are stored only in your browser. There are no accounts or syncing between devices. Clearing browser data deletes your records, so keep a backup file.
- Do not enter highly sensitive personal information.
- Quick Entry uses text-matching rules, not an AI model, and can miss details such as company names.
- Job discovery, live research and resume parsing are not built yet.
- Voice input depends on your browser, which may process audio through its own online service.

## Run it locally

No installation or build step is needed. Open the folder in VS Code and start Live Server on `index.html`.

## Built with

HTML, CSS and JavaScript, with no frameworks. Data is saved with the browser's localStorage.

- `index.html`: page structure
- `css/style.css`: layout and themes
- `js/rules.js`: who needs attention, why, and how responsive someone is
- `js/store.js`: saving, backup, restore and separate data areas
- `js/quick-entry.js`: reads a plain sentence into a draft
- `js/rolodex.js`: Today, Person and Log it
- `js/sample.js`: made-up people. Add `?sample=nurse` or `?sample=teacher` to the address
- `js/app.js`: the rest of the application
- `tests/`: run with `node --test tests/*.js` (Node 22 or later)
- `assets/`: Cleo artwork and animations
