/* Attacks the private server with made-up people and throwaway keys. Run: cd server && npm install && npm test */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const here = new URL("..", import.meta.url), require = createRequire(import.meta.url);
let Miniflare; try { ({ Miniflare } = await import("miniflare")); } catch { /* not installed */ }
const run = Miniflare ? test : test.skip;
const Store = require("../../js/store.js"), Samples = require("../../js/sample.js"), Rules = require("../../js/rules.js");
const TEAM = "https://team.example", AUD = "aud-juniper", SITE = "https://juniper.example", b64 = v => Buffer.from(v).toString("base64url");
const algo = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };
const real = await crypto.subtle.generateKey(algo, true, ["sign", "verify"]), fake = await crypto.subtle.generateKey(algo, true, ["sign", "verify"]);
const publicKey = await crypto.subtle.exportKey("jwk", real.publicKey);
async function token(email, change = {}, { key = real, head = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64(JSON.stringify({ alg: "RS256", kid: "k1", ...head })) + "." + b64(JSON.stringify({ iss: TEAM, aud: [AUD], email, exp: now + 600, iat: now, ...change }));
  return body + "." + b64(await crypto.subtle.sign(algo.name, key.privateKey, Buffer.from(body)));
}
const make = bindings => new Miniflare({ modules: true, script: readFileSync(new URL("worker.js", here), "utf8"), compatibilityDate: "2025-01-01",
  d1Databases: { DB: "test" }, bindings, serviceBindings: { ASSETS: () => new Response("<h1>Juniper</h1>", { headers: { "Content-Type": "text/html" } }) },
  outboundService: r => new URL(r.url).href === TEAM + "/cdn-cgi/access/certs" ? Response.json({ keys: [{ ...publicKey, kid: "k1" }] }) : new Response("", { status: 500 }) });
const CONFIG = { TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, ALLOWED_EMAILS: "dana@example.com, Marcus@example.com" };
let mf, dana, marcus;
const call = (path, jwt, init = {}, server = mf) => server.dispatchFetch(SITE + path, { ...init, headers: { ...(jwt ? { "Cf-Access-Jwt-Assertion": jwt } : {}), ...(init.headers || {}) } });
const save = (jwt, body, headers = {}) => call("/api/workspace", jwt, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { Origin: SITE, "X-Juniper": "1", "Content-Type": "application/json", ...headers } });
const load = async jwt => (await call("/api/workspace", jwt)).json();
before(async () => {
  if (!Miniflare) return;
  mf = make(CONFIG); const db = await mf.getD1Database("DB");
  for (const s of readFileSync(new URL("schema.sql", here), "utf8").replace(/^--.*$/gm, "").split(";").map(s => s.trim()).filter(Boolean)) await db.prepare(s).run();
  dana = await token("dana@example.com"); marcus = await token("marcus@example.com");
});
after(() => mf?.dispose());

