"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const R = require("../js/rules.js"), S = require("../js/sample.js"), Store = require("../js/store.js");
const T = "2027-03-10";
const act = (date, direction, more = {}) => ({ id: date + direction + (more.topic || ""), date, direction, time: "09:00", ...more });
const who = (status, more = {}) => ({ status, priority: "Low", ...more });
const open = (due, action = "Call") => ({ due, action, status: "Open" });
const group = (c, a = [], f = [], s) => R.assess(c, a, f, T, s).group;

test("follow-ups: overdue, today, later", () => {
  assert.equal(group(who("Responded"), [], [open("2027-03-09")]), "overdue");
  assert.equal(group(who("Responded"), [], [open(T)]), "today");
  assert.equal(group(who("Awaiting response"), [], [open("2027-03-11")]), "waiting");
  assert.equal(group(who("Responded"), [], [open("2027-03-11")]), null);
  assert.equal(group(who("Responded"), [], [{ ...open("2027-03-01"), status: "Done" }]), null);
});
test("priority is High only while something is due", () => {
  assert.equal(R.assess(who("Responded", { priority: "Medium" }), [], [open(T)], T).priority, "High");
  assert.equal(R.assess(who("Responded", { priority: "Medium" }), [], [open("2027-03-11")], T).priority, "Medium");
});
test("no reply waits the full period, across a month and a year", () => {
  assert.equal(group(who("Awaiting response"), [act("2027-02-25", "sent")]), "waiting");
  assert.equal(group(who("Awaiting response"), [act("2027-02-24", "sent")]), "decide");
  assert.equal(R.assess(who("Awaiting response"), [act("2026-12-20", "sent")], [], "2027-01-03").group, "decide");
  assert.equal(group(who("Awaiting response")), "decide");
  assert.equal(group(who("Awaiting response"), [act("2027-02-28", "sent")], [], { noReplyDays: 10 }), "decide");
});
test("their newest message needs an answer unless marked otherwise", () => {
  const list = [act("2027-03-01", "sent"), act("2027-03-02", "reply")];
  assert.equal(group(who("Responded"), list), "wrote");
  assert.equal(group(who("Responded"), [...list, act("2027-03-03", "sent")]), null);
  assert.equal(group(who("Responded"), [list[0], { ...list[1], replyNeeded: false }]), null);
  assert.equal(group(who("Responded"), [act("2027-03-02", "automatic")]), null);
});
test("two topics never hide each other", () => {
  const list = [act("2027-03-01", "sent"), act("2027-03-02", "sent", { topic: "Event" }), act("2027-03-03", "reply", { topic: "Event" }), act("2027-03-04", "sent")];
  assert.equal(group(who("Responded"), list), "wrote");
  assert.equal(R.replyTime(list[2], list).days, 1);
});
test("quiet, resting, reconciliation and closed people are never action", () => {
  const old = [act("2027-01-01", "other")];
  assert.equal(group(who("Conversation active", { priority: "Medium" }), old), "quiet");
  assert.equal(group(who("Conversation active", { priority: "Medium", nextReviewDate: "2027-04-01" }), old), "resting");
  const r = R.assess(who("Needs reconciliation", { whatToCheck: "Email bounced" }), [act("2027-03-09", "received")], [open("2027-03-01")], T);
  assert.equal(r.group, "reconcile"); assert.equal(r.action, false);
  assert.match(r.why, /Email bounced.*Open follow-up.*They wrote last/);
  for (const s of R.QUIET_STATUSES) assert.equal(group(who(s), old, [open("2027-03-01")]), null);
});
test("someone who writes comes back from resting", () => {
  assert.equal(group(who("Awaiting response", { nextReviewDate: "2027-05-01" }), [act("2027-03-09", "reply")]), "wrote");
});
test("silence never becomes red", () => {
  assert.equal(R.assess(who("Awaiting response"), [act("2025-01-01", "sent")], [], T).color, "");
});
test("color order", () => {
  const c = (s, due) => R.assess(who(s), [], due ? [open(due)] : [], T).color;
  assert.deepEqual([c("Do not contact", T), c("Negative outcome", T), c("Closed", T), c("Responded", T), c("Responded", "2027-03-17"), c("Responded", "2027-03-18")],
    ["stop", "red", "gray", "orange", "yellow", "green"]);
});
test("thank-you messages do not start the clock or count as attempts", () => {
  const list = [act("2027-01-01", "sent"), act("2027-01-02", "reply"), act("2027-01-02", "sent", { time: "10:00", replyNeeded: false }), act("2027-01-11", "sent"), act("2027-01-12", "reply")];
  assert.equal(R.replyTime(list[4], list).days, 1);
  assert.equal(R.responsiveness(list, T).attempts, 2);
});
test("reply time needs both times", () => {
  const list = [act("2027-01-01", "sent", { time: "" }), act("2027-01-02", "reply")];
  assert.deepEqual(R.replyTime(list[1], list), { answered: true, days: null, calendarDays: null });
});
test("responsiveness labels", () => {
  const pairs = (n, gap, silent = 0) => [...Array(n)].flatMap((_, i) => { const d = R.addDays("2026-06-01", i * 20); return [act(d, "sent"), act(R.addDays(d, gap), "reply")]; })
    .concat([...Array(silent)].map((_, i) => act(R.addDays("2026-04-01", i), "sent", { topic: "x" + i })));
  const label = l => R.responsiveness(l, T).label;
  assert.equal(label(pairs(3, 1)), "Highly responsive");
  assert.equal(label(pairs(3, 5)), "Responsive");
  assert.equal(label(pairs(3, 12)), "Slow to respond");
  assert.equal(label(pairs(2, 1, 4)), "Occasionally responsive");
  assert.equal(label(pairs(1, 1)), "Not enough history yet");
  assert.equal(label([act("2027-01-01", "sent"), act("2027-01-05", "sent")]), "No response yet");
  assert.equal(label([act("2027-03-01", "sent"), act("2027-03-05", "sent")]), "Not enough history yet");
});
test("status suggestions never touch protected statuses", () => {
  for (const s of ["Closed", "Negative outcome", "Do not contact", "Needs reconciliation", "Interview scheduled", "Interview completed", "Future opportunity"])
    assert.equal(R.suggestStatus(s, { direction: "sent" }), s);
  assert.equal(R.suggestStatus("Responded", { direction: "sent" }), "Awaiting response");
  assert.equal(R.suggestStatus("Responded", { direction: "sent", replyNeeded: false }), "Responded");
  assert.equal(R.suggestStatus("Awaiting response", { direction: "reply" }), "Responded");
});
test("today uses the local calendar, even late in the evening", () => {
  assert.equal(R.localDate(new Date(2027, 2, 10, 23, 30)), "2027-03-10");
  assert.equal(R.addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(R.addDays("2028-02-28", 1), "2028-02-29");
});
test("two users in different fields get the same logic with their own settings", () => {
  const count = k => { const d = Store.normalize(S.build(k, T, R)); return d.contacts.map(c => R.assess(c, d.outreach.filter(a => a.contactId === c.id), d.followUps.filter(f => f.contactId === c.id), T, d.settings).group); };
  assert.deepEqual(count("nurse"), count("teacher"));
  assert.equal(new Set(count("nurse")).size, 9);
});

const D = "2027-02-01", at = (direction, time, more) => act(D, direction, { time, ...more });
test("a same-day reply counts, and shows as Same day", () => {
  const list = [at("sent", "09:00"), at("reply", "15:00")], r = R.replyTime(list[1], list);
  assert.deepEqual([r.answered, r.days, r.calendarDays, R.replyTimeText(r.calendarDays)], [true, 0.25, 0, "Same day"]);
});
test("a reply in the same minute counts as zero time, not as missing", () => {
  const pair = n => { const d = R.addDays("2026-08-01", n * 20); return [act(d, "sent"), act(d, "reply", { order: 1 })]; };
  const list = [0, 1, 2].flatMap(pair), r = R.responsiveness(list, T);
  assert.deepEqual([r.average, r.usual, r.sameDay, r.label], [0, "Same day", 3, "Highly responsive"]);
});
test("same-day replies pull the average down instead of being left out", () => {
  const list = [act("2026-08-01", "sent"), act("2026-08-01", "reply", { order: 1 }), act("2026-09-01", "sent"), act("2026-09-05", "reply")];
  assert.equal(R.responsiveness(list, T).average, 2);
});
test("overnight is Next day, even under 24 hours", () => {
  const list = [act("2027-02-01", "sent", { time: "23:00" }), act("2027-02-02", "reply", { time: "07:00" })], r = R.replyTime(list[1], list);
  assert.ok(r.days < 1); assert.equal(R.replyTimeText(r.calendarDays), "Next day");
});
test("same day without reliable times: answered, never timed", () => {
  for (const [a, b] of [["", ""], ["09:00", ""], ["", "09:00"]]) {
    const list = [at("sent", a), at("reply", b)];
    assert.deepEqual(R.replyTime(list[1], list), { answered: true, days: null, calendarDays: null }, a + "|" + b);
    assert.equal(R.replyTimeText(null), "");
    const r = R.responsiveness(list, T); assert.deepEqual([r.average, r.usual, r.sameDay], [null, "", 0]);
  }
});
test("one message is never credited with two replies", () => {
  const list = [at("sent", ""), at("reply", "", { id: "r1" }), at("reply", "", { id: "r2" })];
  assert.equal([...R.matchReplies(list).values()].filter(x => x.answered).length, 1);
});
test("a reply on an uncertain day is not blocked by a later message", () => {
  const list = [act("2027-01-01", "sent"), at("reply", ""), at("sent", ""), act("2027-02-05", "reply")];
  assert.deepEqual([...R.matchReplies(list).values()].map(x => x.answered), [true, true]);
});
test("a message sent later the same day is not answered by an earlier reply", () => {
  const list = [at("reply", "09:00"), at("sent", "15:00")];
  assert.equal(R.replyTime(list[0], list).answered, false); assert.equal(group(who("Responded"), list), null);
});
test("a same-day reply is never lost from Today when the order is unknown", () => {
  assert.equal(group(who("Responded"), [at("sent", "09:00"), at("reply", "")]), "wrote");
  assert.equal(group(who("Responded"), [at("sent", ""), at("reply", "")]), "wrote");
  assert.equal(group(who("Responded"), [at("reply", "", { order: 1 }), at("sent", "", { order: 2 })]), null);
  assert.equal(group(who("Responded"), [at("reply", ""), at("sent", "10:00", { order: 1 })]), null);
});
