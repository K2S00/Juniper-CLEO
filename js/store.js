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
  const copy = v => JSON.parse(JSON.stringify(v));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const newId = () => typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID()
    : Date.now() + "-" + Math.random().toString(36).slice(2);

  function empty() {
    const d = { user: { id: newId() }, profile: copy(PROFILE), settings: {}, suggestions: [], connections: [], revision: 0 };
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

  function normalize(raw) {
    const d = empty();
    const src = raw || {};
    if (src.user && src.user.id) d.user = { ...src.user };
    d.profile = { ...d.profile, ...(src.profile || {}) };
    ["completedQuestions", "completedSections"].forEach(k => { if (!Array.isArray(d.profile[k])) d.profile[k] = []; });
    if (!d.profile.discoveryAnswers || typeof d.profile.discoveryAnswers !== "object") d.profile.discoveryAnswers = {};
    d.settings = { ...(src.settings || {}) };
    ["suggestions", "connections"].forEach(k => { d[k] = Array.isArray(src[k]) ? copy(src[k]) : []; });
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
    d.outreach.forEach(o => {
      if (o.followUpDate && !d.followUps.some(f => f.outreachId === o.id)) {
        d.followUps.push({ id: "f-" + o.id, ownerId: o.ownerId, outreachId: o.id, contactId: o.contactId || "",
          due: o.followUpDate, action: o.subject ? "Follow up: " + o.subject : "Follow up",
          status: String(o.status).toLowerCase() === "completed" ? "Done" : "Open" });
      }
    });
    return d;
  }

  function pack(d) {
    const records = {};
    RECORDS.forEach(k => { records[k] = d[k].map(r => ({ ...r, ownerId: r.ownerId || d.user.id })); });
    return { schema: SCHEMA, revision: d.revision, savedAt: new Date().toISOString(), user: d.user,
      profile: d.profile, settings: d.settings, suggestions: d.suggestions, connections: d.connections, records };
  }

  function mergeFields(base, mine, theirs) {
    const out = { ...theirs };
    new Set([...Object.keys(base || {}), ...Object.keys(mine)]).forEach(k => {
      if (!same((base || {})[k], mine[k])) { if (mine[k] === undefined) delete out[k]; else out[k] = mine[k]; }
    });
    return out;
  }
  function mergeList(base, mine, theirs) {
    const by = list => new Map(list.map(r => [r.id, r]));
    const b = by(base), m = by(mine), out = [];
    theirs.forEach(t => {
      if (b.has(t.id) && !m.has(t.id)) return;
      out.push(m.has(t.id) ? mergeFields(b.get(t.id), m.get(t.id), t) : t);
      m.delete(t.id);
    });
    m.forEach((r, id) => { if (!b.has(id) || !same(b.get(id), r)) out.push(r); });
    return out;
  }
  /* Keeps the changes from two open tabs, instead of letting the last one win. */
  function merge(base, mine, theirs) {
    const out = normalize(theirs);
    out.profile = mergeFields(base.profile, mine.profile, out.profile);
    out.settings = mergeFields(base.settings, mine.settings, out.settings);
    [...RECORDS, "suggestions", "connections"].forEach(k => { out[k] = mergeList(base[k], mine[k], out[k]); });
    return out;
  }

  function open(storage, key = MAIN_KEY, options = {}) {
    let base = null, blocked = false;
    const readKey = k => { const text = storage.getItem(k); if (!text) return null; const v = JSON.parse(text);
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Saved data has an unexpected shape"); return v; };

    function load() {
      let raw = null, badKey = "";
      try { raw = readKey(key); } catch (e) { badKey = key; }
      if (!raw && !badKey && options.legacyKey) { try { raw = readKey(options.legacyKey); } catch (e) { badKey = options.legacyKey; } }
      if (badKey) { blocked = true; base = empty(); return { data: copy(base), problem: { key: badKey, text: storage.getItem(badKey) } }; }
      blocked = false;
      base = normalize(raw);
      return { data: copy(base), problem: null };
    }

    /* Returns { ok, data } and never changes what is saved unless the whole save succeeds. */
    function save(data) {
      if (blocked) return { ok: false, reason: "unreadable", data: copy(base) };
      let next = data;
      try {
        const current = readKey(key);
        if (current && (Number(current.revision) || 0) !== base.revision) next = merge(base, data, current);
        next.revision = Math.max(base.revision, current ? Number(current.revision) || 0 : 0) + 1;
        storage.setItem(key, JSON.stringify(pack(next)));
      } catch (e) { return { ok: false, reason: "storage", data: copy(base) }; }
      base = normalize(pack(next));
      return { ok: true, data: copy(base) };
    }

    const backup = data => JSON.stringify({ app: "Juniper", kind: "backup", ...pack(data) }, null, 2);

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
        storage.setItem(key, JSON.stringify(pack(next)));
      } catch (e) { return { ok: false }; }
      return { ok: true, data: load().data };
    }
    return { key, load, save, backup, inspectBackup, restore };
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

  return { SCHEMA, LEGACY_KEY, MAIN_KEY, RECORDS, empty, normalize, pack, merge, open, newId, upgradeOutreach, addSuggestion, decideSuggestion };
});
