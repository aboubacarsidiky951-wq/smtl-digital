// SMTL Digital - serveur en ligne : comptes créés par la direction, base de données, applications installables.
// Base : SQLite (fichier) par défaut, PostgreSQL si DATABASE_URL est défini.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || (() => { console.warn("SESSION_SECRET absent : secret temporaire (les connexions seront perdues au redémarrage)."); return crypto.randomBytes(32).toString("hex"); })();
const { canWrite, WRITE, KNOWN } = require("./rights");
const PROD = process.env.NODE_ENV === "production";
const PUB = path.join(__dirname, "public");

const ROLES = {
  direction: { label: "Direction", pre: "DIR", home: "direction", all: true },
  compta: { label: "Finance et comptabilité", pre: "FIN", home: "compta" },
  magasin: { label: "Magasin", pre: "MAG", home: "magasin" },
  garage: { label: "Garage", pre: "GAR", home: "garage" },
  guichet: { label: "Agent de guichet", pre: "GCH", home: "guichet" },
  bagagiste: { label: "Bagagiste", pre: "BAG", home: "guichet" },
  controleur: { label: "Contrôleur", pre: "CTL", home: "controleur" },
  chauffeur: { label: "Chauffeur", pre: "CHA", home: "chauffeur" },
  logistique: { label: "Département logistique", pre: "LGT", home: "logistique" },
  rh: { label: "Ressources humaines", pre: "RHM", home: "rh" },
  secretariat: { label: "Secrétariat", pre: "SEC", home: "secretariat" },
  pompiste: { label: "Pompiste", pre: "PMP", home: "pompiste" },
  securite: { label: "Sécurité (Driver Safety)", pre: "SAF", home: "securite" }
};

/* ---------- Base de données (SQLite ou PostgreSQL) ---------- */
let db;
async function openDb() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false } });
    let n;
    db = { kind: "pg", q: async (sql, p = []) => { n = 0; return (await pool.query(sql.replace(/\?/g, () => "$" + (++n)), p)).rows; } };
  } else {
    const { DatabaseSync } = require("node:sqlite");
    const file = process.env.SQLITE_FILE || path.join(__dirname, "smtl.db");
    const d = new DatabaseSync(file);
    db = { kind: "sqlite", q: async (sql, p = []) => { const s = d.prepare(sql); return /^\s*select/i.test(sql) ? s.all(...p) : (s.run(...p), []); } };
  }
  await db.q("create table if not exists companies (id text primary key, name text not null, active integer not null default 1, created_at text)");
  await db.q("create table if not exists settings (k text primary key, v text)");
  await db.q("create table if not exists accounts (id text primary key, company text, name text not null, role text not null, lookup text unique not null, active integer not null default 1, created_by text, created_at text)");
  await db.q("create table if not exists parts (company text not null, k text not null, version integer not null, body text not null, updated_at text, updated_by text, primary key (company, k))");
  await db.q("create table if not exists journal (id text primary key, company text, at text, who text, what text)");
}
const now = () => new Date().toISOString();
const lookup = (code) => crypto.createHmac("sha256", SECRET).update(String(code).trim().toUpperCase()).digest("hex");
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode(role) { let s = ""; const b = crypto.randomBytes(8); for (const x of b) s += ALPHA[x % ALPHA.length]; return ROLES[role].pre + "-" + s; }
const uid = () => crypto.randomBytes(8).toString("hex");
async function log(company, who, what) { await db.q("insert into journal (id,company,at,who,what) values (?,?,?,?,?)", [uid(), company || "-", now(), who, what]); }

let MAINT_LOOKUP = null;
async function seedMaintenance() {
  if (process.env.MAINTENANCE_CODE) {
    if (process.env.MAINTENANCE_CODE.length < 12) throw new Error("MAINTENANCE_CODE doit contenir au moins 12 caractères.");
    MAINT_LOOKUP = lookup(process.env.MAINTENANCE_CODE); return;
  }
  const r = (await db.q("select v from settings where k='maint'"))[0];
  if (r) { MAINT_LOOKUP = r.v; return; }
  let code = "MNT-"; const b = crypto.randomBytes(12); for (const x of b) code += ALPHA[x % ALPHA.length];
  MAINT_LOOKUP = lookup(code); await db.q("insert into settings (k,v) values ('maint',?)", [MAINT_LOOKUP]);
  console.log("\n==============================================\n Code de maintenance (propriétaire de la plateforme)\n " + code + "\n Notez-le : il ne sera plus affiché.\n==============================================\n");
}
function newDirectionAccount(company, name, by) { const code = newCode("direction"); const id = uid(); return { id, code, run: () => db.q("insert into accounts (id,company,name,role,lookup,active,created_by,created_at) values (?,?,?,?,?,1,?,?)", [id, company, name, "direction", lookup(code), by, now()]) }; }

