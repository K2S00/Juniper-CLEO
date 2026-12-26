"use strict";
/* Nothing a person saved may disappear or be replaced quietly. Everyone here is made up. */
const test = require("node:test"), assert = require("node:assert/strict");
const Store = require("../js/store.js"), R = require("../js/rules.js");
const copy = v => JSON.parse(JSON.stringify(v));
const memory = (start = {}, room = Infinity) => { const m = { ...start }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => {
  const size = Object.entries({ ...m, [k]: String(v) }).reduce((n, [a, b]) => n + a.length + b.length, 0);
  if (size > room) throw new Error("full"); m[k] = String(v); } }; };
const open = s => { const o = Store.open(s, Store.MAIN_KEY, { legacyKey: Store.LEGACY_KEY }); return { o, r: o.load() }; };
const pic = (type, n = 40) => `data:image/${type};base64,${"A".repeat(n)}`;

/* The shape the live version saves, with every field its forms can fill. */
function liveWorkspace() {
  const types = ["jpeg", "png", "webp", "gif", "bmp", "avif", "svg+xml", "heic"], statuses = ["drafted", "sent", "received", "replied", "Follow-up needed", "completed"];
  const companies = [0, 1, 2].map(i => ({ id: "co" + i, name: "Company " + i, industry: "Care", location: "Town", website: "https://example.com/" + i, verification: "verified", notes: "Note " + i }));
  const contacts = Array.from({ length: 97 }, (_, i) => ({ id: "c" + i, name: i % 9 ? "Person " + i : "Same Name", title: "T" + i, email: `p${i}@example.com`, phone: "" + i, location: "L", relationship: "R",
    notes: "Work " + i, personalNotes: i % 3 ? "" : "Cat " + i, photo: i < 8 ? pic(types[i]) : "", companyIds: companies.slice(0, i % 3 + 1).map(c => c.id) }));
  const applications = ["interested", "applied", "interview", "offer", "rejected", "withdrawn"].map((status, i) => ({ id: "a" + i, role: "Role " + i, companyId: "co0", status, submitted: "2026-11-0" + (i + 1), jobUrl: "https://example.com/j", source: "S", notes: "N" }));
  const outreach = Array.from({ length: 136 }, (_, i) => ({ id: "o" + i, contactId: "c" + (i % 97), companyId: "co1", subject: "Subject " + i, type: "Email", date: "2026-11-" + String(i % 28 + 1).padStart(2, "0"),
    status: statuses[i % 6], followUpDate: i % 5 ? "" : "2027-01-05", notes: "Said " + i, personalNotes: "" }));
  return { contacts, companies, applications, outreach, profile: { preferredName: "Sam", photo: pic("bmp"), careerGoals: "Help people", resumeNotes: "Kept", workArrangement: "Hybrid", completedQuestions: ["story"], discoveryEnabled: true } };
}
function lost(before, after) {
  const out = [];
  for (const k of ["contacts", "companies", "applications", "outreach"]) {
    if (before[k].length !== after[k].length) out.push(k + " count");
    for (const r of before[k]) { const n = after[k].find(x => x.id === r.id) || {}; for (const f of Object.keys(r)) if (JSON.stringify(n[f]) !== JSON.stringify(r[f])) out.push(`${k} ${r.id} ${f}`); }
  }
  for (const f of Object.keys(before.profile)) if (JSON.stringify(before.profile[f]) !== JSON.stringify(after.profile[f])) out.push("profile " + f);
  return out;
}
const moved = () => { const old = liveWorkspace(), s = memory({ [Store.LEGACY_KEY]: JSON.stringify(old) }), a = open(s); a.o.save(a.r.data); return { old, s }; };
/* Two windows open on the same saved workspace. */
function windows() { const { s } = moved(), a = open(s), b = open(s); return { s, a, b, da: a.r.data, db: b.r.data, end: () => open(s).r.data }; }

