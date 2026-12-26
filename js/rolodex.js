"use strict";
/* TODAY, PERSON AND LOG IT
   Uses the helpers in app.js. Every decision about who needs attention comes from rules.js. */

let lastChange = null;
let logDraft = null;

const personActivities = id => data.outreach.filter(o => o.contactId === id);
/* The order entries were made, for days when a message has no time. */
const nextOrder = (id, date) => 1 + Math.max(0, ...personActivities(id).filter(o => o.date === date).map(o => Number(o.order) || 0));
const personFollowUps = id => data.followUps.filter(f => f.contactId === id);
const assessPerson = c => R.assess(c, personActivities(c.id), personFollowUps(c.id), today(), data.settings);

const DIRECTION_LABELS = { sent: "You wrote", reply: "They replied", received: "They wrote", automatic: "Automatic reply",
  bounced: "Did not arrive", other: "", draft: "Draft", note: "" };
function activityLabel(o) {
  if (o.status) return statusLabel(o.status);
  return DIRECTION_LABELS[o.direction] || o.type || "Recorded";
}
function activityTitle(o) {
  const who = DIRECTION_LABELS[o.direction];
  return [o.type || "Conversation", who].filter(Boolean).join(": ");
}
function shortDate(v) {
  if (!R.isDate(v)) return "No date";
  const n = R.daysBetween(v, today());
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n === -1) return "Tomorrow";
  return R.niceDate(v).replace(", " + today().slice(0, 4), "");
}
function shortTime(v) {
  if (!v) return "";
  const [h, m] = v.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
const newest = (a, b) => (b.date + (b.time || "")).localeCompare(a.date + (a.time || ""));
function companyLinks(c) {
  return contactCompanies(c).map(co =>
    `<button class="text-button inline-link" data-action="open-company" data-id="${esc(co.id)}">${esc(co.name)}</button>`).join(", ");
}
const button = (label, action, id, kind = "quiet") =>
  `<button class="button button-${kind}" data-action="${action}" data-id="${esc(id)}">${esc(label)}</button>`;

/* Buttons used by these screens. app.js adds them to its own list. */
function rolodexActions(id) {
  return {
    "log": () => openLog(id || (detailView?.type === "contact" ? detailView.id : "")),
    "log-reply": () => openLog(id, "email-out"),
    "person": () => { currentPage = "contacts"; markNav(); lastChange = null; viewContact(id); window.scrollTo(0, 0); },
    "open-company": () => { currentPage = "companies"; markNav(); viewCompany(id); window.scrollTo(0, 0); },
    "finish-follow": () => finishFollowUp(id),
    "set-follow": () => openFollowUp(id),
    "rest": () => openRest(id),
    "no-reply": () => markNoReply(id),
    "undo": () => undoChange(),
    "make-room": () => makeRoom(),
    "backup-now": () => downloadBackup(),
    "older-bring": () => bringOlder(),
    "older-skip": () => skipOlder(),
    "conflicts": () => openConflicts(),
    "more": () => openMore(),
    "sample-switch": () => switchSample(),
    "sample-reset": () => resetSample()
  };
}
function markNav() {
  $$("[data-page]").forEach(b => {
    const here = b.dataset.page === currentPage;
    b.classList.toggle("active", here);
    if (here && b.closest("nav, aside")) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $("#app").dataset.view = currentPage;
}

/* =========================================================
   CHANGES: what moved, and a way back
========================================================= */
function changePerson(contactId, message, change) {
  const c = getContact(contactId);
  if (!c) return false;
  const before = assessPerson(c);
  const kept = JSON.parse(JSON.stringify({ contact: c, outreach: personActivities(contactId), followUps: personFollowUps(contactId) }));
  change(c);
  if (!saveData()) return false;
  lastChange = { contactId, message, before, after: assessPerson(getContact(contactId)), kept };
  return true;
}
function undoChange() {
  if (!lastChange) return;
  const { contactId, kept } = lastChange;
  data.contacts = data.contacts.map(c => c.id === contactId ? kept.contact : c);
  data.outreach = [...data.outreach.filter(o => o.contactId !== contactId), ...kept.outreach];
  data.followUps = [...data.followUps.filter(f => f.contactId !== contactId), ...kept.followUps];
  lastChange = null;
  if (saveData()) notify("Undone.");
  refresh();
}
function refresh() {
  if (detailView?.type === "contact") viewContact(detailView.id); else render();
}
const place = a => a.group ? a.label : a.due ? "Follow-up scheduled" : "Nothing needed now";
function nextLine(a) {
  if (a.waitUntil) return "Wait for their answer until " + shortDate(a.waitUntil);
  if (a.next) return `${a.next.action || "Follow up"}${a.due ? ", " + shortDate(a.due) : ", no date yet"}`;
  return a.todo || "Nothing scheduled";
}
function changeStrip(onPerson) {
  if (!lastChange) return "";
  const { before, after, contactId, message } = lastChange, c = getContact(contactId);
  if (!c) return "";
  return `<div class="change-strip" role="status">
    <div><strong>${esc(message)}${onPerson ? "" : " " + esc(c.name)}</strong>
      <p>${place(before) === place(after) ? esc(place(after)) : `${esc(place(before))} <span aria-label="is now">→</span> <b>${esc(place(after))}</b>`}</p>
      <p>Next: ${esc(nextLine(after))}</p></div>
    <button class="text-button" data-action="undo">Undo</button>
  </div>`;
}

/* =========================================================
   TODAY
========================================================= */
function renderToday() {
  const people = data.contacts.map(c => ({ c, a: assessPerson(c) }));
  const inGroup = (...keys) => people.filter(p => keys.includes(p.a.group))
    .sort((x, y) => R.GROUPS[x.a.group].order - R.GROUPS[y.a.group].order || String(x.a.since).localeCompare(String(y.a.since)));
  const urgent = inGroup("overdue", "wrote"), due = inGroup("today"), undated = inGroup("undated"), decide = inGroup("decide");
  const total = urgent.length + due.length + undated.length + decide.length;
  const recent = data.outreach.filter(o => R.isDate(o.date) && o.date <= today()).sort(newest).slice(0, 5);
  const [y, m, d] = today().split("-").map(Number);
  const dateLine = new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  $("#mainContent").innerHTML = `
    <section class="page today">
      <div class="today-head">
        <span class="eyebrow">${esc(dateLine)}</span>
        <h1>${total ? `${total} ${total === 1 ? "person needs" : "people need"} you` : "You're caught up"}</h1>
      </div>
      ${changeStrip(false)}
      <div class="find-row">
        <input type="search" id="findAnything" class="form-control" placeholder="Find a person or company" aria-label="Find a person or company" autocomplete="off">
      </div>
      <p class="sr-only" role="status" id="findCount"></p>
      <div id="findResults" class="find-results"></div>
      <div id="todayLists">
        ${data.contacts.length ? "" : emptyState("Start with one person.", "Add someone you want to stay in touch with.") +
          `<button class="button button-primary" data-action="add-contact">+ Add a person</button>`}
        ${todaySection("Reply or catch up", urgent)}
        ${todaySection("Due today", due)}
        ${todaySection("Follow-up needed", undated, "You marked these without a date. Choose one, or mark it done.")}
        ${todaySection("Your call", decide, "No reply yet. Follow up, or let them rest.")}
        ${quietSection(inGroup("quiet", "waiting", "resting", "reconcile"))}
        ${recent.length ? `<div class="section-heading"><h3>Recent activity</h3>
          <button class="text-button" data-page="outreach">See all</button></div>
          <div class="recent-list">${recent.map(recentRow).join("")}</div>` : ""}
      </div>
    </section>`;

  $("#findAnything").oninput = e => showFound(e.target.value);
}
function todaySection(title, list, help = "") {
  if (!list.length) return "";
  return `<div class="section-heading"><h3>${esc(title)}</h3><span class="count">${list.length}</span></div>
    ${help ? `<p class="section-help">${esc(help)}</p>` : ""}
    <div class="today-list">${list.map(todayCard).join("")}</div>`;
}
function todayCard({ c, a }) {
  const actions = {
    overdue: [button("Log it", "log", c.id, "primary"), button("Done", "finish-follow", c.id), button("Move", "set-follow", c.id)],
    today: [button("Log it", "log", c.id, "primary"), button("Done", "finish-follow", c.id), button("Move", "set-follow", c.id)],
    wrote: [button("Log my reply", "log-reply", c.id, "primary"), button("No reply needed", "no-reply", c.id)],
    undated: [button("Log it", "log", c.id, "primary"), button("Set a date", "set-follow", c.id), button("Done", "finish-follow", c.id)],
    decide: [button("Follow up", "set-follow", c.id, "primary"), button("Let it rest", "rest", c.id), button("Log it", "log", c.id)]
  }[a.group] || [];
  const said = a.group === "wrote" && a.theirs?.notes ? `<p class="quote">${esc(a.theirs.notes)}</p>` : "";
  return `<article class="today-card tone-${a.group}">
    <button class="today-main" data-action="person" data-id="${esc(c.id)}">
      <span class="tag">${esc(a.label)}</span>
      <strong>${esc(c.name)}</strong>
      <small>${esc([c.title, contactCompanies(c)[0]?.name].filter(Boolean).join(", "))}</small>
      <p class="todo">${esc(a.group === "wrote" ? "Reply to " + String(c.name).split(" ")[0] : a.todo)}</p>${said}
      <p class="why">${esc(a.why)}</p>
    </button>
    <div class="card-actions">${actions.join("")}</div>
  </article>`;
}
function quietSection(list) {
  if (!list.length) return "";
  const keys = ["waiting", "quiet", "resting", "reconcile"];
  const help = { waiting: "Too soon, or already scheduled.", quiet: "Optional. Say hello if you want to.",
    resting: "You chose to look again later.", reconcile: "Something in the record needs correcting." };
  return `<div class="section-heading"><h3>Nothing to do here</h3></div>
    <div class="quiet-groups">${keys.map(k => {
      const mine = list.filter(p => p.a.group === k);
      return mine.length ? `<details><summary><span>${esc(R.GROUPS[k].label)}</span><b>${mine.length}</b></summary>
        <p class="section-help">${esc(help[k])}</p>
        ${mine.map(({ c, a }) => `<button class="quiet-row" data-action="person" data-id="${esc(c.id)}">
          <strong>${esc(c.name)}</strong><small>${esc(a.why)}</small></button>`).join("")}</details>` : "";
    }).join("")}</div>`;
}
function recentRow(o) {
  const known = getContact(o.contactId);
  return `<button class="recent-row" data-action="${known ? "person" : "view-outreach-page"}" data-id="${esc(known ? known.id : o.id)}" ${known ? "" : "disabled"}>
    <span><strong>${esc(outreachContactName(o))}</strong><small>${esc(activityTitle(o))}</small></span>
    <small>${esc(shortDate(o.date))}</small></button>`;
}
const matches = (text, q) => q.toLowerCase().split(/\s+/).filter(Boolean).every(w => text.toLowerCase().includes(w));
const personText = c => [c.name, c.title, c.email, c.category, c.notes, c.personalNotes, ...contactCompanies(c).map(x => x.name)].filter(Boolean).join(" ");
function showFound(q) {
  const box = $("#findResults");
  $("#todayLists").hidden = !!q.trim();
  if (!q.trim()) { box.innerHTML = ""; $("#findCount").textContent = ""; return; }
  const people = data.contacts.filter(c => matches(personText(c), q)).slice(0, 12);
  const companies = data.companies.filter(c => matches([c.name, c.industry, c.notes].join(" "), q)).slice(0, 6);
  $("#findCount").textContent = `${people.length + companies.length} found`;
  box.innerHTML = people.map(c => `<button class="quiet-row" data-action="person" data-id="${esc(c.id)}">
      <strong>${esc(c.name)}</strong><small>${esc([c.title, contactCompanies(c).map(x => x.name).join(", ")].filter(Boolean).join(", "))}</small></button>`).join("") +
    companies.map(c => `<button class="quiet-row" data-action="open-company" data-id="${esc(c.id)}">
      <strong>${esc(c.name)}</strong><small>Company, ${companyContacts(c.id).length} ${companyContacts(c.id).length === 1 ? "person" : "people"}</small></button>`).join("") ||
    `<p class="section-help">No one matches that yet.</p>`;
}

/* =========================================================
   PERSON
========================================================= */
function viewContact(id) {
  const c = getContact(id);
  if (!c) { detailView = null; render(); return; }
  detailView = { type: "contact", id };
  const a = assessPerson(c), r = R.responsiveness(personActivities(id), today(), data.settings);
  const companies = companyLinks(c);
  const photo = photoSrc(c.photo);
  const initials = String(c.name || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("");
  const actions = {
    overdue: button("Done", "finish-follow", id) + button("Move follow-up", "set-follow", id),
    today: button("Done", "finish-follow", id) + button("Move follow-up", "set-follow", id),
    wrote: button("No reply needed", "no-reply", id) + button("Set follow-up", "set-follow", id),
    undated: button("Set a date", "set-follow", id) + button("Done", "finish-follow", id),
    decide: button("Set follow-up", "set-follow", id) + button("Let it rest", "rest", id),
    quiet: button("Set follow-up", "set-follow", id) + button("Let it rest", "rest", id)
  }[a.group] || button(a.due ? "Move follow-up" : "Set follow-up", "set-follow", id);
  const reply = r.usual ? `Usually replies: ${r.usual.toLowerCase()}` : "";
  const reach = [["Email", c.email], ["Phone", c.phone], ["LinkedIn", c.linkedin], ["Website", c.website], ["Location", c.location]].filter(x => x[1]);

  $("#mainContent").innerHTML = `
    <section class="page person">
      <button class="text-button" data-action="back-list">← People</button>
      <div class="person-head">
        <div class="person-photo">${photo ? `<img src="${photo}" alt="">` : esc(initials)}</div>
        <div><h1>${esc(c.name)}</h1>
          <p>${esc(c.title || "")}${c.title && companies ? ", " : ""}${companies}</p>
          <span class="status-pill tone-${a.color || "none"}">${esc(a.status)}</span></div>
      </div>
      ${changeStrip(true)}
      <div class="stand tone-${a.group || "none"}">
        <small>Next</small>
        <h2>${esc(a.group === "wrote" ? "Reply to " + String(c.name).split(" ")[0] : nextLine(a))}</h2>
        <p>${esc(a.waitUntil ? "Nothing to do before then. Juniper will ask you what to do if it stays quiet." : a.why)}</p>
        <div class="card-actions"><button class="button button-primary" data-action="log" data-id="${esc(id)}">+ Log it</button>${actions}</div>
      </div>
      <dl class="facts">
        <div><dt>Last contact</dt><dd>${esc(a.lastContact ? shortDate(a.lastContact) : "Not yet")}</dd></div>
        <div><dt>Responsiveness</dt><dd>${esc(r.engaged ? "Actively engaged" : r.label)}<small>${esc(r.engaged && r.label !== "Not enough history yet" ? r.label : reply)}</small></dd></div>
        <div><dt>Priority</dt><dd>${esc(a.priority)}</dd></div>
      </dl>
      ${c.personalNotes ? `<div class="note-box personal"><small>Remember about ${esc(String(c.name).split(" ")[0])}</small><p>${esc(c.personalNotes)}</p></div>` : ""}
      ${c.notes ? `<div class="note-box"><small>Professional notes</small><p>${esc(c.notes)}</p></div>` : ""}
      ${c.whyThisPerson ? `<div class="note-box"><small>Why this person</small><p>${esc(c.whyThisPerson)}</p></div>` : ""}
      ${reach.length || c.relationship || c.source ? `<details class="note-box"><summary>Contact details</summary><dl class="reach">
        ${[...reach, ["Relationship", c.relationship], ["Source", c.source]].filter(x => x[1]).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></details>` : ""}
      <div class="section-heading"><h3>History</h3></div>
      <ol class="timeline">${timeline(id)}</ol>
      <div class="detail-actions">
        <button class="button button-secondary" data-action="edit-contact" data-id="${esc(id)}">Edit person</button>
        <button class="button button-quiet" data-action="delete-contact" data-id="${esc(id)}">Delete</button>
      </div>
    </section>`;
}
function timeline(id) {
  const c = getContact(id), waiting = R.unanswered(personActivities(id)), answers = R.matchReplies(personActivities(id));
  const items = [
    ...personActivities(id).map(o => ({ date: o.date || "", time: o.time || "", html: `
      <strong>${esc(activityTitle(o))}</strong>${answers.get(o)?.days != null ? `<span class="topic">${esc(R.replyTimeText(answers.get(o).calendarDays))}</span>` : ""}${o.topic ? `<span class="topic">${esc(o.topic)}</span>` : ""}
      ${o.subject && o.subject !== o.type ? `<p class="subject">${esc(o.subject)}</p>` : ""}
      ${o.notes ? `<p>${esc(o.notes)}</p>` : ""}
      ${waiting && waiting.id === o.id ? `<span class="tag">Waiting for your answer</span>` : ""}
      <button class="text-button" data-action="edit-outreach" data-id="${esc(o.id)}" aria-label="Edit this entry">Edit</button>` })),
    ...personFollowUps(id).filter(f => f.status !== "Open" && f.closedOn).map(f => ({ date: f.closedOn, time: "", html: `
      <strong>Follow-up ${f.status === "Done" ? "done" : "skipped"}</strong><p>${esc(f.action || "")}</p>` })),
    ...personFollowUps(id).filter(f => f.status === "Open").map(f => ({ date: f.due, time: "", planned: true, html: `
      <strong>Planned: ${esc(f.action || "Follow up")}</strong>${f.why ? `<p>${esc(f.why)}</p>` : ""}` }))
  ].sort((a, b) => (b.planned ? 1 : 0) - (a.planned ? 1 : 0) || newest(a, b));
  return items.map(i => `<li class="${i.planned ? "planned" : ""}"><time>${esc(shortDate(i.date))}${i.time ? `<br>${esc(shortTime(i.time))}` : ""}</time><div>${i.html}</div></li>`).join("") ||
    `<li><time></time><div><p>Nothing logged with ${esc(c.name)} yet.</p></div></li>`;
}

function openContactForm(id = null) {
  const c = id ? getContact(id) : {};
  selectedPhoto = c.photo || "";
  photoTouched = false;
  const linked = id ? normalizeCompanyIds(c) : [];
  openModal("contact", id ? "Edit person" : "Add a person", `
    <div class="form-grid">
      ${field("Full name *", "name", c.name)}
      ${field("Job title", "title", c.title)}
      ${select(id && linked.length ? "Add another company" : "Company", "companyPick",
        [{ value: "", label: "None" }, ...data.companies.filter(x => !linked.includes(x.id)).map(x => ({ value: x.id, label: x.name }))],
        !id && detailView?.type === "company" ? detailView.id : "")}
      ${field("Or a new company", "companyNew", "")}
      ${choice("Status", "status", R.STATUSES, c.status || "Identified")}
      ${choice("Priority when nothing is due", "priority", ["Low", "Medium"], c.priority || data.settings.newContactPriority || "Low")}
      ${area("Remember about them", "personalNotes", c.personalNotes, "Pets, family, hobbies, anything they shared")}
      ${area("Professional notes", "notes", c.notes)}
    </div>
    <details class="more-fields"><summary>More details</summary>
      <div class="profile-photo-control">
        <div class="profile-photo-preview" id="contactPhotoPreview">${photoSrc(selectedPhoto) ? `<img src="${photoSrc(selectedPhoto)}" alt="">` : "<span>♙</span>"}</div>
        <div class="profile-photo-actions"><strong>Contact photograph</strong>
          <button type="button" class="button button-secondary" id="chooseContactPhoto">Choose photo</button>
          <button type="button" class="button button-secondary" id="useContactCamera">Use camera</button>
          <button type="button" class="button button-quiet" id="removeContactPhoto">Remove photo</button>
          <input type="file" id="contactPhotoInput" accept="image/*" hidden>
          <input type="file" id="contactCameraInput" accept="image/*" capture="user" hidden></div>
      </div>
      <div class="form-grid">
        ${field("Email", "email", c.email)}
        ${field("Phone", "phone", c.phone)}
        ${field("LinkedIn", "linkedin", c.linkedin)}
        ${field("Website", "website", c.website)}
        ${field("Location", "location", c.location)}
        ${field("Relationship", "relationship", c.relationship)}
        ${field("Category", "category", c.category)}
        ${field("Where you found them", "source", c.source)}
        ${field("Look again on", "nextReviewDate", c.nextReviewDate, "date")}
        ${area("Why this person", "whyThisPerson", c.whyThisPerson)}
        ${area("What needs correcting", "whatToCheck", c.whatToCheck, "Only for Needs reconciliation")}
      </div>
    </details>`, id);
  $("#chooseContactPhoto").onclick = () => $("#contactPhotoInput").click();
  $("#useContactCamera").onclick = () => $("#contactCameraInput").click();
  $("#contactPhotoInput").onchange = e => handleContactPhoto(e.target.files[0]);
  $("#contactCameraInput").onchange = e => handleContactPhoto(e.target.files[0]);
  $("#removeContactPhoto").onclick = () => { selectedPhoto = ""; photoTouched = true; updateContactPhotoPreview(""); };
}
function contactCompanyIds(existing, values) {
  const ids = existing ? normalizeCompanyIds(existing) : [];
  if (values.companyPick) ids.push(values.companyPick);
  const name = String(values.companyNew || "").trim();
  if (name) {
    let company = data.companies.find(x => String(x.name).toLowerCase() === name.toLowerCase());
    if (!company) {
      company = { id: uid(), name, industry: "", location: "", website: "", verification: "unverified", notes: "" };
      data.companies.push(company);
    }
    ids.push(company.id);
  }
  return [...new Set(ids)];
}

/* =========================================================
   LOG IT
========================================================= */
const LOG_TYPES = {
  "email-out": { label: "Email sent", type: "Email", options: [["sent", "Sent"]] },
  "email-in": { label: "Email received", type: "Email", options: [["reply", "Answers me"], ["received", "New message"], ["automatic", "Automatic"]] },
  "linkedin": { label: "LinkedIn", type: "LinkedIn", options: [["sent", "I wrote"], ["reply", "They answered"], ["received", "They wrote"], ["other", "Comment or reaction"]] },
  "call": { label: "Call", type: "Call", options: [["other", "We talked"], ["sent", "I left a message"], ["received", "They left a message"]] },
  "meeting": { label: "Meeting", type: "Meeting", options: [["other", "We met"]] },
  "note": { label: "Note", type: "Note", options: [["personal", "About them"], ["professional", "About work"]] }
};
const FOLLOW_CHOICES = [["", "None"], ["1", "Tomorrow"], ["3", "3 days"], ["7", "1 week"], ["14", "2 weeks"], ["pick", "Pick a date"]];
const pills = (name, label, options, selected) => `<div class="pills" role="radiogroup" aria-label="${esc(label)}">${options.map(([v, text]) =>
  `<label class="pill"><input type="radio" name="${name}" value="${esc(v)}" ${v === selected ? "checked" : ""}><span>${esc(text)}</span></label>`).join("")}</div>`;

function openLog(contactId = "", kind = "") {
  logDraft = { contactId, kind, direction: "", statusTouched: false };
  openModal("log", "Log it", `<div id="logBody" class="log"></div>`, null, { save: "Save" });
  $("#recordForm").onsubmit = saveLog;
  drawLog();
}
function drawLog() {
  const body = $("#logBody"), c = getContact(logDraft.contactId);
  if (!c) {
    $("#modalSave").hidden = true;
    body.innerHTML = `<label class="form-field">Who?<input type="search" id="logFind" class="form-control" placeholder="Type a name" autocomplete="off"></label><div id="logPeople"></div>`;
    const show = q => {
      const found = data.contacts.filter(x => matches(personText(x), q))
        .map(x => ({ x, a: assessPerson(x) })).sort((p, n) => (n.a.action - p.a.action) || p.x.name.localeCompare(n.x.name)).slice(0, 8);
      $("#logPeople").innerHTML = found.map(({ x }) => `<button type="button" class="quiet-row" data-pick="${esc(x.id)}"><strong>${esc(x.name)}</strong><small>${esc([x.title, contactCompanies(x)[0]?.name].filter(Boolean).join(", "))}</small></button>`).join("") +
        (q.trim().length > 1 ? `<button type="button" class="quiet-row" data-new="1"><strong>+ Add ${esc(q.trim())}</strong><small>Create this person now, fill in the rest later</small></button>` : "");
      $$("[data-pick]", body).forEach(b => { b.onclick = () => { logDraft.contactId = b.dataset.pick; drawLog(); }; });
      const add = $("[data-new]", body);
      if (add) add.onclick = () => {
        const person = { id: uid(), name: q.trim(), title: "", status: "Identified", priority: data.settings.newContactPriority || "Low", companyIds: [] };
        data.contacts.push(person);
        if (!saveData()) return;
        logDraft.contactId = person.id;
        drawLog();
      };
    };
    $("#logFind").oninput = e => show(e.target.value);
    show("");
    return;
  }
  $("#modalSave").hidden = false;
  $("#modalTitle").textContent = "Log it: " + c.name;
  const list = personActivities(c.id), a = assessPerson(c);
  const topics = [...new Set(list.map(o => o.topic).filter(Boolean))];
  const now = new Date();
  body.innerHTML = `
    ${pills("kind", "What kind of contact?", Object.entries(LOG_TYPES).map(([k, t]) => [k, t.label]), logDraft.kind)}
    <div id="logRest" ${logDraft.kind ? "" : "hidden"}>
      <div id="logDirection"></div>
      <label class="form-field">What happened?<textarea class="form-control" name="notes" rows="3" placeholder="A line is enough"></textarea></label>
      <label class="check" id="logWaitRow"><input type="checkbox" name="wait" checked><span></span></label>
      ${a.next ? `<label class="check" id="logFinishRow"><input type="checkbox" name="finish" ${a.due <= today() ? "checked" : ""}><span>This finishes: ${esc(a.next.action || "Follow up")} (${esc(a.due ? shortDate(a.due) : "no date")})</span></label>` : ""}
      <div id="logActivityOnly">
        ${topics.length ? `<div class="form-field">Which conversation?</div>${pills("topicPick", "Which conversation?", [["", "Main"], ...topics.map(t => [t, t])], a.theirs?.topic || "")}` : ""}
        <div class="form-field">Follow up?</div>${pills("follow", "Follow up?", FOLLOW_CHOICES, "")}
        <div id="logFollowMore" hidden><div class="form-grid">
          ${field("Date", "followDate", R.addDays(today(), 7), "date")}${field("What to do", "followAction", "Follow up with " + String(c.name).split(" ")[0])}</div></div>
        <details class="more-fields"><summary>Date, topic and status</summary><div class="form-grid">
          ${field("Date", "date", today(), "date")}${field("Time", "time", String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0"), "time")}
          ${choice("Status after this", "status", R.STATUSES, a.status)}
          <label class="form-field">Separate topic, only if two are open<input class="form-control" name="topic" list="topicList" value="" placeholder="Usually left blank"><datalist id="topicList">${topics.map(t => `<option value="${esc(t)}">`).join("")}</datalist></label></div></details>
      </div>
    </div>
    <p class="after" id="logAfter" aria-live="polite" hidden></p>`;
  enhanceVoiceFields(body);
  if (topics.length) $("[name=topic]", body).value = a.theirs?.topic || "";
  $$("[name=topicPick]", body).forEach(i => { i.onchange = () => { $("[name=topic]", body).value = i.value; updateLog(); }; });
  $$("[name=kind]", body).forEach(i => { i.onchange = () => { logDraft.kind = i.value; logDraft.direction = ""; $("#logRest").hidden = false; drawDirection(); updateLog(); }; });
  $("[name=status]", body).onchange = () => { logDraft.statusTouched = true; };
  body.oninput = body.onchange = () => updateLog();
  if (logDraft.kind) { drawDirection(); updateLog(); }
}
function drawDirection() {
  const kind = LOG_TYPES[logDraft.kind], c = getContact(logDraft.contactId);
  const last = personActivities(c.id).filter(o => ["sent", "reply"].includes(o.direction)).sort(newest)[0];
  const first = logDraft.kind === "email-in" && last?.direction !== "sent" ? "received" : kind.options[0][0];
  $("#logDirection").innerHTML = kind.options.length > 1 ? pills("direction", "Who and how", kind.options, first) : `<input type="hidden" name="direction" value="${first}">`;
}
/* Reads the form, and works out the result with the real rules before anything is saved. */
function readLog() {
  const f = new FormData($("#recordForm")), kind = LOG_TYPES[f.get("kind")];
  if (!kind) return null;
  const c = getContact(logDraft.contactId), direction = f.get("direction");
  const isNote = kind.type === "Note";
  const asks = ["sent", "reply", "received"].includes(direction);
  const activity = { id: uid(), contactId: c.id, companyId: contactCompanies(c)[0]?.id || "", type: kind.type,
    direction: isNote ? "note" : direction, date: isNote ? today() : f.get("date") || today(), time: isNote ? "" : f.get("time") || "",
    notes: String(f.get("notes") || "").trim(), topic: isNote ? "" : String(f.get("topic") || "").trim(), enteredBy: "Typed" };
  activity.order = nextOrder(c.id, activity.date);
  if (asks) activity.replyNeeded = f.get("wait") === "on";
  const suggested = isNote ? c.status || "Identified" : R.suggestStatus(c.status || "Identified", { ...activity, twoWay: ["Call", "Meeting"].includes(kind.type) });
  const status = logDraft.statusTouched ? f.get("status") : suggested;
  const choiceMade = isNote ? "" : f.get("follow");
  const due = !choiceMade ? "" : choiceMade === "pick" ? f.get("followDate") : R.addDays(today(), Number(choiceMade));
  const follow = due ? { id: uid(), contactId: c.id, due, action: String(f.get("followAction") || "").trim() || "Follow up", why: "", status: "Open", createdOn: today() } : null;
  return { c, activity, isNote, noteKind: direction, status, follow, finish: !isNote && f.get("finish") === "on" };
}
function updateLog() {
  const draft = readLog();
  if (!draft) return;
  const { c, activity, isNote, status, follow, finish } = draft, d = activity.direction;
  $("#logActivityOnly").hidden = isNote;
  $("#logAfter").hidden = isNote;
  if ($("#logFinishRow")) $("#logFinishRow").hidden = isNote;
  $("#logWaitRow").hidden = isNote || !["sent", "reply", "received"].includes(d);
  $("#logWaitRow span").textContent = d === "sent" ? "I'm waiting for an answer" : "This needs an answer from me";
  const followChoice = $("[name=follow]:checked", $("#logBody"))?.value;
  $("#logFollowMore").hidden = !followChoice;
  const dateInput = $("[name=followDate]", $("#logBody"));
  if (followChoice && followChoice !== "pick") dateInput.value = R.addDays(today(), Number(followChoice));
  if (!logDraft.statusTouched) $("[name=status]", $("#logBody")).value = status;
  if (isNote) return;
  const open = R.nextFollowUp(personFollowUps(c.id));
  const follows = personFollowUps(c.id).map(f => finish && open && f.id === open.id ? { ...f, status: "Done" } : f);
  if (follow) follows.push(follow);
  const after = R.assess({ ...c, status }, [...personActivities(c.id), activity], follows, today(), data.settings);
  $("#logAfter").innerHTML = `<b>After saving:</b> ${esc(place(after))}. ${esc(nextLine(after))}${status !== (c.status || "Identified") ? `<br>Status becomes ${esc(status)}.` : ""}`;
  /* It stays in view while there is room. With large text it moves below the form instead of covering it. */
  const line = $("#logAfter");
  line.classList.remove("in-flow");
  line.classList.toggle("in-flow", line.offsetHeight > $("#modalBody").clientHeight * .25);
}
function saveLog(event) {
  event.preventDefault();
  const draft = readLog();
  if (!draft) { notify("Choose what happened."); return; }
  if (draft.isNote && !draft.activity.notes) { notify("Write the note first."); return; }
  if (!draft.isNote && draft.activity.date > today()) { notify("That date is in the future. Use a follow-up for plans."); return; }
  const ok = changePerson(draft.c.id, "Logged.", c => {
    if (draft.isNote) {
      const key = draft.noteKind === "personal" ? "personalNotes" : "notes";
      c[key] = [c[key], draft.activity.notes].filter(Boolean).join("\n\n");
      draft.activity.subject = draft.noteKind === "personal" ? "About them" : "About work";
    } else {
      c.status = draft.status;
      if (draft.finish) closeFollowUp(c.id, "Done");
      if (draft.follow) data.followUps.push(draft.follow);
      if (c.nextReviewDate) delete c.nextReviewDate;
    }
    data.outreach.push(draft.activity);
  });
  if (!ok) return;
  closeModal();
  refresh();
  window.scrollTo(0, 0);
}

/* =========================================================
   QUICK CHOICES
========================================================= */
function closeFollowUp(contactId, status) {
  const open = R.nextFollowUp(personFollowUps(contactId));
  if (!open) return;
  open.status = status;
  open.closedOn = today();
  const source = data.outreach.find(o => o.id === open.outreachId);
  if (!source) return;
  source.followUpDate = "";
  if (source.status === "Follow-up needed") source.status = "completed";
}
function finishFollowUp(id) {
  if (changePerson(id, "Marked done.", () => closeFollowUp(id, "Done"))) refresh();
}
function markNoReply(id) {
  if (changePerson(id, "No reply needed.", () => {
    let waiting;
    while ((waiting = R.unanswered(personActivities(id)))) waiting.replyNeeded = false;
  })) refresh();
}
function openFollowUp(id) {
  const c = getContact(id), open = R.nextFollowUp(personFollowUps(id));
  openModal("follow", (open ? "Move follow-up: " : "Follow up: ") + c.name, `
    <div class="form-grid">${field("What to do", "action", open?.action || "Follow up with " + String(c.name).split(" ")[0])}
      ${field("When", "due", open && open.due > today() ? open.due : R.addDays(today(), 3), "date")}</div>
    <div class="pills quick-dates">${[["1", "Tomorrow"], ["3", "3 days"], ["7", "1 week"], ["14", "2 weeks"]].map(([n, l]) => `<button type="button" class="pill-button" data-days="${n}">${l}</button>`).join("")}</div>`, null, { save: "Save" });
  bindDays("due");
  $("#recordForm").onsubmit = e => {
    e.preventDefault();
    const f = new FormData(e.target), due = f.get("due"), action = String(f.get("action")).trim() || "Follow up";
    if (!R.isDate(due) || due < today()) { notify("Choose today or a later date."); return; }
    if (changePerson(id, open ? "Follow-up moved." : "Follow-up set.", () => {
      const current = R.nextFollowUp(personFollowUps(id));
      if (current) {
        Object.assign(current, { due, action });
        const source = data.outreach.find(o => o.id === current.outreachId);
        if (source) source.followUpDate = due;
      } else data.followUps.push({ id: uid(), contactId: id, due, action, why: "", status: "Open", createdOn: today() });
    })) { closeModal(); refresh(); }
  };
}
function openRest(id) {
  const c = getContact(id);
  openModal("rest", "Let it rest: " + c.name, `<p class="form-help">They stay off Today until this date. Nothing is sent, and their status does not change. If they write, they come back sooner.</p>
    <div class="form-grid">${field("Look again on", "until", R.addDays(today(), 30), "date")}</div>
    <div class="pills quick-dates">${[["14", "2 weeks"], ["30", "1 month"], ["90", "3 months"]].map(([n, l]) => `<button type="button" class="pill-button" data-days="${n}">${l}</button>`).join("")}</div>`, null, { save: "Let it rest" });
  bindDays("until");
  $("#recordForm").onsubmit = e => {
    e.preventDefault();
    const until = new FormData(e.target).get("until");
    if (!R.isDate(until) || until <= today()) { notify("Choose a later date."); return; }
    if (changePerson(id, "Resting.", x => { x.nextReviewDate = until; })) { closeModal(); refresh(); }
  };
}
function bindDays(name) {
  $$("[data-days]", $("#modalBody")).forEach(b => { b.onclick = () => { $(`[name=${name}]`, $("#modalBody")).value = R.addDays(today(), Number(b.dataset.days)); }; });
}
function openMore() {
  openModal("more", "More", `<div class="more-list">
    ${[["home", "Overview and Quick Entry"], ["companies", "Companies"], ["outreach", "Outreach"], ["profile", "My profile, settings and backup"]]
      .map(([p, l]) => `<button type="button" class="quiet-row" data-page="${p}"><strong>${l}</strong></button>`).join("")}</div>`, null, { save: false });
}

/* A question inside the page. Browser pop-ups are blocked in some places. */
function askFirst(message, yes, no = "Keep it") {
  return new Promise(resolve => {
    const box = document.createElement("dialog");
    box.className = "modal ask";
    box.setAttribute("aria-labelledby", "askText");
    box.innerHTML = `<p id="askText">${esc(message)}</p><div class="modal-footer"><button class="button button-quiet" value="">${esc(no)}</button><button class="button button-primary" value="yes">${esc(yes)}</button></div>`;
    document.body.appendChild(box);
    $$("button", box).forEach(b => { b.onclick = () => box.close(b.value); });
    box.onclose = () => { box.remove(); resolve(box.returnValue === "yes"); };
    box.showModal();
  });
}

/* =========================================================
   YOUR DATA: settings, backup, restore, recovery
========================================================= */
function dataSection() {
  const s = { ...R.DEFAULT_SETTINGS, ...data.settings };
  return `<div class="section-heading"><h3>Reminder timing</h3></div>
    <div class="detail-box"><div class="form-grid">
      ${field("Days before No reply, decide", "noReplyDays", s.noReplyDays, "number")}
      ${field("Days before Gone quiet", "goneQuietDays", s.goneQuietDays, "number")}
      ${field("Days ahead that count as coming soon", "soonDays", s.soonDays, "number")}
      ${choice("Priority for new people", "newContactPriority", ["Low", "Medium"], s.newContactPriority)}</div>
      <button class="button button-secondary" id="saveTiming">Save timing</button></div>
    <div class="section-heading"><h3>Your data</h3></div>
    <div class="detail-box"><p>${data.contacts.length} people, ${data.companies.length} companies, ${data.applications.length} applications and ${data.outreach.length} conversations. A backup holds all of it, so keep the file somewhere private.</p>
      <div class="card-actions"><button class="button button-primary" id="backupSave">Download backup</button>
      <button class="button button-quiet" id="backupCopy">Copy backup</button>
      <button class="button button-secondary" id="backupPick">Restore from a file</button></div>
      <input type="file" id="backupFile" accept="application/json,.json" hidden><div id="restorePreview"></div></div>`;
}
function downloadText(text, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function downloadBackup() {
  downloadText(store.backup(data), `Juniper backup ${today()}.json`);
  notify("Backup sent to your downloads.");
}
function bindDataSection() {
  $("#saveTiming").onclick = () => {
    const next = {};
    for (const k of ["noReplyDays", "goneQuietDays", "soonDays"]) {
      const n = Number($(`[name=${k}]`).value);
      if (!Number.isInteger(n) || n < 1 || n > 365) { notify("Use whole numbers from 1 to 365."); return; }
      next[k] = n;
    }
    data.settings = { ...data.settings, ...next, newContactPriority: $("[name=newContactPriority]").value };
    if (saveData()) notify("Timing saved.");
  };
  $("#backupSave").onclick = downloadBackup;
  $("#backupCopy").onclick = () => navigator.clipboard.writeText(store.backup(data)).then(() => notify("Backup copied."), () => notify("Copying was not allowed here."));
  bindRestore();
}
function bindRestore() {
  $("#backupPick").onclick = () => $("#backupFile").click();
  $("#backupFile").onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const found = store.inspectBackup(await file.text()), box = $("#restorePreview");
    if (!found.ok) { box.innerHTML = `<p>${esc(found.error)} Nothing was changed.</p>`; return; }
    const n = found.counts;
    box.innerHTML = `<p><strong>This backup has</strong> ${n.contacts} people, ${n.companies} companies, ${n.applications} applications and ${n.outreach} conversations${found.savedAt ? `, saved ${esc(R.niceDate(R.localDate(new Date(found.savedAt))))}` : ""}. Restoring replaces what is here now. A copy of what is here now is kept in this browser.</p>
      <button class="button button-primary" id="restoreGo">Replace with this backup</button>`;
    $("#restoreGo").onclick = () => {
      const done = store.restore(found.data);
      if (!done.ok) { notify("Not restored. This browser's storage may be full."); return; }
      data = done.data; storageProblem = null; detailView = null;
      navigate("today");
      notify("Backup restored.");
    };
  };
}
function renderRecovery() {
  $("#mainContent").innerHTML = `<section class="page">
    ${pageHeader("NOTHING HAS BEEN ERASED", "Your saved data can't be read.", "Juniper has stopped saving so it can't make this worse.")}
    <div class="detail-box"><p>First save a copy of the damaged data. Then restore a backup, or start with an empty workspace. The damaged copy stays in this browser either way.</p>
      <div class="card-actions"><button class="button button-secondary" id="damagedSave">Save damaged copy</button>
      <button class="button button-primary" id="backupPick">Restore from a file</button>
      <button class="button button-quiet" id="startEmpty">Start empty</button></div>
      <input type="file" id="backupFile" accept="application/json,.json" hidden><div id="restorePreview"></div></div></section>`;
  $("#damagedSave").onclick = () => downloadText(storageProblem.text || "", `Juniper damaged data ${today()}.txt`);
  $("#startEmpty").onclick = async () => {
    if (!await askFirst("Start with an empty workspace? The damaged copy stays in this browser.", "Start empty")) return;
    const done = store.restore(JuniperStore.empty());
    if (!done.ok) { notify("This browser's storage may be full."); return; }
    data = done.data; storageProblem = null; navigate("today");
  };
  bindRestore();
}

/* =========================================================
   QUESTIONS ABOUT YOUR DATA: no room, an older window, or two different answers
========================================================= */
const BIG_PHOTO = 60000;
const bigPhotos = () => [...data.contacts, data.profile].filter(x => JuniperStore.isPhoto(x.photo) && x.photo.length > BIG_PHOTO);
const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
function showNotice() {
  const box = $("#notice");
  if (!box) return;
  const older = !sampleUser && !storageProblem && store.olderChanges(data);
  const waiting = data.conflicts?.length || 0;
  let html = "";
  if (storageProblem) html = "";
  else if (storageFull) {
    const n = bigPhotos().length;
    html = `<p><b>Juniper can't save here right now.</b> This browser is out of space. What was saved before is still safe.</p>
      <span>${n ? `<button class="button button-primary" data-action="make-room">Make room</button>` : ""}
      <button class="button button-secondary" data-action="backup-now">Download backup</button></span>`;
  } else if (older && older.total) {
    const parts = [older.added.length && `${count(older.added.length, "new record")}`, older.changed.length && `${count(older.changed.length, "changed record")}`,
      older.removed.length && `${count(older.removed.length, "deleted record")}`, older.profile.length && "profile changes"].filter(Boolean).join(", ");
    html = `<p><b>An older Juniper window saved changes that are not here yet:</b> ${esc(parts)}. Close that window, then bring them in.</p>
      <span><button class="button button-primary" data-action="older-bring">Bring them in</button>
      <button class="button button-quiet" data-action="older-skip">Leave them out</button></span>`;
  } else if (waiting) {
    html = `<p><b>${count(waiting, "question")} about your data.</b> Something was changed in two places. Nothing was overwritten.</p>
      <span><button class="button button-primary" data-action="conflicts">Choose</button></span>`;
  }
  if (box.dataset.shown !== html) { box.dataset.shown = html; box.innerHTML = html; }
  box.hidden = !html;
}
async function makeRoom() {
  const big = bigPhotos(), kept = big.every(x => store.olderHasPhoto(x.photo));
  if (!await askFirst(`Keep smaller copies of ${count(big.length, "large photo")} here? ${kept
    ? "The full-size ones stay in your earlier Juniper copy."
    : "The full-size ones are replaced, so download a backup first if you want them."}`, "Use smaller copies", "Not now")) return;
  for (const x of big) {
    try { const small = await smallCopy(x.photo); if (small.length < x.photo.length) x.photo = small; } catch (e) { /* A photo this browser can't read stays as it is. */ }
  }
  if (saveData()) { refresh(); notify("There is room again. You can save."); }
  else notify("There is still not enough space. Download a backup to keep your records safe.");
}
function bringOlder() {
  const before = data.conflicts.length;
  data = store.bringOlder(data);
  if (!saveData()) return;
  refresh();
  const asked = data.conflicts.length - before;
  notify(asked > 0 ? `Brought in. ${count(asked, "question")} for you.` : "Brought in.");
}
async function skipOlder() {
  if (!await askFirst("Leave those changes out? They stay in the older copy, but Juniper won't offer them again.", "Leave them out", "Go back")) return;
  data = store.skipOlder(data);
  if (saveData()) notify("Left out.");
}

const AREA_NAMES = { contacts: "person", companies: "company", applications: "application", outreach: "conversation", followUps: "follow-up" };
const DETAIL_NAMES = { name: "Name", title: "Job title", email: "Email", phone: "Phone", linkedin: "LinkedIn", website: "Website", location: "Location",
  relationship: "Relationship", notes: "Notes", personalNotes: "Personal notes", photo: "Photo", status: "Status", priority: "Priority", nextReviewDate: "Look again on",
  whyThisPerson: "Why this person", whatToCheck: "What needs correcting", source: "Source", category: "Category", role: "Job title", companyId: "Company", contactId: "Person",
  submitted: "Application date", jobUrl: "Job posting", industry: "Industry", verification: "Verification", subject: "Subject", type: "Type", date: "Date", time: "Time",
  followUpDate: "Follow-up date", topic: "Topic", due: "Follow-up date", action: "What to do", direction: "Who wrote", replyNeeded: "Needs a reply",
  noReplyDays: "Days before No reply, decide", goneQuietDays: "Days before Gone quiet", soonDays: "Days that count as coming soon", newContactPriority: "Priority for new people" };
const HIDDEN_DETAILS = ["order", "closedOn", "enteredBy", "contactName"];
const LONG_DETAILS = ["notes", "personalNotes", "whyThisPerson", "whatToCheck", "bio", "careerHistory", "additionalNotes"];
const detailName = k => DETAIL_NAMES[k] || k.replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, x => x.toUpperCase());
function detailValue(k, v) {
  if (k === "photo") return photoSrc(v) ? `<img class="conflict-photo" src="${photoSrc(v)}" alt="Photo">` : "No photo";
  if (v === undefined || v === "" || v === null) return "Empty";
  if (k === "companyId") return esc(getCompany(v)?.name || "Company not linked");
  if (k === "contactId") return esc(contactName(v));
  if (k === "status") return esc(statusLabel(v));
  if (k === "direction") return esc(DIRECTION_LABELS[v] || "Recorded");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "object") return "Changed";
  return esc(R.niceDate(String(v)) || v);
}
function conflictTitle(c) {
  if (c.area === "profile") return "Your profile";
  if (c.area === "settings") return "Reminder timing";
  const r = (data[c.area] || []).find(x => x.id === c.recordId);
  const who = c.area === "outreach" || c.area === "followUps" ? [r && outreachContactName(r), r && (r.subject || r.action || r.type)].filter(Boolean).join(", ") : r?.name || r?.role;
  return who || "A " + AREA_NAMES[c.area];
}
function openConflicts() {
  const c = data.conflicts[0];
  if (!c) { closeModal(); return; }
  const older = c.from === "older", left = data.conflicts.length;
  let body;
  if (c.kind === "fields") {
    const keys = Object.keys(c.second).filter(k => !HIDDEN_DETAILS.includes(k));
    const side = (title, values) => `<div class="conflict-side"><h3>${title}</h3><dl>${keys.map(k => `<div><dt>${esc(detailName(k))}</dt><dd>${detailValue(k, values[k])}</dd></div>`).join("")}</dl></div>`;
    body = `<p>The same detail was changed in two places. Which one is right?</p>
      <div class="conflict-sides">${side(older ? "In this Juniper" : "Saved first", c.first)}${side(older ? "In the older window" : "Saved second", c.second)}</div>
      <div class="card-actions"><button type="button" class="button button-secondary" data-pick="first">Use ${older ? "this Juniper's" : "the first"}</button>
      <button type="button" class="button button-secondary" data-pick="second">Use ${older ? "the older window's" : "the second"}</button>
      ${keys.every(k => LONG_DETAILS.includes(k)) ? `<button type="button" class="button button-secondary" data-pick="both">Keep both</button>` : ""}</div>`;
  } else {
    body = `<p>This ${AREA_NAMES[c.area]} was deleted in ${older ? "an older window" : "one window"}, but is still used in ${older ? "this one" : "another"}. Juniper kept it.</p>
      <div class="card-actions"><button type="button" class="button button-secondary" data-pick="keep">Keep it</button>
      <button type="button" class="button button-quiet" data-pick="delete">Delete it</button></div>`;
  }
  openModal("conflict", conflictTitle(c), `<p class="count">${count(left, "question")} left</p>${body}`, null, { save: false });
  $("#modalCancel").textContent = "Decide later";
  $$("[data-pick]", $("#modalBody")).forEach(b => { b.onclick = () => {
    const done = JuniperStore.resolveConflict(data, c.id, b.dataset.pick);
    if (done?.remove && AREA_NAMES[c.area]) removeRecord(c.area, c.recordId);
    if (!saveData()) return;
    if (data.conflicts.length) { openConflicts(); $("#modalClose").focus(); return; }
    closeModal();
    if (detailView && !data[{ contact: "contacts", company: "companies", application: "applications", outreach: "outreach" }[detailView.type]].some(r => r.id === detailView.id)) detailView = null;
    render();
    notify("All sorted.");
  }; });
}

/* =========================================================
   FOCUS: after a screen changes, keyboard and screen reader users land somewhere useful
========================================================= */
let nextFocus = null, shownChange = null;
function focusNext(action, id) { nextFocus = `[data-action="${action}"][data-id="${CSS.escape(id)}"]`; }
function focusHeading() {
  const h = $("#mainContent h1");
  if (h) h.focus({ preventScroll: true });
}
function settleFocus() {
  const main = $("#mainContent"), h = $("h1", main);
  if (h) { h.tabIndex = -1; document.title = `${h.textContent.trim().replace(/\.$/, "")} | CLEO`; }
  const wanted = nextFocus;
  nextFocus = null;
  if (!watchFocus.on || $("dialog[open]")) return;
  const strip = $(".change-strip", main), found = wanted && $$(wanted, main).find(e => e.tabIndex >= 0);
  if (strip && lastChange !== shownChange) { shownChange = lastChange; strip.tabIndex = -1; strip.focus({ preventScroll: true }); return; }
  if (found) { found.focus(); return; }
  if (document.activeElement && document.activeElement !== document.body) return;
  focusHeading();
}
function watchFocus() {
  document.addEventListener("click", e => {
    const b = e.target.closest("#mainContent [data-action][data-id]");
    if (b && b.dataset.action !== "back-list") focusNext(b.dataset.action, b.dataset.id);
  }, true);
  new MutationObserver(settleFocus).observe($("#mainContent"), { childList: true });
  settleFocus();
  watchFocus.on = true;
}
/* A picture this browser can't draw is replaced by a plain mark. The saved photo is not changed. */
document.addEventListener("error", e => {
  const img = e.target;
  if (img.tagName === "IMG" && /^data:/.test(img.src)) img.replaceWith(Object.assign(document.createElement("span"), { textContent: "♙", title: "This browser can't show this photo. It is still saved." }));
}, true);

/* =========================================================
   MADE-UP PEOPLE
========================================================= */
function showSampleBar() {
  const bar = $("#sampleBar");
  if (storageMissing && !sampleUser) { bar.hidden = false; bar.textContent = "This browser is not keeping saved data. Anything you add disappears when you close the page."; return; }
  if (!sampleUser) return;
  const other = Object.keys(JuniperSamples.USERS).find(k => k !== sampleUser);
  bar.hidden = false;
  bar.innerHTML = `<span><b>Made-up people.</b> You are ${esc(JuniperSamples.USERS[sampleUser].label)}.</span>
    <span><button class="text-button" data-action="sample-switch">Switch to ${esc(JuniperSamples.USERS[other].label.split(",")[0])}</button>
    <button class="text-button" data-action="sample-reset">Start over</button></span>`;
}
function switchSample() {
  const other = Object.keys(JuniperSamples.USERS).find(k => k !== sampleUser);
  browserStorage.setItem("juniper.sample.user", other);
  if (window.JUNIPER_SAMPLE) location.reload(); else location.search = "?sample=" + other;
}
function resetSample() {
  const done = store.restore(JuniperStore.normalize(JuniperSamples.build(sampleUser, today(), R)));
  if (done.ok) { data = done.data; navigate("today"); notify("Back to the start."); }
}
document.addEventListener("DOMContentLoaded", showSampleBar);
