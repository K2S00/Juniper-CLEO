"use strict";
/* JUNIPER RULES
   Decides who needs attention, why, and how responsive someone is.
   No page code, no storage and no personal values: everything comes in as arguments. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JuniperRules = api;
})(typeof self !== "undefined" ? self : this, function () {
  const STATUSES = ["Identified", "Outreach drafted", "Awaiting response", "Responded",
    "Conversation active", "Interview scheduled", "Interview completed", "Follow-up due",
    "Future opportunity", "Closed", "Negative outcome", "Do not contact", "Needs reconciliation"];
  const QUIET_STATUSES = ["Closed", "Negative outcome", "Do not contact"];
  const DIRECTIONS = ["sent", "reply", "received", "automatic", "bounced", "other"];
  const DEFAULT_SETTINGS = { noReplyDays: 14, goneQuietDays: 14, soonDays: 7, newContactPriority: "Low" };
  const GROUPS = {
    overdue: { order: 1, label: "Overdue", action: true },
    wrote: { order: 2, label: "They wrote, reply", action: true },
    today: { order: 3, label: "Due today", action: true },
    undated: { order: 3.5, label: "Follow-up needed", action: true },
    decide: { order: 4, label: "No reply, decide", action: true },
    quiet: { order: 5, label: "Gone quiet", action: false },
    waiting: { order: 6, label: "Waiting on them", action: false },
    resting: { order: 7, label: "Resting", action: false },
    reconcile: { order: 8, label: "Needs reconciliation", action: false }
  };

  /* Dates are plain YYYY-MM-DD text, so time zones can never shift a day. */
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
  const dayNumber = v => { const [y, m, d] = v.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
  const fromDay = n => new Date(n * 86400000).toISOString().slice(0, 10);
  const addDays = (v, n) => fromDay(dayNumber(v) + n);
  const daysBetween = (a, b) => dayNumber(b) - dayNumber(a);
  const localDate = (now = new Date()) =>
    [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const niceDate = v => { if (!isDate(v)) return ""; const [y, m, d] = v.split("-").map(Number); return `${MONTHS[m - 1]} ${d}, ${y}`; };
  const hasTime = a => /^\d{2}:\d{2}/.test(a.time || "");
  const minutes = a => { const [h, m] = a.time.split(":").map(Number); return h * 60 + m; };
  /* Which came first? Below zero: a. Above zero: b. Zero: the record does not say, so nothing is assumed. */
  function compare(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (hasTime(a) && hasTime(b) && minutes(a) !== minutes(b)) return minutes(a) - minutes(b);
    return (Number(a.order) || 0) - (Number(b.order) || 0);
  }
  const topicOf = a => String(a.topic || "").trim().toLowerCase();
  const agoText = n => n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
  /* Notes are kept in the history but are not contact with the person. */
  const usable = list => (list || []).filter(a => isDate(a.date) && DIRECTIONS.includes(a.direction));

  /* The newest message from them that still waits for an answer, in any topic. */
  function unanswered(activities) {
    const list = usable(activities);
    return list
      .filter(a => (a.direction === "reply" || a.direction === "received") && a.replyNeeded !== false)
      /* When a same-day order is unknown they stay on Today. An extra prompt is safer than a missed reply. */
      .filter(a => !list.some(b => topicOf(b) === topicOf(a) &&
        (b.direction === "sent" || b.direction === "other") && compare(b, a) > 0))
      .sort((a, b) => compare(b, a))[0] || null;
  }

  function nextFollowUp(followUps) {
    const open = (followUps || []).filter(f => f.status === "Open");
    /* A follow-up without a date still counts. Dated ones come first. */
    return open.filter(f => isDate(f.due)).sort((a, b) => a.due.localeCompare(b.due))[0] || open[0] || null;
  }

  function assess(contact, activities, followUps, today, settings) {
    const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    const list = usable(activities);
    const next = nextFollowUp(followUps);
    const due = next && isDate(next.due) ? next.due : "";
    const last = list.reduce((max, a) => a.date > max ? a.date : max, "");
    const theirs = unanswered(list);
    const status = contact.status || "Identified";
    const resting = contact.priority || s.newContactPriority;
    const priority = due && due <= today ? "High" : resting;
    const ago = last ? daysBetween(last, today) : null;
    let group = null, why = "", todo = "", since = last;

    if (status === "Needs reconciliation") {
      group = "reconcile";
      why = contact.whatToCheck || contact.notes || "No reason recorded yet";
      if (due) why += `. Open follow-up is set for ${niceDate(due)}`;
      if (theirs) why += `. They wrote last, on ${niceDate(theirs.date)}`;
      todo = "Correct the record when you can";
    } else if (QUIET_STATUSES.includes(status)) {
      why = `Status is ${status}, so there are no prompts`;
    } else if (due) {
      why = `Open follow-up ${due < today ? "was due" : due === today ? "is due today," : "is set for"} ${niceDate(due)}`;
      if (due <= today) { group = due < today ? "overdue" : "today"; todo = next.action || "Follow up"; since = due; }
      else if (status === "Awaiting response") { group = "waiting"; todo = "Nothing to do. Wait for them"; }
    } else if (theirs) {
      group = "wrote";
      why = `They wrote last, on ${niceDate(theirs.date)}. No follow-up is set`;
      todo = "Reply, or mark No reply needed";
    } else if (next) {
      group = "undated"; todo = next.action || "Follow up";
      why = "You marked a follow-up as needed, with no date";
    } else {
      if (status === "Awaiting response") group = last && ago < s.noReplyDays ? "waiting" : "decide";
      else if (resting === "Medium" && last && ago >= s.goneQuietDays) group = "quiet";
      if (group && isDate(contact.nextReviewDate) && contact.nextReviewDate > today) {
        group = "resting"; since = contact.nextReviewDate;
        why = `You chose to review on ${niceDate(contact.nextReviewDate)}`; todo = "Resting until the review date";
      } else if (group === "waiting") {
        why = `Last activity was ${agoText(ago)}. Too soon to decide until ${niceDate(addDays(last, s.noReplyDays))}`;
        todo = "Nothing to do. Wait for them";
      } else if (group === "decide") {
        why = last ? `Awaiting response. Last activity was ${agoText(ago)}. No follow-up is set`
          : "Awaiting response, but no activity is logged. No follow-up is set";
        todo = "Set a follow-up or a review date";
      } else if (group === "quiet") {
        why = `Medium priority. Last activity was ${agoText(ago)}. No follow-up is set`;
        todo = "Optional. No action required";
      } else why = `Status is ${status}. No Today rule applies`;
    }

    let color = "";
    if (status === "Do not contact") color = "stop";
    else if (status === "Negative outcome") color = "red";
    else if (status === "Closed") color = "gray";
    else if (due) color = due <= today ? "orange" : due <= addDays(today, s.soonDays) ? "yellow" : "green";

    return { group, label: group ? GROUPS[group].label : "", action: !!group && GROUPS[group].action,
      why, todo, since, due, next, lastContact: last, theirs, status, priority, color,
      waitUntil: group === "waiting" && !due ? addDays(last, s.noReplyDays) : "" };
  }

  /* Matches each reply to the first message still waiting in the same topic.
     days: exact time, only when both messages have a time. calendarDays: 0 means the same day. */
  function matchReplies(activities) {
    const list = usable(activities), waiting = list.filter(a => a.direction === "sent" && a.replyNeeded !== false).sort(compare);
    const used = new Set(), results = new Map();
    list.filter(a => a.direction === "reply").sort(compare).forEach(reply => {
      const open = waiting.filter(a => !used.has(a) && topicOf(a) === topicOf(reply));
      const before = open.filter(a => compare(a, reply) < 0);
      const sameDay = open.filter(a => compare(a, reply) === 0);
      const first = before[0] || sameDay[0];
      before.forEach(a => used.add(a));
      if (!before.length && first) used.add(first);
      const timed = first && hasTime(reply) && hasTime(first);
      const calendar = timed ? daysBetween(first.date, reply.date) : null;
      results.set(reply, { answered: !!first, calendarDays: calendar,
        days: timed ? calendar + (minutes(reply) - minutes(first)) / 1440 : null });
    });
    return results;
  }
  const replyTime = (reply, activities) => matchReplies(activities).get(reply) || { answered: false, days: null, calendarDays: null };
  const replyTimeText = n => n === null || n === undefined ? "" : n === 0 ? "Same day" : n === 1 ? "Next day" : `${n} days`;

  function responsiveness(activities, today, settings) {
    const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    const list = usable(activities);
    const sent = list.filter(a => a.direction === "sent" && a.replyNeeded !== false);
    const replies = list.filter(a => a.direction === "reply");
    const lastReply = replies.reduce((m, a) => a.date > m ? a.date : m, "");
    const lastSent = sent.reduce((m, a) => a.date > m ? a.date : m, "");
    const cutoff = [addDays(today, -s.noReplyDays), lastReply].sort().pop();
    const settled = sent.length - sent.filter(a => a.date > cutoff).length;
    const timed = [...matchReplies(list).values()];
    const answered = timed.filter(t => t.answered).length;
    const measured = timed.filter(t => t.days !== null);
    const mean = key => measured.length >= 2 ? measured.reduce((sum, t) => sum + t[key], 0) / measured.length : null;
    const average = mean("days");
    let label = "Not enough history yet";
    if (!replies.length && sent.length >= 2 && daysBetween(lastSent, today) >= s.noReplyDays) label = "No response yet";
    else if (settled >= 3 && answered) {
      const share = answered / settled;
      if (share < 0.5) label = "Occasionally responsive";
      else if (average !== null) label = share >= 0.8 && average <= 2 ? "Highly responsive"
        : average <= 7 ? "Responsive" : "Slow to respond";
    }
    return { label, attempts: sent.length, replies: replies.length, lastReply, average,
      usual: average === null ? "" : replyTimeText(Math.round(mean("calendarDays"))), sameDay: measured.filter(t => t.calendarDays === 0).length,
      engaged: replies.length >= 2 && daysBetween(lastReply, today) <= 14 };
  }

  /* A visible suggestion the user can change before saving. Protected statuses are never touched. */
  function suggestStatus(current, activity) {
    const movable = ["Identified", "Outreach drafted", "Awaiting response", "Responded", "Conversation active", "Follow-up due"];
    if (!movable.includes(current)) return current;
    if (activity.direction === "sent" && activity.replyNeeded !== false) return "Awaiting response";
    if (["reply", "received"].includes(activity.direction) && current !== "Conversation active") return "Responded";
    if (activity.direction === "other" && activity.twoWay) return "Conversation active";
    return current;
  }

  return { STATUSES, QUIET_STATUSES, DIRECTIONS, DEFAULT_SETTINGS, GROUPS, isDate, addDays, daysBetween,
    localDate, niceDate, unanswered, nextFollowUp, assess, matchReplies, replyTime, replyTimeText, responsiveness, suggestStatus };
});
