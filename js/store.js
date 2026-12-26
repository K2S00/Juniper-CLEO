"use strict";
/* JUNIPER STORE
   The only place that reads or writes saved data. Five separate areas:
   profile, settings, suggestions, records, connections. Every record has an owner. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.JuniperStore = api;
})(typeof self !== "undefined" ? self : this, function () {
  const SCHEMA = 3;
  const LEGACY_KEY = "cleo.workspace.v2";
  const MAIN_KEY = "juniper.workspace.v3";
  const RECORDS = ["contacts", "companies", "applications", "outreach", "followUps"];
  const PROFILE = {
    name: "", preferredName: "", photo: "", location: "", bio: "", careerHistory: "", education: "",
    certifications: "", skills: "", strengths: "", interests: "", industries: "", targetRoles: "",
    careerGoals: "", salaryMinimum: "", salaryTarget: "", workArrangement: "Flexible", commute: "",
    schedule: "", exclusions: "", dealbreakers: "", writingStyle: "", communicationStyle: "",
    personalInterests: "", additionalNotes: "", resumeNotes: "", discoveryEnabled: false,
    memoryEnabled: true, completedQuestions: [], completedSections: [], discoveryAnswers: {}
  };
  /* Every picture type is kept. A picture shown this way can never run code. */
  const isPhoto = v => /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(v || "");
  const copy = v => JSON.parse(JSON.stringify(v));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const newId = () => typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID()
    : Date.now() + "-" + Math.random().toString(36).slice(2);

  function empty() {
    const d = { user: { id: newId() }, profile: copy(PROFILE), settings: {}, suggestions: [], connections: [], conflicts: [], moved: null, revision: 0 };
    RECORDS.forEach(k => { d[k] = []; });
    return d;
  }

  /* Older conversations had one status. It becomes a direction, and nothing is thrown away. */
  function upgradeOutreach(o) {
    if (o.direction) return o;
    const direction = { sent: "sent", replied: "reply", received: "received", completed: "other" }[String(o.status || "").toLowerCase()]
      || (o.status === "drafted" ? "draft" : "other");
    return { ...o, direction };
  }

  /* The follow-up on Today and the one on its conversation are the same reminder. A date is not required. */
  const wantsFollowUp = o => !!o.followUpDate || o.status === "Follow-up needed";
  function syncFollowUp(d, o) {
    let f = d.followUps.find(x => x.outreachId === o.id);
    if (!wantsFollowUp(o)) { if (f && f.status === "Open") f.status = "Skipped"; return; }
    if (!f) d.followUps.push(f = { id: "f-" + o.id, ownerId: o.ownerId || d.user.id, outreachId: o.id });
    Object.assign(f, { contactId: o.contactId || "", due: o.followUpDate || "", action: o.subject ? "Follow up: " + o.subject : "Follow up",
      status: String(o.status).toLowerCase() === "completed" ? "Done" : "Open" });
  }

  function normalize(raw) {
    const d = empty();
    const src = raw || {};
    if (src.user && src.user.id) d.user = { ...src.user };
    d.profile = { ...d.profile, ...(src.profile || {}) };
    ["completedQuestions", "completedSections"].forEach(k => { if (!Array.isArray(d.profile[k])) d.profile[k] = []; });
    if (!d.profile.discoveryAnswers || typeof d.profile.discoveryAnswers !== "object") d.profile.discoveryAnswers = {};
    d.settings = { ...(src.settings || {}) };
    d.moved = src.moved && typeof src.moved === "object" ? copy(src.moved) : null;
    ["suggestions", "connections", "conflicts"].forEach(k => { d[k] = Array.isArray(src[k]) ? copy(src[k]) : []; });
    d.revision = Number(src.revision) || 0;
    const records = src.records || src;
    RECORDS.forEach(k => {
      d[k] = (Array.isArray(records[k]) ? records[k] : []).filter(r => r && typeof r === "object")
        .map(r => ({ ...r, id: r.id || newId(), ownerId: r.ownerId || d.user.id }));
    });
    d.contacts.forEach(c => {
      const ids = Array.isArray(c.companyIds) ? c.companyIds : [];
      c.companyIds = [...new Set([...ids, c.companyId].filter(Boolean))];
    });
    d.outreach = d.outreach.map(upgradeOutreach);
    d.outreach.forEach(o => { if (wantsFollowUp(o) && !d.followUps.some(f => f.outreachId === o.id)) syncFollowUp(d, o); });
    return d;
  }

  function pack(d) {
    const records = {};
    RECORDS.forEach(k => { records[k] = d[k].map(r => ({ ...r, ownerId: r.ownerId || d.user.id })); });
    return { schema: SCHEMA, revision: d.revision, savedAt: new Date().toISOString(), user: d.user,
      profile: d.profile, settings: d.settings, suggestions: d.suggestions, connections: d.connections,
      conflicts: d.conflicts || [], moved: d.moved || null, records };
  }

  const plain = v => !!v && typeof v === "object" && !Array.isArray(v);
  /* Combines different details. When both sides changed the same one, the saved value stays and "clash" records both. */
  function mergeFields(base, mine, theirs, clash) {
    const b = base || {}, out = { ...theirs };
    new Set([...Object.keys(b), ...Object.keys(mine)]).forEach(k => {
      if (same(b[k], mine[k]) || same(mine[k], theirs[k])) return;
      if (same(b[k], theirs[k])) { if (mine[k] === undefined) delete out[k]; else out[k] = mine[k]; return; }
      if (Array.isArray(mine[k]) && Array.isArray(theirs[k])) {
        const was = Array.isArray(b[k]) ? b[k] : [], has = (list, v) => list.some(x => same(x, v));
        out[k] = [...theirs[k].filter(v => !has(was, v) || has(mine[k], v)), ...mine[k].filter(v => !has(was, v) && !has(theirs[k], v))];
      } else if (plain(mine[k]) && plain(theirs[k])) out[k] = mergeFields(b[k], mine[k], theirs[k], () => {});
      else clash(k);
    });
    return out;
  }
  const by = list => new Map(list.map(r => [r.id, r]));
  /* A deletion on one side must not take away a record the other side is still using. */
  function keepUsed(base, gone, side) {
    const used = { contacts: new Set(), companies: new Set() };
    ["contacts", "applications", "outreach", "followUps"].forEach(k => {
      const was = by(base[k]);
      side[k].filter(r => !same(was.get(r.id), r)).forEach(r => {
        const old = was.get(r.id) || {};
        if (r.contactId) used.contacts.add(r.contactId);
        if (r.companyId && r.companyId !== old.companyId) used.companies.add(r.companyId);
        (r.companyIds || []).filter(x => !(old.companyIds || []).includes(x)).forEach(x => used.companies.add(x));
      });
    });
    const back = {};
    ["contacts", "companies"].forEach(k => {
      const was = by(base[k]), left = by(gone[k]), other = by(side[k]);
      back[k] = new Set([...was.keys()].filter(id => !left.has(id) && other.has(id) && (used[k].has(id) || !same(was.get(id), other.get(id)))));
    });
    if (!back.contacts.size && !back.companies.size) return gone;
    const out = { ...gone };
    ["contacts", "applications", "outreach", "followUps"].forEach(k => {
      const was = by(base[k]);
      out[k] = gone[k].map(r => {
        const old = was.get(r.id), next = { ...r };
        if (!old) return r;
        if (back.contacts.has(old.contactId) && r.contactId !== old.contactId) {
          next.contactId = old.contactId; delete next.contactName;
          if (k === "followUps") next.status = old.status;
        }
        if (back.companies.has(old.companyId) && r.companyId !== old.companyId) next.companyId = old.companyId;
        if (old.companyIds) next.companyIds = [...new Set([...(r.companyIds || []), ...old.companyIds.filter(x => back.companies.has(x))])];
        return next;
      });
    });
    out.revived = back;
    return out;
  }
  function mergeList(area, base, mine, theirs, note, revived) {
    const b = by(base), m = by(mine), out = [];
    theirs.forEach(t => {
      if (b.has(t.id) && !m.has(t.id)) {
        if (same(b.get(t.id), t) && !revived.mine.has(t.id)) return;
        out.push(t); note({ area, recordId: t.id, kind: "deletedSecond" }); return;
      }
      if (!m.has(t.id)) { out.push(t); return; }
      const mineNow = m.get(t.id), first = {}, second = {};
      out.push(mergeFields(b.get(t.id), mineNow, t, k => { first[k] = t[k]; second[k] = mineNow[k]; }));
      if (Object.keys(first).some(k => k !== "order")) note({ area, recordId: t.id, kind: "fields", first, second });
      m.delete(t.id);
    });
    m.forEach((r, id) => {
      if (theirs.some(t => t.id === id)) return;
      if (b.has(id)) {
        if (same(b.get(id), r) && !revived.theirs.has(id)) return;
        note({ area, recordId: id, kind: "deletedFirst" });
      }
      out.push(r);
    });
    return out;
  }
  /* Keeps the changes from two open windows. Nothing is overwritten: real disagreements wait in "conflicts" for an answer. */
  function merge(base, mine, theirs, from = "window") {
    const saved = normalize(theirs), found = [], none = { contacts: new Set(), companies: new Set() };
    const me = keepUsed(base, mine, saved), out = { ...keepUsed(base, saved, mine) };
    const back = { mine: me.revived || none, theirs: out.revived || none };
    delete out.revived;
    const note = c => found.push({ id: newId(), at: new Date().toISOString(), from, ...c });
    const single = area => {
      const first = {}, second = {};
      out[area] = mergeFields(base[area], me[area], out[area], k => { first[k] = saved[area][k]; second[k] = me[area][k]; });
      if (Object.keys(first).length) note({ area, recordId: "main", kind: "fields", first, second });
    };
    single("profile"); single("settings");
    RECORDS.forEach(k => { out[k] = mergeList(k, base[k], me[k], out[k], note, { mine: back.mine[k] || new Set(), theirs: back.theirs[k] || new Set() }); });
    const quiet = { mine: new Set(), theirs: new Set() };
    ["suggestions", "connections", "conflicts"].forEach(k => { out[k] = mergeList(k, base[k] || [], me[k] || [], out[k] || [], () => {}, quiet); });
    if (!same(base.moved, me.moved)) out.moved = me.moved;
    /* One question is enough when a conversation and its own reminder both disagree. */
    const asked = new Set(found.filter(c => c.area === "outreach").map(c => c.recordId));
    const reminders = by(out.followUps);
    out.conflicts = [...out.conflicts, ...found.filter(c => c.area !== "followUps" || !asked.has(reminders.get(c.recordId)?.outreachId))];
    return out;
  }
  /* "first" is what was already saved. "second" came later. "both" joins two notes. Deletions are "keep" or "delete". */
  function resolveConflict(d, id, pick) {
    const c = d.conflicts.find(x => x.id === id);
    if (!c) return null;
    d.conflicts = d.conflicts.filter(x => x.id !== id);
    const target = c.recordId === "main" ? d[c.area] : (d[c.area] || []).find(r => r.id === c.recordId);
    if (target && c.kind === "fields" && pick !== "first") {
      Object.keys(c.second).forEach(k => {
        if (pick === "both") target[k] = [c.first[k], c.second[k]].filter(Boolean).join("\n\n");
        else if (c.second[k] === undefined) delete target[k];
        else target[k] = c.second[k];
      });
      if (c.area === "outreach") {
        if ("status" in c.second && !("direction" in c.second)) { delete target.direction; Object.assign(target, upgradeOutreach(target)); }
        if ("status" in c.second || "followUpDate" in c.second) syncFollowUp(d, target);
      }
    }
    return { ...c, remove: c.kind !== "fields" && pick === "delete" };
  }

  /* A short mark for every detail in the earlier Juniper copy, so later changes to it can be found. */
  const mark = v => {
    const t = JSON.stringify(v) || ""; let a = 2166136261, b = 5381;
    for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  };
  const OLD_AREAS = ["contacts", "companies", "applications", "outreach"];
  const oldFields = r => Object.fromEntries(Object.entries(r).filter(([k]) => !["ownerId", "direction"].includes(k)));
  const marks = r => Object.fromEntries(Object.entries(oldFields(r)).map(([k, v]) => [k, mark(v)]));
  function fingerprint(text) {
    const d = normalize(JSON.parse(text)), out = { text: mark(text), profile: marks(d.profile) };
    OLD_AREAS.forEach(k => { out[k] = Object.fromEntries(d[k].map(r => [r.id, marks(r)])); });
    return out;
  }
  function compareOld(d, text) {
    const seen = d.moved;
    if (!seen || !text || mark(text) === seen.text) return null;
    const old = normalize(JSON.parse(text)), found = { added: [], changed: [], removed: [], profile: [] };
    found.profile = Object.entries(marks(old.profile)).filter(([k, m]) => m !== (seen.profile || {})[k]).map(([k]) => k);
    OLD_AREAS.forEach(k => {
      const was = seen[k] || {}, now = by(old[k]);
      now.forEach((r, id) => {
        if (!was[id]) { found.added.push({ area: k, id }); return; }
        if (Object.entries(marks(r)).some(([f, m]) => m !== was[id][f])) found.changed.push({ area: k, id });
      });
      Object.keys(was).filter(id => !now.has(id) && d[k].some(r => r.id === id)).forEach(id => found.removed.push({ area: k, id }));
    });
    found.total = found.added.length + found.changed.length + found.removed.length + (found.profile.length ? 1 : 0);
    return { old, found };
  }
  /* Uses the marks to tell which side changed each detail, then combines them like two open windows. */
  function bringOld(d, text) {
    const seen = d.moved, { old, found } = compareOld(d, text);
    const rebuild = (current, older, was) => {
      const base = { ...current }, mine = { ...current };
      Object.entries(oldFields(older)).forEach(([k, v]) => {
        mine[k] = v;
        base[k] = mark(v) === was[k] ? v : mark(current[k]) === was[k] ? current[k] : undefined;
      });
      return { base, mine };
    };
    const base = copy(d), mine = copy(d);
    const profile = rebuild(d.profile, old.profile, seen.profile || {});
    base.profile = profile.base; mine.profile = profile.mine;
    OLD_AREAS.forEach(k => {
      const touched = new Set(found.changed.filter(x => x.area === k).map(x => x.id));
      old[k].forEach(r => {
        const was = (seen[k] || {})[r.id], at = d[k].findIndex(x => x.id === r.id);
        if (!was) { if (at < 0) mine[k].push({ ...r, ownerId: d.user.id }); return; }
        if (!touched.has(r.id)) return;
        if (at < 0) { base[k].push({ id: r.id }); mine[k].push({ ...r, ownerId: d.user.id }); return; }
        const made = rebuild(d[k][at], r, was);
        if (k === "outreach" && made.mine.status !== made.base.status) { delete made.mine.direction; made.mine = upgradeOutreach(made.mine); }
        base[k][at] = made.base; mine[k][at] = made.mine;
      });
    });
    const out = merge(base, mine, pack(d), "older");
    found.removed.forEach(x => out.conflicts.push({ id: newId(), at: new Date().toISOString(), from: "older", area: x.area, recordId: x.id, kind: "deletedSecond" }));
    [...found.added, ...found.changed].filter(x => x.area === "outreach").forEach(x => {
      const o = out.outreach.find(r => r.id === x.id), before = d.outreach.find(r => r.id === x.id);
      if (o && (!before || before.followUpDate !== o.followUpDate || before.status !== o.status || before.subject !== o.subject)) syncFollowUp(out, o);
    });
    out.moved = fingerprint(text);
    return out;
  }

  function open(storage, key = MAIN_KEY, options = {}) {
    let base = null, blocked = false;
    const readKey = k => { const text = storage.getItem(k); if (!text) return null; const v = JSON.parse(text);
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Saved data has an unexpected shape"); return v; };

    function load() {
      let raw = null, badKey = "", older = false;
      try { raw = readKey(key); } catch (e) { badKey = key; }
      if (!raw && !badKey && options.legacyKey) { try { raw = readKey(options.legacyKey); older = !!raw; } catch (e) { badKey = options.legacyKey; } }
      if (badKey) { blocked = true; base = empty(); return { data: copy(base), problem: { key: badKey, text: storage.getItem(badKey) } }; }
      blocked = false;
      base = normalize(raw);
      if (older) base.moved = fingerprint(storage.getItem(options.legacyKey));
      return { data: copy(base), problem: null, older };
    }

    /* Returns { ok, data } and never changes what is saved unless the whole save succeeds. */
    function save(data) {
      if (blocked) return { ok: false, reason: "unreadable", data: copy(base) };
      let next = data, asked = 0;
      try {
        const current = readKey(key);
        if (current && (Number(current.revision) || 0) !== base.revision) {
          next = merge(base, data, current);
          asked = next.conflicts.filter(c => !data.conflicts.some(x => x.id === c.id) && !(current.conflicts || []).some(x => x.id === c.id)).length;
        }
        next.revision = Math.max(base.revision, current ? Number(current.revision) || 0 : 0) + 1;
        storage.setItem(key, JSON.stringify(pack(next)));
      } catch (e) { return { ok: false, reason: "storage", data: copy(base) }; }
      base = normalize(pack(next));
      return { ok: true, data: copy(base), asked };
    }

    /* Changes made in an older Juniper window after the move. The older copy itself is only ever read. */
    const oldText = () => (options.legacyKey && storage.getItem(options.legacyKey)) || "";
    function olderChanges(data) {
      try { return compareOld(data, oldText())?.found || null; } catch (e) { return null; }
    }
    const bringOlder = data => bringOld(data, oldText());
    const skipOlder = data => ({ ...data, moved: fingerprint(oldText()) });
    const olderHasPhoto = value => !!value && oldText().includes(value);

    const backup = data => JSON.stringify({ app: "Juniper", kind: "backup", ...pack(data), moved: undefined }, null, 2);

    function inspectBackup(text) {
      let v;
      try { v = JSON.parse(text); } catch (e) { return { ok: false, error: "This file could not be read." }; }
      const records = v && (v.records || v);
      if (!v || typeof v !== "object" || !records || !RECORDS.some(k => Array.isArray(records[k])))
        return { ok: false, error: "This is not a Juniper backup." };
      if (Number(v.schema) > SCHEMA) return { ok: false, error: "This backup was made by a newer version of Juniper." };
      const data = normalize(v);
      return { ok: true, data, counts: Object.fromEntries(RECORDS.map(k => [k, data[k].length])), savedAt: v.savedAt || "" };
    }

    /* Saves a copy of what is there now before replacing it. */
    function restore(data) {
      try {
        const now = storage.getItem(key) || (options.legacyKey && storage.getItem(options.legacyKey));
        if (now) storage.setItem(key + ".before-restore", now);
        const current = (() => { try { return readKey(key); } catch (e) { return null; } })();
        const next = normalize(pack(data));
        next.revision = (current ? Number(current.revision) || 0 : 0) + 1;
        next.moved = (current && current.moved) || null;
        if (!next.moved && oldText()) { try { next.moved = fingerprint(oldText()); } catch (e) { next.moved = null; } }
        storage.setItem(key, JSON.stringify(pack(next)));
      } catch (e) { return { ok: false }; }
      return { ok: true, data: load().data };
    }
    return { key, load, save, backup, inspectBackup, restore, olderChanges, bringOlder, skipOlder, olderHasPhoto };
  }

  /* AI suggestions stay apart from facts until the user accepts them. */
  function addSuggestion(d, s) {
    if (!s.reason || !s.source || !s.confidence) throw new Error("A suggestion needs a reason, a source and a confidence");
    const repeat = d.suggestions.some(x => x.area === s.area && x.field === s.field && same(x.value, s.value));
    if (repeat) return null;
    const item = { ...s, id: newId(), ownerId: d.user.id, status: "waiting", createdAt: new Date().toISOString() };
    d.suggestions.push(item);
    return item;
  }
  function decideSuggestion(d, id, accept, corrected) {
    const s = d.suggestions.find(x => x.id === id);
    if (!s || s.status !== "waiting") return false;
    s.status = accept ? "accepted" : "rejected";
    s.decidedAt = new Date().toISOString();
    if (accept && s.area === "profile" && Object.prototype.hasOwnProperty.call(PROFILE, s.field))
      d.profile[s.field] = corrected !== undefined ? corrected : s.value;
    return true;
  }

  return { SCHEMA, LEGACY_KEY, MAIN_KEY, RECORDS, empty, normalize, pack, merge, open, newId, upgradeOutreach, isPhoto, wantsFollowUp, syncFollowUp, resolveConflict, addSuggestion, decideSuggestion };
});
