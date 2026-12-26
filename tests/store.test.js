"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const Store = require("../js/store.js"), R = require("../js/rules.js"), S = require("../js/sample.js"), Q = require("../js/quick-entry.js");
const memory = (start = {}) => { const m = { ...start }; return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
const OLD = { contacts: [{ id: "c1", name: "Ada", companyId: "x", personalNotes: "Cat" }], companies: [{ id: "x", name: "Acme" }], applications: [],
  outreach: [{ id: "o1", contactId: "c1", date: "2026-12-01", status: "replied", subject: "Hi", followUpDate: "2026-12-30" }, { id: "o2", status: "drafted" }], profile: { salaryTarget: "50" } };
const opened = (s, legacyKey = Store.LEGACY_KEY) => { const o = Store.open(s, Store.MAIN_KEY, { legacyKey }); return { o, r: o.load() }; };

test("an existing Juniper workspace moves over and the old copy is untouched", () => {
  const text = JSON.stringify(OLD), s = memory({ [Store.LEGACY_KEY]: text }), { o, r } = opened(s);
  assert.equal(r.data.contacts[0].name, "Ada"); assert.deepEqual(r.data.contacts[0].companyIds, ["x"]);
  assert.equal(r.data.outreach[0].direction, "reply"); assert.equal(r.data.outreach[0].status, "replied");
  assert.equal(r.data.followUps[0].due, "2026-12-30"); assert.equal(r.data.profile.salaryTarget, "50");
  assert.ok(o.save(r.data).ok); assert.equal(s.m[Store.LEGACY_KEY], text);
  assert.equal(opened(s).r.data.followUps.length, 1);
});
test("five separate areas, and every record has an owner", () => {
  const s = memory({ [Store.LEGACY_KEY]: JSON.stringify(OLD) }), { o, r } = opened(s); o.save(r.data);
  const saved = JSON.parse(s.m[Store.MAIN_KEY]);
  for (const k of ["profile", "settings", "suggestions", "connections", "records"]) assert.ok(k in saved, k);
  for (const list of Object.values(saved.records)) for (const x of list) assert.equal(x.ownerId, saved.user.id);
});
test("unreadable data is never overwritten", () => {
  for (const bad of ["{broken", "[]", "5"]) {
    const s = memory({ [Store.MAIN_KEY]: bad }), { o, r } = opened(s);
    assert.equal(r.problem.text, bad); assert.equal(o.save(r.data).ok, false); assert.equal(s.m[Store.MAIN_KEY], bad);
    assert.ok(o.restore(Store.empty()).ok); assert.equal(s.m[Store.MAIN_KEY + ".before-restore"], bad);
  }
  const s = memory({ [Store.LEGACY_KEY]: "{broken" }), { o, r } = opened(s);
  assert.equal(o.save(r.data).ok, false); assert.equal(s.m[Store.MAIN_KEY], undefined);
});
test("a full browser refuses the save and gives back the last good data", () => {
  const s = memory(), { o, r } = opened(s); o.save(r.data);
  const before = s.m[Store.MAIN_KEY], set = s.setItem; s.setItem = () => { throw new Error("full"); };
  const d = o.load().data; d.contacts.push({ id: "n", name: "New" });
  const x = o.save(d); assert.equal(x.ok, false); assert.equal(x.data.contacts.length, 0); assert.equal(s.m[Store.MAIN_KEY], before);
  s.setItem = set;
});
test("two open tabs keep both sets of changes", () => {
  const s = memory({ [Store.LEGACY_KEY]: JSON.stringify(OLD) }), first = opened(s); first.o.save(first.r.data);
  const a = opened(s), b = opened(s), da = a.r.data, db = b.r.data;
  da.contacts[0].title = "Chief"; da.contacts.push({ id: "c2", name: "Bo" }); a.o.save(da);
  db.contacts[0].phone = "555"; db.companies = []; b.o.save(db);
  const end = opened(s).r.data;
  assert.equal(end.contacts[0].title, "Chief"); assert.equal(end.contacts[0].phone, "555");
  assert.equal(end.contacts.length, 2); assert.equal(end.companies.length, 0);
});
test("backup and restore return the same records", () => {
  const s = memory({ [Store.LEGACY_KEY]: JSON.stringify(OLD) }), { o, r } = opened(s), d = o.save(r.data).data;
  const file = o.backup(d), other = memory({ [Store.MAIN_KEY]: JSON.stringify(Store.pack(Store.empty())) }), t = opened(other);
  const seen = t.o.inspectBackup(file); assert.equal(seen.counts.contacts, 1);
  const back = t.o.restore(seen.data).data;
  for (const k of [...Store.RECORDS, "profile", "settings", "user"]) assert.deepEqual(back[k], d[k], k);
  assert.ok(other.m[Store.MAIN_KEY + ".before-restore"]);
  for (const bad of ["nope", "{}", "[]", "null", JSON.stringify({ schema: 99, records: { contacts: [] } })]) assert.equal(o.inspectBackup(bad).ok, false);
});
test("AI suggestions change nothing until accepted, and rejected ones do not return", () => {
  const d = Store.empty(), s = { area: "profile", field: "dealbreakers", value: "Contract work", reason: "Passed on three", source: "Your choices", confidence: "Medium" };
  const one = Store.addSuggestion(d, s); assert.equal(d.profile.dealbreakers, ""); assert.ok(one.createdAt);
  Store.decideSuggestion(d, one.id, false); assert.equal(d.profile.dealbreakers, ""); assert.equal(Store.addSuggestion(d, s), null);
  const two = Store.addSuggestion(d, { ...s, value: "Nights" }); Store.decideSuggestion(d, two.id, true, "Night shifts"); assert.equal(d.profile.dealbreakers, "Night shifts");
  assert.throws(() => Store.addSuggestion(d, { area: "profile", field: "skills", value: "x" }));
});
test("no personal values in the core files", () => {
  const fs = require("node:fs"), path = require("node:path");
  for (const f of ["rules.js", "store.js", "quick-entry.js", "rolodex.js", "app.js"])
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), /becks|dearry|nurs|michigan|detroit/i, f);
});
test("Quick Entry reads ordinary sentences", () => {
  const known = { contacts: [{ id: "p", name: "Jordan Lee" }], companies: [{ name: "Tamarind Care" }] };
  const p = t => Q.parse(t, "2027-01-01", known, R);
  let r = p("I applied to Larkspur Health for the RN Case Manager position yesterday");
  assert.deepEqual([r.event, r.companyName, r.role, r.date], ["Job application", "Larkspur Health", "RN Case Manager", "2026-12-31"]);
  r = p("Applied for the Learning Designer role at Paperkite Learning on Dec 28");
  assert.deepEqual([r.companyName, r.role, r.date], ["Paperkite Learning", "Learning Designer", "2026-12-28"]);
  r = p("Interviewed with Institute of Botany 3 days ago"); assert.deepEqual([r.event, r.companyName, r.date], ["Interview", "Institute of Botany", "2026-12-29"]);
  r = p("Jordan Lee replied about my application at Tamarind Care"); assert.deepEqual([r.event, r.contactId, r.companyName, r.direction], ["Outreach", "p", "Tamarind Care", "reply"]);
  r = p("I emailed Jordan Lee today"); assert.deepEqual([r.direction, r.companyName, r.contactId], ["sent", "", "p"]);
  r = p("had coffee with my old boss"); assert.deepEqual([r.event, r.companyName], ["Conversation", ""]);
});