run("without a valid sign-in, nothing opens: no page, no code, no data", async () => {
  const now = Math.floor(Date.now() / 1000), good = dana.split(".");
  const attacks = { none: "", junk: "a.b.c", "wrong key": await token("dana@example.com", {}, { key: fake }), "unknown key id": await token("dana@example.com", {}, { head: { kid: "x" } }),
    "no signature": b64(JSON.stringify({ alg: "none", kid: "k1" })) + "." + good[1] + ".", "weak method": await token("dana@example.com", {}, { head: { alg: "HS256" } }),
    "edited email": good[0] + "." + b64(JSON.stringify({ iss: TEAM, aud: [AUD], email: "marcus@example.com", exp: now + 600 })) + "." + good[2],
    expired: await token("dana@example.com", { exp: now - 1 }), "no expiry": await token("dana@example.com", { exp: undefined }), "not valid yet": await token("dana@example.com", { nbf: now + 900 }),
    "another app": await token("dana@example.com", { aud: ["other"] }), "another team": await token("dana@example.com", { iss: "https://evil.example" }),
    "not on the list": await token("stranger@example.com"), "similar email": await token("dana@example.com.evil.example"), "no email": await token(undefined) };
  for (const [name, jwt] of Object.entries(attacks)) for (const path of ["/", "/js/app.js", "/api/workspace"]) {
    const r = await call(path, jwt), text = await r.text(); assert.equal(r.status, 403, name + path); assert.doesNotMatch(text, /Juniper<|revision/, name);
  }
});
run("an email header alone is ignored", async () => assert.equal((await call("/api/workspace", "", { headers: { "Cf-Access-Authenticated-User-Email": "dana@example.com" } })).status, 403));
run("missing settings close the door instead of opening it", async () => {
  for (const k of Object.keys(CONFIG)) { const s = make({ ...CONFIG, [k]: "" }); try { assert.equal((await call("/", dana, {}, s)).status, 403, k); } finally { await s.dispose(); } }
});
run("a valid sign-in opens the page with safety headers", async () => {
  const r = await call("/", dana); assert.equal(r.status, 200); assert.equal(r.headers.get("cache-control"), "no-store"); assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/); assert.match(r.headers.get("x-robots-tag"), /noindex/);
});
run("one person can never read, change or delete another person's records", async () => {
  const a = await load(dana), b = await load(marcus); assert.notEqual(a.user.id, b.user.id);
  await save(dana, { baseRevision: 0, upserts: [{ area: "contacts", id: "c1", body: { name: "Private to Dana" } }] });
  assert.equal((await load(marcus)).records.contacts.length, 0);
  await save(marcus, { baseRevision: 0, upserts: [{ area: "contacts", id: "c1", body: { name: "Overwritten", ownerId: a.user.id } }] });
  await save(marcus, { baseRevision: 1, removes: [{ area: "contacts", id: "c1" }] });
  const after = await load(dana); assert.equal(after.records.contacts[0].name, "Private to Dana"); assert.equal(after.records.contacts[0].ownerId, a.user.id); assert.equal((await load(marcus)).records.contacts.length, 0);
});
run("another website cannot save through a signed-in browser", async () => {
  const body = { baseRevision: 1, upserts: [{ area: "contacts", id: "x", body: { name: "x" } }] };
  for (const h of [{ Origin: "https://evil.example" }, { Origin: "null" }, { "X-Juniper": "" }, { "Content-Type": "text/plain" }]) assert.equal((await save(dana, body, h)).status, 403, JSON.stringify(h));
  assert.equal((await call("/api/workspace", dana, { method: "DELETE" })).status, 405);
});
run("bad or oversized saves change nothing", async () => {
  const before = await load(dana), one = x => ({ baseRevision: before.revision, upserts: [x] });
  const bad = ["{broken", "null", {}, { baseRevision: -1 }, one({ area: "users", id: "1", body: {} }), one({ area: "contacts", id: "", body: {} }), one({ area: "contacts", id: "1", body: [] }), one({ area: "profile", id: "other", body: {} }),
    { baseRevision: before.revision, upserts: [{ area: "contacts", id: "ok", body: { a: 1 } }, { area: "nope", id: "1", body: {} }] }, one({ area: "contacts", id: "big", body: { n: "x".repeat(300001) } })];
  for (const b of bad) assert.equal((await save(dana, b)).status, 400, JSON.stringify(b).slice(0, 60));
  assert.equal((await save(dana, "x".repeat(1500001))).status, 413); assert.deepEqual(await load(dana), before);
});
run("database trick text is stored as plain text", async () => {
  const id = "x'); DROP TABLE records;--", d = await load(dana);
  assert.equal((await save(dana, { baseRevision: d.revision, upserts: [{ area: "contacts", id, body: { name: "' OR 1=1 --" } }] })).status, 200);
  const e = await load(dana); assert.equal(e.records.contacts.find(c => c.id === id).name, "' OR 1=1 --"); await save(dana, { baseRevision: e.revision, removes: [{ area: "contacts", id }] });
});
run("phone and computer saving at once: one wins, the other is told and merges", async () => {
  const d = await load(dana), one = n => save(dana, { baseRevision: d.revision, upserts: [{ area: "companies", id: n, body: { name: n } }] });
  const both = await Promise.all([one("phone"), one("computer")]); assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
  const lost = await both.find(r => r.status === 409).json(); assert.equal(lost.current.records.companies.length, 1); assert.equal((await load(dana)).records.companies.length, 1);
});
run("a full workspace the size of the import saves in one step and comes back exactly", async () => {
  const s = Store.normalize(Samples.build("teacher", "2027-01-01", Rules)), upserts = [{ area: "profile", id: "main", body: s.profile }, { area: "settings", id: "main", body: s.settings }];
  for (const k of Store.RECORDS) s[k].forEach(r => upserts.push({ area: k, id: r.id, body: r }));
  for (let i = 0; i < 350; i++) upserts.push({ area: "outreach", id: "extra" + i, body: { date: "2026-12-01", notes: "note ".repeat(40) } });
  const m = await load(marcus); assert.equal((await save(marcus, { baseRevision: m.revision, upserts })).status, 200);
  const back = Store.normalize(await load(marcus)); assert.equal(back.outreach.length, s.outreach.length + 350); assert.deepEqual(back.profile, s.profile);
  const same = (a, b) => assert.deepEqual([...a].sort((x, y) => x.id < y.id ? -1 : 1).map(({ ownerId, ...r }) => r), [...b].sort((x, y) => x.id < y.id ? -1 : 1).map(({ ownerId, ...r }) => r));
  for (const k of ["contacts", "companies", "applications", "followUps"]) same(back[k], s[k]);
});
run("backup from the server restores into an empty account", async () => {
  const keep = {}, storage = { getItem: k => keep[k] ?? null, setItem: (k, v) => { keep[k] = v; } }, o = Store.open(storage); o.load();
  const from = Store.normalize(await load(marcus)), seen = o.inspectBackup(o.backup(from)); assert.ok(seen.ok);
  const d = await load(dana), upserts = [], removes = []; for (const k of Store.RECORDS) { d.records[k].forEach(r => removes.push({ area: k, id: r.id })); }
  await save(dana, { baseRevision: d.revision, removes }); for (const k of Store.RECORDS) seen.data[k].forEach(r => upserts.push({ area: k, id: r.id, body: r }));
  assert.equal((await save(dana, { baseRevision: d.revision + 1, upserts })).status, 200);
  const back = await load(dana); for (const k of Store.RECORDS) { assert.equal(back.records[k].length, from[k].length, k); assert.ok(back.records[k].every(r => r.ownerId === back.user.id)); }
});
run("no secrets or account details in the server code", () => {
  const text = ["worker.js", "schema.sql", "package.json"].map(f => readFileSync(new URL(f, here), "utf8")).join("\n");
  assert.doesNotMatch(text, /cloudflareaccess\.com|gmail\.com|[0-9a-f]{32}|BEGIN|api[_-]?token/i);
});
