/* JUNIPER PRIVATE SERVER
   Nothing is served, not even a page, until the sign-in is verified.
   The owner always comes from the verified sign-in, never from what the browser sends.
   Settings live in Cloudflare, not in this file: TEAM_DOMAIN, POLICY_AUD, ALLOWED_EMAILS. */
const LISTS = ["contacts", "companies", "applications", "outreach", "followUps", "suggestions", "connections"];
const SINGLES = ["profile", "settings"];
const MAX_REQUEST = 1_500_000, MAX_RECORD = 300_000, MAX_CHANGES = 5000;
const SAFE = {
  "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000", "X-Robots-Tag": "noindex, nofollow",
  "Permissions-Policy": "geolocation=(), payment=(), camera=(self), microphone=(self)",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...SAFE, "Content-Type": "application/json" } });
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const parse = s => JSON.parse(new TextDecoder().decode(bytes(s)));

let keyCache = { url: "", at: 0, keys: [] };
async function signingKey(url, kid) {
  const find = () => keyCache.url === url && keyCache.keys.find(k => k.kid === kid);
  const age = Date.now() - keyCache.at;
  /* Look again for an unknown key at most once every 30 seconds. */
  if (keyCache.url !== url || age > 3_600_000 || (!find() && age > 30_000)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error("keys unavailable");
    keyCache = { url, at: Date.now(), keys: (await r.json()).keys || [] };
  }
  return find() || null;
}

export async function verify(token, env, now = Date.now() / 1000) {
  if (!env.TEAM_DOMAIN || !env.POLICY_AUD || !env.ALLOWED_EMAILS) return null;
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const head = parse(parts[0]), claims = parse(parts[1]);
    if (head.alg !== "RS256" || !head.kid) return null;
    const jwk = await signingKey(env.TEAM_DOMAIN + "/cdn-cgi/access/certs", head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]))) return null;
    if (claims.iss !== env.TEAM_DOMAIN || ![].concat(claims.aud).includes(env.POLICY_AUD)) return null;
    if (typeof claims.exp !== "number" || claims.exp <= now || (claims.nbf && claims.nbf > now + 60)) return null;
    const email = String(claims.email || "").trim().toLowerCase();
    const allowed = env.ALLOWED_EMAILS.split(",").map(e => e.trim().toLowerCase()).filter(Boolean);
    return email && allowed.includes(email) ? { email } : null;
  } catch (e) { return null; }
}

async function ownerFor(db, email) {
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO users (email, id, created_at) VALUES (?1, ?2, ?3) ON CONFLICT(email) DO NOTHING").bind(email, id, new Date().toISOString()).run();
  const user = await db.prepare("SELECT id FROM users WHERE email = ?1").bind(email).first();
  await db.prepare("INSERT INTO workspaces (owner) VALUES (?1) ON CONFLICT(owner) DO NOTHING").bind(user.id).run();
  return user.id;
}

async function read(db, owner) {
  const [w, r] = await db.batch([
    db.prepare("SELECT revision FROM workspaces WHERE owner = ?1").bind(owner),
    db.prepare("SELECT area, id, body FROM records WHERE owner = ?1 ORDER BY area, id").bind(owner)]);
  const out = { schema: 3, revision: w.results[0].revision, user: { id: owner }, profile: {}, settings: {}, suggestions: [], connections: [],
    records: { contacts: [], companies: [], applications: [], outreach: [], followUps: [] } };
  for (const row of r.results) {
    const body = JSON.parse(row.body);
    if (SINGLES.includes(row.area)) out[row.area] = body;
    else (out.records[row.area] || out[row.area]).push({ ...body, id: row.id, ownerId: owner });
  }
  return out;
}