/* ---------- Session (cookie signé) ---------- */
const sign = (v) => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
function makeToken(id) { const p = id + "." + (Date.now() + 12 * 3600e3); return p + "." + sign(p); }
function readToken(t) { if (!t) return null; const i = t.lastIndexOf("."), p = t.slice(0, i), s = t.slice(i + 1); if (!s || sign(p) !== s) return null; const [id, exp] = p.split("."); return Number(exp) > Date.now() ? id : null; }
function cookies(req) { const o = {}; (req.headers.cookie || "").split(";").forEach((c) => { const i = c.indexOf("="); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1)); }); return o; }
async function me(req) {
  const id = readToken(cookies(req).smtl); if (!id) return null;
  if (id === "MAINT") return { id: "MAINT", name: "Maintenance", role: "maintenance", company: null, active: 1 };
  const r = (await db.q("select a.id,a.name,a.role,a.active,a.company,c.name as cname,c.active as cactive from accounts a join companies c on c.id=a.company where a.id=?", [id]))[0];
  return r && Number(r.active) === 1 && Number(r.cactive) === 1 ? r : null;
}

/* ---------- Limitation des essais de connexion ---------- */
const tries = new Map();
function limited(ip) { const t = Date.now(), a = (tries.get(ip) || []).filter((x) => t - x < 600e3); tries.set(ip, a); return a.length >= 10; }
const fail = (ip) => tries.get(ip).push(Date.now());

/* ---------- Utilitaires HTTP ---------- */
const send = (res, code, obj, hdr = {}) => { res.writeHead(code, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, hdr)); res.end(JSON.stringify(obj)); };
const body = (req, max = 25e6) => new Promise((ok, ko) => { let n = 0; const c = []; req.on("data", (d) => { n += d.length; if (n > max) { ko(new Error("trop gros")); req.destroy(); } else c.push(d); }); req.on("end", () => { try { ok(c.length ? JSON.parse(Buffer.concat(c).toString()) : {}); } catch (e) { ko(e); } }); });
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".css": "text/css" };
const SECHDR = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY" };