test("a realistic workspace moves with every field, and comes back the same from a backup", () => {
  const { old, s } = moved(), text = s.m[Store.LEGACY_KEY], { o, r } = open(s);
  assert.deepEqual(lost(old, r.data), []);
  assert.equal(r.data.followUps.length, old.outreach.filter(x => x.followUpDate || x.status === "Follow-up needed").length);
  const back = o.restore(o.inspectBackup(o.backup(r.data)).data).data;
  assert.deepEqual(lost(old, back), []); assert.equal(s.m[Store.LEGACY_KEY], text); assert.deepEqual(back.moved, r.data.moved);
});
test("every photo type is recognized, and nothing that could run code", () => {
  for (const t of ["jpeg", "png", "webp", "gif", "bmp", "avif", "svg+xml", "heic", "tiff"]) assert.ok(Store.isPhoto(pic(t)), t);
  for (const bad of ["", null, "https://example.com/a.png", "data:text/html;base64,AAAA", 'data:image/png;base64,A" onerror="x', "javascript:1"]) assert.equal(Store.isPhoto(bad), false);
});
test("the same detail changed twice is never overwritten, and both answers are kept", () => {
  const { a, b, da, db, end } = windows();
  da.contacts[1].phone = "first"; da.contacts[1].title = "Chief"; assert.equal(a.o.save(da).asked, 0);
  db.contacts[1].phone = "second"; db.contacts[1].email = "new@example.com"; assert.equal(b.o.save(db).asked, 1);
  const d = end(), c = d.contacts[1], q = d.conflicts[0];
  assert.deepEqual([c.phone, c.title, c.email], ["first", "Chief", "new@example.com"]);
  assert.deepEqual([q.recordId, q.first, q.second], ["c1", { phone: "first" }, { phone: "second" }]);
  Store.resolveConflict(d, q.id, "second"); assert.equal(d.contacts[1].phone, "second"); assert.equal(d.conflicts.length, 0);
});
test("an unanswered question survives closing, and is answered once for every window", () => {
  const { s, a, b, da, db } = windows();
  da.contacts[1].notes = "One"; a.o.save(da); db.contacts[1].notes = "Two"; b.o.save(db);
  const x = open(s), y = open(s), q = x.r.data.conflicts[0];
  Store.resolveConflict(x.r.data, q.id, "both"); x.o.save(x.r.data);
  y.r.data.contacts[5].title = "Else"; y.o.save(y.r.data);
  const d = open(s).r.data; assert.equal(d.conflicts.length, 0); assert.equal(d.contacts[1].notes, "One\n\nTwo"); assert.equal(d.contacts[5].title, "Else");
});
test("the same change in both windows, or lists that grew in both, needs no question", () => {
  const { a, b, da, db, end } = windows();
  da.contacts[0].title = "Same"; da.contacts[0].companyIds.push("co1"); da.profile.completedQuestions.push("roles"); a.o.save(da);
  db.contacts[0].title = "Same"; db.contacts[0].companyIds.push("co2"); db.profile.completedQuestions.push("salary"); b.o.save(db);
  const d = end(); assert.equal(d.conflicts.length, 0); assert.deepEqual(d.contacts[0].companyIds, ["co0", "co1", "co2"]); assert.deepEqual(d.profile.completedQuestions, ["story", "roles", "salary"]);
});
test("profile and settings disagreements are asked about too", () => {
  const { a, b, da, db, end } = windows();
  da.profile.salaryTarget = "1"; da.settings.noReplyDays = 10; a.o.save(da); db.profile.salaryTarget = "2"; db.settings.noReplyDays = 20; b.o.save(db);
  assert.deepEqual(end().conflicts.map(c => [c.area, Object.keys(c.first)]), [["profile", ["salaryTarget"]], ["settings", ["noReplyDays"]]]);
});
const removeContact = (d, id) => { d.outreach.forEach(o => { if (o.contactId === id) { o.contactId = ""; o.contactName = "x"; } }); d.followUps.forEach(f => { if (f.contactId === id) { f.contactId = ""; if (f.status === "Open") f.status = "Skipped"; } }); d.contacts = d.contacts.filter(c => c.id !== id); };
test("a deletion never beats an edit or a new conversation in another window, in either order", () => {
  for (const deleteFirst of [true, false]) for (const change of [d => { d.contacts[5].phone = "new"; }, d => { d.outreach.push({ id: "fresh", contactId: "c5", date: "2026-12-20", direction: "sent" }); }]) {
    const { a, b, da, db, end } = windows(), before = da.outreach.filter(o => o.contactId === "c5").length;
    if (deleteFirst) { removeContact(da, "c5"); change(db); } else { change(da); removeContact(db, "c5"); }
    a.o.save(da); b.o.save(db);
    const d = end(), q = d.conflicts.filter(c => c.area === "contacts");
    assert.ok(d.contacts.some(c => c.id === "c5")); assert.equal(q.length, 1); assert.equal(q[0].kind, deleteFirst ? "deletedFirst" : "deletedSecond");
    assert.ok(d.outreach.filter(o => o.contactId === "c5").length >= before, "past conversations stay linked");
    assert.equal(Store.resolveConflict(d, q[0].id, "delete").remove, true);
  }
});
test("a deletion nobody else touched still happens without a question", () => {
  const { a, b, da, db, end } = windows(); removeContact(da, "c5"); a.o.save(da); db.contacts[6].title = "Z"; b.o.save(db);
  const d = end(); assert.equal(d.contacts.some(c => c.id === "c5"), false); assert.equal(d.conflicts.length, 0);
});
test("a full browser loses nothing, and smaller photos make room again", () => {
  const old = liveWorkspace(); old.contacts[0].photo = pic("jpeg", 500000);
  const text = JSON.stringify(old), s = memory({ [Store.LEGACY_KEY]: text }, text.length * 1.6), { o, r } = open(s);
  const no = o.save(r.data); assert.equal(no.ok, false); assert.equal(no.reason, "storage"); assert.deepEqual(lost(old, no.data), []); assert.equal(s.m[Store.LEGACY_KEY], text);
  assert.ok(o.olderHasPhoto(old.contacts[0].photo));
  const d = no.data; d.contacts[0].photo = pic("jpeg", 20000); assert.equal(o.save(d).ok, true); assert.equal(s.m[Store.LEGACY_KEY], text);
});
/* The older window keeps saving its own copy after the move. */
function olderWindow(change) { const { s } = moved(), old = JSON.parse(s.m[Store.LEGACY_KEY]); return { s, late: fn => { fn(old); s.m[Store.LEGACY_KEY] = JSON.stringify(old); }, change }; }
test("an older window that only opens or saves again raises nothing", () => {
  const { s, late } = olderWindow(); assert.equal(open(s).o.olderChanges(open(s).r.data), null);
  late(o => { o.savedAgain = 1; }); const x = open(s); assert.equal(x.o.olderChanges(x.r.data)?.total || 0, 0);
});
test("changes saved later in an older window are found, brought in, and disagreements are asked about", () => {
  const { s, late } = olderWindow(), x = open(s), d0 = x.r.data;
  d0.contacts[2].title = "New title"; d0.contacts[3].phone = "here"; x.o.save(d0);
  late(o => { o.contacts[2].email = "late@example.com"; o.contacts[3].phone = "there"; o.contacts.push({ id: "late", name: "Late Add", companyIds: [] }); o.outreach[1].followUpDate = "2027-02-01"; o.companies.pop(); o.profile.bio = "Late"; });
  const y = open(s), found = y.o.olderChanges(y.r.data); assert.deepEqual([found.added.length, found.changed.length, found.removed.length, found.profile], [1, 3, 1, ["bio"]]);
  assert.ok(y.o.save(y.o.bringOlder(y.r.data)).ok);
  const d = open(s).r.data, by = id => d.contacts.find(c => c.id === id);
  assert.deepEqual([by("c2").title, by("c2").email, by("c3").phone, by("late").name, d.profile.bio], ["New title", "late@example.com", "here", "Late Add", "Late"]);
  assert.equal(d.followUps.find(f => f.outreachId === "o1").due, "2027-02-01"); assert.equal(d.companies.length, 3);
  assert.deepEqual(d.conflicts.map(c => [c.area, c.kind]).sort(), [["companies", "deletedSecond"], ["contacts", "fields"]]);
  assert.equal(open(s).o.olderChanges(d), null);
});
test("leaving older changes out is remembered, and later ones are still found", () => {
  const { s, late } = olderWindow(); late(o => { o.contacts[2].email = "a@example.com"; });
  const x = open(s); x.o.save(x.o.skipOlder(x.r.data)); assert.equal(open(s).o.olderChanges(open(s).r.data), null);
  late(o => { o.contacts[4].email = "b@example.com"; }); const y = open(s); assert.deepEqual(y.o.olderChanges(y.r.data).changed, [{ area: "contacts", id: "c4" }]);
});
test("a follow-up without a date reaches Today, and stops when it is done", () => {
  const d = Store.normalize({ contacts: [{ id: "a", name: "Ada" }], outreach: [{ id: "o", contactId: "a", date: "2026-12-01", status: "Follow-up needed" }] });
  const see = () => R.assess(d.contacts[0], d.outreach, d.followUps, "2026-12-25", {});
  assert.deepEqual([see().group, see().action, see().due], ["undated", true, ""]);
  d.followUps.push({ id: "f2", contactId: "a", due: "2026-12-20", status: "Open" }); assert.equal(see().group, "overdue");
  d.followUps.pop(); d.followUps[0].status = "Done"; assert.notEqual(see().group, "undated"); assert.equal(Store.normalize(Store.pack(d)).followUps.length, 1);
});