function checkChanges(input) {
  const bad = m => ({ error: m });
  if (!input || typeof input !== "object" || !Number.isInteger(input.baseRevision) || input.baseRevision < 0) return bad("baseRevision is missing");
  const upserts = input.upserts || [], removes = input.removes || [];
  if (!Array.isArray(upserts) || !Array.isArray(removes) || upserts.length + removes.length > MAX_CHANGES) return bad("Too many changes");
  const place = x => x && typeof x.id === "string" && x.id.length > 0 && x.id.length <= 100 && (LISTS.includes(x.area) || (SINGLES.includes(x.area) && x.id === "main"));
  if (![...upserts, ...removes].every(place)) return bad("Unknown record");
  const rows = [];
  for (const u of upserts) {
    if (!u.body || typeof u.body !== "object" || Array.isArray(u.body)) return bad("A record has no content");
    const { ownerId, ...body } = u.body;
    const text = JSON.stringify(body);
    if (text.length > MAX_RECORD) return bad("A record is too large");
    rows.push({ area: u.area, id: u.id, body: text });
  }
  return { rows, gone: removes.map(r => ({ area: r.area, id: r.id })) };
}

/* All of a save lands, or none of it. A save made from old data is refused, so it can be merged first. */
async function write(db, owner, base, { rows, gone }) {
  const writer = crypto.randomUUID();
  const mine = "EXISTS (SELECT 1 FROM workspaces WHERE owner = ?1 AND revision = ?2 + 1 AND writer = ?3)";
  const [claim] = await db.batch([
    db.prepare("UPDATE workspaces SET revision = revision + 1, writer = ?3 WHERE owner = ?1 AND revision = ?2").bind(owner, base, writer),
    db.prepare(`DELETE FROM records WHERE owner = ?1 AND ${mine} AND (area, id) IN (SELECT json_extract(value, '$.area'), json_extract(value, '$.id') FROM json_each(?4))`).bind(owner, base, writer, JSON.stringify(gone)),
    db.prepare(`INSERT INTO records (owner, area, id, body, revision) SELECT ?1, json_extract(value, '$.area'), json_extract(value, '$.id'), json_extract(value, '$.body'), ?2 + 1
      FROM json_each(?4) WHERE ${mine} ON CONFLICT (owner, area, id) DO UPDATE SET body = excluded.body, revision = excluded.revision`).bind(owner, base, writer, JSON.stringify(rows))]);
  return claim.meta.changes === 1;
}

export default {
  async fetch(request, env) {
    const person = await verify(request.headers.get("Cf-Access-Jwt-Assertion"), env);
    if (!person) return reply(403, { error: "Sign in is required." });
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (!["GET", "HEAD"].includes(request.method)) return reply(405, { error: "Not allowed." });
      const page = await env.ASSETS.fetch(request), out = new Response(page.body, page);
      for (const [k, v] of Object.entries(SAFE)) out.headers.set(k, v);
      return out;
    }
    try {
      if (url.pathname !== "/api/workspace") return reply(404, { error: "Not found." });
      if (request.method === "GET") return reply(200, await read(env.DB, await ownerFor(env.DB, person.email)));
      if (request.method !== "POST") return reply(405, { error: "Not allowed." });
      /* Only Juniper's own page may save. Another site cannot send this header or origin. */
      if (request.headers.get("Origin") !== url.origin || request.headers.get("X-Juniper") !== "1" ||
        !(request.headers.get("Content-Type") || "").startsWith("application/json")) return reply(403, { error: "This save did not come from Juniper." });
      const text = await request.text();
      if (text.length > MAX_REQUEST) return reply(413, { error: "This save is too large." });
      let input;
      try { input = JSON.parse(text); } catch (e) { return reply(400, { error: "This save could not be read." }); }
      const changes = checkChanges(input);
      if (changes.error) return reply(400, { error: changes.error });
      const owner = await ownerFor(env.DB, person.email);
      const saved = await write(env.DB, owner, input.baseRevision, changes);
      return saved ? reply(200, { revision: input.baseRevision + 1 }) : reply(409, { error: "Newer changes exist.", current: await read(env.DB, owner) });
    } catch (e) {
      console.error("Juniper request failed:", e && e.name);
      return reply(500, { error: "Something went wrong. Nothing was saved." });
    }
  }
};