function manifest(role) {
  const r = ROLES[role];
  return { name: "SMTL " + r.label, short_name: "SMTL " + r.label.split(" ")[0], description: "Application SMTL Digital : " + r.label, start_url: "/app.html", scope: "/", display: "standalone", orientation: "portrait", background_color: "#0B2A22", theme_color: "#0B2A22", lang: "fr",
    icons: [{ src: "/icons/" + role + "-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/icons/" + role + "-512.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/icons/" + role + "-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}

async function api(req, res, url) {
  const ip = req.headers["x-forwarded-for"] ? req.headers["x-forwarded-for"].split(",")[0].trim() : req.socket.remoteAddress;
  if (url.pathname === "/api/login" && req.method === "POST") {
    if (limited(ip)) return send(res, 429, { error: "Trop d'essais. Réessayez dans 10 minutes." });
    const { code } = await body(req, 1e4);
    const lk = code ? lookup(code) : "";
    if (lk && lk === MAINT_LOOKUP) return send(res, 200, { name: "Maintenance", role: "maintenance", home: "maintenance" }, { "Set-Cookie": "smtl=" + encodeURIComponent(makeToken("MAINT")) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=14400" + (PROD ? "; Secure" : "") });
    const a = code ? (await db.q("select a.id,a.name,a.role,a.active,a.company,c.active as cactive from accounts a join companies c on c.id=a.company where a.lookup=?", [lk]))[0] : null;
    if (!a) { fail(ip); return send(res, 401, { error: "Code incorrect." }); }
    if (Number(a.active) !== 1 || Number(a.cactive) !== 1) return send(res, 403, { error: "Ce compte est suspendu. Contactez la direction." });
    await log(a.company, a.name, "Connexion");
    return send(res, 200, { name: a.name, role: a.role, home: ROLES[a.role].home }, { "Set-Cookie": "smtl=" + encodeURIComponent(makeToken(a.id)) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200" + (PROD ? "; Secure" : "") });
  }
  if (url.pathname === "/api/logout") return send(res, 200, { ok: true }, { "Set-Cookie": "smtl=; Path=/; HttpOnly; Max-Age=0" });
  const u = await me(req);
  if (!u) return send(res, 401, { error: "Non connecté." });
  if (u.role === "maintenance") {
    if (url.pathname === "/api/me") return send(res, 200, { id: "MAINT", name: u.name, role: "maintenance", label: "Maintenance", home: "maintenance" });
    if (url.pathname === "/api/maint/companies" && req.method === "GET") {
      const cs = await db.q("select id,name,active,created_at from companies order by created_at");
      for (const c of cs) { c.active = Number(c.active) === 1; c.accounts = Number((await db.q("select count(*) as n from accounts where company=?", [c.id]))[0].n); c.keys = Number((await db.q("select count(*) as n from parts where company=?", [c.id]))[0].n); }
      return send(res, 200, { companies: cs });
    }
    if (url.pathname === "/api/maint/companies" && req.method === "POST") {
      const b = await body(req, 1e4), name = String(b.name || "").trim();
      if (name.length < 2 || name.length > 80) return send(res, 400, { error: "Nom de l'entreprise invalide." });
      const id = uid(); await db.q("insert into companies (id,name,active,created_at) values (?,?,1,?)", [id, name, now()]);
      const d = newDirectionAccount(id, "Direction générale", "Maintenance"); await d.run();
      await log(id, "Maintenance", "Entreprise créée : " + name);
      return send(res, 200, { id, name, code: d.code });
    }
    const m = url.pathname.match(/^\/api\/maint\/companies\/([0-9a-f]+)\/(toggle|reset)$/);
    if (m && req.method === "POST") {
      const c = (await db.q("select id,name,active from companies where id=?", [m[1]]))[0]; if (!c) return send(res, 404, { error: "Entreprise introuvable." });
      if (m[2] === "toggle") { const a = Number(c.active) === 1 ? 0 : 1; await db.q("update companies set active=? where id=?", [a, c.id]); await log(c.id, "Maintenance", a ? "Entreprise rétablie" : "Entreprise suspendue"); return send(res, 200, { active: !!a }); }
      const dir = (await db.q("select id from accounts where company=? and role='direction' order by created_at limit 1", [c.id]))[0]; if (!dir) return send(res, 404, { error: "Aucune direction." });
      const code = newCode("direction"); await db.q("update accounts set lookup=?,active=1 where id=?", [lookup(code), dir.id]); await log(c.id, "Maintenance", "Code de la direction renouvelé");
      return send(res, 200, { code, name: c.name });
    }
    return send(res, 404, { error: "Introuvable." });
  }
  if (url.pathname.startsWith("/api/maint/")) return send(res, 403, { error: "Réservé à la maintenance." });
  if (url.pathname === "/api/me") return send(res, 200, { company: u.cname, id: u.id, name: u.name, role: u.role, label: ROLES[u.role].label, home: ROLES[u.role].home, all: !!ROLES[u.role].all, write: WRITE[u.role] === "*" ? [] : WRITE[u.role], known: KNOWN, shared: require("./rights").SHARED });

  // Données par famille (clé) : lecture pour tous les comptes connectés, écriture selon les droits du métier
  if (url.pathname === "/api/sync" && req.method === "POST") {
    const b = await body(req, 1e6), have = b.have || {};
    const rows = await db.q("select k,version,body from parts where company=?", [u.company]);
    const out = {}, versions = {};
    rows.forEach((r) => { versions[r.k] = Number(r.version); if (Number(have[r.k]) !== Number(r.version)) out[r.k] = r.body; });
    return send(res, 200, { empty: rows.length === 0, versions, parts: out });
  }
  if (url.pathname === "/api/save" && req.method === "POST") {
    const b = await body(req), ch = b.changes || {}, ok = {}, conflict = [], denied = [];
    for (const k of Object.keys(ch)) {
      const c = ch[k];
      if (!canWrite(u.role, k) || typeof c.body !== "string" || c.body.length > 15e6) { denied.push(k); continue; }
      const cur = (await db.q("select version from parts where company=? and k=?", [u.company, k]))[0], v = cur ? Number(cur.version) : 0;
      if (Number(c.base) !== v) { conflict.push(k); continue; }
      if (cur) await db.q("update parts set version=?,body=?,updated_at=?,updated_by=? where company=? and k=?", [v + 1, c.body, now(), u.name, u.company, k]);
      else await db.q("insert into parts (company,k,version,body,updated_at,updated_by) values (?,?,?,?,?,?)", [u.company, k, 1, c.body, now(), u.name]);
      ok[k] = v + 1;
    }
    if (denied.length) await log(u.company, u.name, "Écriture refusée (droits du métier) : " + denied.join(", "));
    return send(res, 200, { ok, conflict, denied });
  }

  // Comptes : réservé à la direction
  if (url.pathname.startsWith("/api/accounts")) {
    if (!ROLES[u.role].all) return send(res, 403, { error: "Seule la direction gère les comptes." });
    const parts = url.pathname.split("/").filter(Boolean); // api accounts [id] [action]
    if (req.method === "GET" && parts.length === 2) return send(res, 200, { roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, v.label])), accounts: (await db.q("select id,name,role,active,created_by,created_at from accounts where company=? order by created_at", [u.company])).map((a) => ({ ...a, active: Number(a.active) === 1 })) });
    if (req.method === "POST" && parts.length === 2) {
      const b = await body(req, 1e4), name = String(b.name || "").trim();
      if (name.length < 3 || !ROLES[b.role] || b.role === "direction") return send(res, 400, { error: "Nom ou rôle invalide." });
      const code = newCode(b.role);
      await db.q("insert into accounts (id,company,name,role,lookup,active,created_by,created_at) values (?,?,?,?,?,1,?,?)", [uid(), u.company, name, b.role, lookup(code), u.name, now()]);
      await log(u.company, u.name, "Compte créé : " + name + " (" + ROLES[b.role].label + ")");
      return send(res, 200, { code, name, role: b.role });
    }
    if (req.method === "POST" && parts[3] === "reset") {
      const a = (await db.q("select id,name,role from accounts where id=? and company=?", [parts[2], u.company]))[0]; if (!a || a.role === "direction") return send(res, 404, { error: "Compte introuvable." });
      const code = newCode(a.role); await db.q("update accounts set lookup=? where id=?", [lookup(code), a.id]); await log(u.company, u.name, "Code renouvelé : " + a.name);
      return send(res, 200, { code, name: a.name });
    }
    if (req.method === "POST" && parts[3] === "toggle") {
      const a = (await db.q("select id,name,role,active from accounts where id=? and company=?", [parts[2], u.company]))[0]; if (!a || a.role === "direction") return send(res, 404, { error: "Compte introuvable." });
      const act = Number(a.active) === 1 ? 0 : 1; await db.q("update accounts set active=? where id=?", [act, a.id]); await log(u.company, u.name, (act ? "Compte rétabli : " : "Compte suspendu : ") + a.name);
      return send(res, 200, { active: !!act });
    }
  }
  if (url.pathname === "/api/journal" && ROLES[u.role].all) return send(res, 200, { journal: await db.q("select at,who,what from journal where company=? order by at desc limit 200", [u.company]) });
  send(res, 404, { error: "Introuvable." });
}

async function serve(req, res) {
  const url = new URL(req.url, "http://x");
  try {
    if (url.pathname === "/health") { await db.q("select 1 as ok"); return send(res, 200, { ok: true }); } // réveil automatique et surveillance
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);
    const m = url.pathname.match(/^\/manifest\/([a-z]+)\.webmanifest$/);
    if (m && ROLES[m[1]]) return send(res, 200, manifest(m[1]), { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" });
    let p = url.pathname === "/" ? "/index.html" : url.pathname;
    const f = path.normalize(path.join(PUB, p));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Page introuvable"); }
    if (p === "/app.html") { const w = await me(req); if (!w || w.role === "maintenance") { res.writeHead(302, { Location: w ? "/maintenance.html" : "/" }); return res.end(); } }
    if (p === "/maintenance.html") { const w = await me(req); if (!w || w.role !== "maintenance") { res.writeHead(302, { Location: "/" }); return res.end(); } } // l'application n'est servie qu'aux comptes connectés
    res.writeHead(200, Object.assign({ "Content-Type": MIME[path.extname(f)] || "application/octet-stream", "Cache-Control": p === "/sw.js" || p === "/app.html" || p === "/maintenance.html" || p === "/index.html" ? "no-cache" : "public, max-age=86400" }, SECHDR));
    fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, { error: "Erreur du serveur." }); }
}

(async () => { await openDb(); await seedMaintenance(); http.createServer(serve).listen(PORT, () => console.log("SMTL Digital en ligne sur le port " + PORT + " (base : " + db.kind + ")")); })().catch((e) => { console.error(e); process.exit(1); });
