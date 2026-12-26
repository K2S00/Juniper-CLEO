"use strict";
/* QUICK ENTRY: reads one plain sentence into a draft. The user always reviews and can change it. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JuniperQuickEntry = api;
})(typeof self !== "undefined" ? self : this, function () {
  const NAME = "[A-Z0-9][\\w&.'’-]*(?:\\s+(?:of\\s+|&\\s+)?[A-Z][\\w&.'’-]*)*";
  const NOT_NAMES = /^(I|Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)(day)?$|^(January|February|March|April|May|June|July|August|September|October|November|December)\b/;
  const STOP = "(?=\\s+(?:at|with|to|from|today|yesterday|on|through|and|but|because|this|last)\\b|[,.!?;]|$)";
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const tidy = v => String(v || "").replace(/[.'’]+$/, "").trim();
  const holds = (text, name) => name && new RegExp("(^|[^\\w])" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w])", "i").test(text);

  function parse(text, today, known, R) {
    const lower = text.toLowerCase();
    const longest = list => (list || []).filter(x => holds(text, x.name)).sort((a, b) => b.name.length - a.name.length)[0] || null;
    const contact = longest(known && known.contacts);
    const company = longest(known && known.companies);

    let event = "Career update", direction = "other", type = "Other";
    if (/\bapplied\b|\bsubmitted (my|an|the) application\b/.test(lower)) event = "Job application";
    else if (/\binterview/.test(lower)) event = "Interview";
    else if (/\bemail|\blinkedin\b|\bmessaged?\b|\breplied\b|\bwrote back\b|\bheard back\b|\breached out\b/.test(lower)) event = "Outreach";
    else if (/\bmeeting\b|\bmet\b|\bcoffee\b|\bspoke\b|\bcalled\b|\btalked\b/.test(lower)) event = "Conversation";
    if (event === "Outreach") {
      type = /linkedin/.test(lower) ? "LinkedIn" : "Email";
      if (/\b(emailed|messaged|contacted) me\b|\breached out to me\b/.test(lower)) direction = "received";
      else if (/\bi (replied|responded|wrote back)\b/.test(lower)) direction = "sent";
      else if (/\b(replied|wrote back|heard back|responded|got back to me)\b/.test(lower)) direction = "reply";
      else if (/\b(emailed|messaged|sent|reached out to|wrote to)\b/.test(lower)) direction = "sent";
    } else if (event === "Conversation") type = /\bcalled\b|\bspoke\b|\btalked\b|\bphone\b/.test(lower) ? "Call" : "Meeting";

    let companyName = company ? company.name : "";
    if (!companyName) {
      const tries = ["applied\\s+(?:to|at|with)", "interview(?:ed|ing)?\\s+(?:with|at)", "company\\s*[:=]", "at", "from", "with", "to"];
      for (const lead of tries) {
        const found = [...text.matchAll(new RegExp("(?:^|\\s)(?:" + lead.replace(/^[a-z]/, c => "[" + c.toUpperCase() + c + "]") + ")\\s+(?:the\\s+)?(" + NAME + ")", "g"))]
          .map(m => tidy(m[1])).find(n => n && !NOT_NAMES.test(n) && !/^\d+$/.test(n) && !(contact && contact.name.toLowerCase().includes(n.toLowerCase())));
        if (found) { companyName = found; break; }
      }
    }
    let role = "";
    if (event === "Job application" || event === "Interview") {
      const m = text.match(new RegExp("\\bfor\\s+(?:the\\s+|an?\\s+)?(.{2,60}?)(?:\\s+(?:position|role|job|opening))?" + STOP, "i")) ||
        text.match(new RegExp("\\b(?:position|role|job|opening)\\s+(?:of|as)\\s+(?:an?\\s+)?(.{2,60}?)" + STOP, "i")) ||
        text.match(/\b(?:the|an?)\s+([^,.!?]{2,50}?)\s+(?:position|role|job|opening)\b/i);
      role = m ? tidy(m[1]) : "";
      if (role && companyName && role.toLowerCase() === companyName.toLowerCase()) role = "";
    }
    let date = today;
    const ago = lower.match(/\b(\d{1,2}) days? ago\b/);
    const named = lower.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})\b/);
    if (/\byesterday\b/.test(lower)) date = R.addDays(today, -1);
    else if (ago) date = R.addDays(today, -Number(ago[1]));
    else if (named && Number(named[2]) >= 1 && Number(named[2]) <= 31) {
      const make = y => `${y}-${String(MONTHS.indexOf(named[1]) + 1).padStart(2, "0")}-${named[2].padStart(2, "0")}`;
      const year = Number(today.slice(0, 4));
      date = make(year) > today ? make(year - 1) : make(year);
    }
    return { originalText: text, contactId: contact ? contact.id : "", companyName, role, date, event, direction, type, summary: text };
  }
  return { parse };
});
