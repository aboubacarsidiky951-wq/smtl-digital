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
  try { await db.q("alter table companies add column slug text"); } catch (e) { /* colonne déjà présente */ }
  try { await db.q("create unique index if not exists companies_slug on companies (slug)"); } catch (e) {}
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


/* ---------- Site public des voyageurs ---------- */
const SMALL = ["de", "du", "des", "la", "le", "les", "et", "d", "l", "en", "au", "aux"];
function slugify(name) {
  const base = String(name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim();
  const words = base.split(/\s+/).filter(Boolean), big = words.filter((w) => !SMALL.includes(w));
  let slug = big.length >= 3 ? big.map((w) => w[0]).join("") : words.join("-");
  return slug.slice(0, 30).replace(/^-+|-+$/g, "") || "entreprise";
}
async function uniqueSlug(want, exceptId) {
  let s = want, i = 1;
  while ((await db.q("select id from companies where slug=?", [s])).filter((r) => r.id !== exceptId).length) s = want + "-" + (++i);
  return s;
}
async function backfillSlugs() { for (const c of await db.q("select id,name from companies where slug is null")) await db.q("update companies set slug=? where id=?", [await uniqueSlug(slugify(c.name), c.id), c.id]); }
async function getPart(company, k) { const r = (await db.q("select version,body from parts where company=? and k=?", [company, k]))[0]; if (!r) return { v: 0, val: null }; try { return { v: Number(r.version), val: JSON.parse(r.body) }; } catch (e) { return { v: Number(r.version), val: null }; } }
async function putPart(company, k, v, val, who) {
  const body = JSON.stringify(val);
  if (v === 0) { try { await db.q("insert into parts (company,k,version,body,updated_at,updated_by) values (?,?,?,?,?,?)", [company, k, 1, body, now(), who]); return true; } catch (e) { return false; } }
  const before = (await db.q("select version from parts where company=? and k=?", [company, k]))[0];
  if (!before || Number(before.version) !== v) return false;
  await db.q("update parts set version=?,body=?,updated_at=?,updated_by=? where company=? and k=?", [v + 1, body, now(), who, company, k]);
  const after = (await db.q("select version from parts where company=? and k=?", [company, k]))[0];
  return !!after && Number(after.version) === v + 1;
}
const HOLD_MS = 6 * 3600e3, LEAD_MIN = 30, MAX_DAYS = 14;
const pad = (n) => String(n).padStart(2, "0");
const todayStr = () => { const d = new Date(); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); };
const normC = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const normPhone = (p) => { let d = String(p || "").replace(/[^0-9]/g, ""); if (d.startsWith("00")) d = d.slice(2); if (d.length === 8) d = "223" + d; return /^[0-9]{10,13}$/.test(d) ? d : null; };
const isLive = (t) => t.status !== "Annulé" && !(t.status === "Réservé" && Date.now() - Number(t.created || 0) > HOLD_MS);
async function companyBySlug(slug) { const c = (await db.q("select id,name,slug,active from companies where slug=?", [String(slug).toLowerCase()]))[0]; return c && Number(c.active) === 1 ? c : null; }
async function offer(c) {
  const [routes, deps, vehicles, tickets, cfg] = await Promise.all(["routes", "deps", "vehicles", "tickets", "cfg"].map((k) => getPart(c.id, k)));
  return { routes: Array.isArray(routes.val) ? routes.val : [], deps: Array.isArray(deps.val) ? deps.val : [], vehicles: Array.isArray(vehicles.val) ? vehicles.val : [], tickets: tickets, cfg: cfg.val || {} };
}
function tripsFor(o, from, to, date) {
  const r = o.routes.find((x) => normC(x.from) === normC(from) && normC(x.to) === normC(to) && x.price > 0);
  if (!r) return null;
  const times = [...new Set(o.deps.filter((d) => normC(d.from) === normC(from) && normC(d.to) === normC(to)).map((d) => d.time))].sort();
  const t0 = new Date(), nowMin = t0.getUTCHours() * 60 + t0.getUTCMinutes();
  return { price: r.price, trips: times.filter((tm) => date !== todayStr() || Number(tm.slice(0, 2)) * 60 + Number(tm.slice(3, 5)) >= nowMin + LEAD_MIN).map((tm) => {
    const d = o.deps.find((x) => normC(x.from) === normC(from) && normC(x.to) === normC(to) && x.time === tm), v = d && o.vehicles.find((x) => x.id === d.veh), cap = v && v.seats > 0 ? v.seats : (o.cfg.defSeats || 50);
    const taken = (Array.isArray(o.tickets.val) ? o.tickets.val : []).filter((t) => normC(t.from) === normC(from) && normC(t.to) === normC(to) && t.date === date && t.time === tm && isLive(t)).map((t) => t.seat);
    return { time: tm, cap, taken, left: Math.max(0, cap - new Set(taken).size) };
  }) };
}
const pubTries = new Map();
function pubLimited(key, max, win) { const t = Date.now(), a = (pubTries.get(key) || []).filter((x) => t - x < win); a.push(t); pubTries.set(key, a); return a.length > max; }
const maskPhone = (p) => p ? "+" + String(p).slice(0, 3) + " •• •• " + String(p).slice(-2) : "";
const publicTicket = (t) => ({ ref: t.ref, name: t.name, from: t.from, gare: t.gare || "", to: t.to, date: t.date, time: t.time, seat: t.seat, px: t.px, status: t.status, phone: maskPhone(t.phone), expired: t.status === "Réservé" && Date.now() - Number(t.created || 0) > HOLD_MS });
const REFA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newRef = (slug) => slug.replace(/[^a-z0-9]/g, "").slice(0, 4).toUpperCase().padEnd(4, "X") + "-" + Array.from(crypto.randomBytes(8), (x) => REFA[x % REFA.length]).join("");

async function publicApi(req, res, url, ip) {
  const m = url.pathname.match(/^\/api\/public\/([a-z0-9-]+)\/(offer|trips|book|ticket|cancel)(?:\/([A-Za-z0-9-]+))?$/);
  if (!m) return send(res, 404, { error: "Introuvable." });
  const c = await companyBySlug(m[1]); if (!c) return send(res, 404, { error: "Entreprise introuvable." });
  if (pubLimited("g" + ip, 240, 600e3)) return send(res, 429, { error: "Trop de demandes. Réessayez dans quelques minutes." });
  const o = await offer(c);
  if (m[2] === "offer") {
    const cities = {}; o.routes.filter((r) => r.price > 0).forEach((r) => { cities[r.from] = cities[r.from] || new Set(); cities[r.from].add(r.to); });
    return send(res, 200, { name: c.name, today: todayStr(), maxDays: MAX_DAYS, routes: o.routes.filter((r) => r.price > 0).map((r) => ({ from: r.from, to: r.to, price: r.price, km: r.km || null })), ready: o.routes.length > 0 && o.deps.length > 0 });
  }
  if (m[2] === "trips" && req.method === "GET") {
    const from = url.searchParams.get("from") || "", to = url.searchParams.get("to") || "", date = url.searchParams.get("date") || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayStr()) return send(res, 400, { error: "Date invalide." });
    const r = tripsFor(o, from, to, date); if (!r) return send(res, 404, { error: "Ce trajet n'existe pas." });
    return send(res, 200, r);
  }
  if (m[2] === "ticket" && req.method === "GET") {
    if (pubLimited("t" + ip, 60, 600e3)) return send(res, 429, { error: "Trop de demandes." });
    const t = (Array.isArray(o.tickets.val) ? o.tickets.val : []).find((x) => x.ref === String(m[3] || "").toUpperCase());
    return t ? send(res, 200, { ticket: publicTicket(t), company: c.name }) : send(res, 404, { error: "Billet introuvable." });
  }
  if (m[2] === "cancel" && req.method === "POST") {
    const b = await body(req, 1e4), ph = normPhone(b.phone), ref = String(b.ref || "").toUpperCase();
    for (let i = 0; i < 4; i++) {
      const cur = await getPart(c.id, "tickets"), arr = Array.isArray(cur.val) ? cur.val : [], t = arr.find((x) => x.ref === ref);
      if (!t || !ph || normPhone(t.phone) !== ph) return send(res, 404, { error: "Billet introuvable. Vérifiez le numéro." });
      if (t.status !== "Réservé") return send(res, 409, { error: "Seule une réservation non payée peut être annulée ici. Présentez-vous au guichet." });
      t.status = "Annulé";
      if (await putPart(c.id, "tickets", cur.v, arr, "Voyageur (site)")) return send(res, 200, { ok: true });
    }
    return send(res, 409, { error: "Réessayez." });
  }
  if (m[2] === "book" && req.method === "POST") {
    if (pubLimited("b" + ip, 8, 3600e3)) return send(res, 429, { error: "Trop de réservations depuis cet appareil. Réessayez plus tard." });
    const b = await body(req, 1e4), name = String(b.name || "").trim().replace(/\s+/g, " "), ph = normPhone(b.phone), seat = Math.floor(Number(b.seat)), date = String(b.date || ""), time = String(b.time || "");
    if (name.length < 3 || name.length > 60) return send(res, 400, { error: "Saisissez votre nom complet." });
    if (!ph) return send(res, 400, { error: "Saisissez un numéro valide (8 chiffres, ou avec 223)." });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayStr() || date > new Date(Date.now() + MAX_DAYS * 864e5).toISOString().slice(0, 10)) return send(res, 400, { error: "Date non disponible." });
    for (let i = 0; i < 5; i++) {
      const O = i ? await offer(c) : o, r = tripsFor(O, b.from, b.to, date); if (!r) return send(res, 404, { error: "Ce trajet n'existe pas." });
      const trip = r.trips.find((x) => x.time === time); if (!trip) return send(res, 409, { error: "Ce départ n'est plus disponible." });
      if (!(seat >= 1 && seat <= trip.cap) || trip.taken.includes(seat)) return send(res, 409, { error: "Ce siège vient d'être pris. Choisissez-en un autre.", taken: trip.taken });
      const cur = await getPart(c.id, "tickets"), arr = Array.isArray(cur.val) ? cur.val : [];
      if (arr.filter((t) => normPhone(t.phone) === ph && t.status === "Réservé" && isLive(t)).length >= 3) return send(res, 429, { error: "Vous avez déjà 3 réservations en attente de paiement." });
      const route = O.routes.find((x) => normC(x.from) === normC(b.from) && normC(x.to) === normC(b.to)), dep = O.deps.find((d) => normC(d.from) === normC(b.from) && normC(d.to) === normC(b.to) && d.time === time);
      const t = { ref: newRef(c.slug), name, phone: ph, from: route.from, gare: dep && dep.gare || "", to: route.to, date, time, seat, op: "À payer au guichet", px: route.price, status: "Réservé", prog: 0, bags: [], ch: "En ligne", created: Date.now() };
      arr.push(t);
      if (await putPart(c.id, "tickets", cur.v, arr, "Voyageur (site)")) { await log(c.id, "Site voyageurs", "Réservation " + t.ref); return send(res, 200, { ticket: publicTicket(t), company: c.name }); }
    }
    return send(res, 409, { error: "Le service est occupé, réessayez." });
  }
  send(res, 404, { error: "Introuvable." });
}

const TPL = () => fs.readFileSync(path.join(PUB, "voyageurs.html"), "utf8");
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const origin = (req) => process.env.PUBLIC_URL || ((req.headers["x-forwarded-proto"] || "http").split(",")[0] + "://" + req.headers.host);
function publicManifest(c, req) {
  const base = "/v/" + c.slug;
  return { name: c.name + " Voyageurs", short_name: (c.slug.length <= 6 ? c.slug.toUpperCase() : c.name.split(" ")[0]) + " Voyageurs", description: "Réservez votre billet de bus " + c.name + " et suivez votre voyage.", start_url: base, scope: base, id: base, display: "standalone", orientation: "portrait", background_color: "#0C2244", theme_color: "#0C2244", lang: "fr",
    icons: [{ src: "/icons/voyageurs-192.png", sizes: "192x192", type: "image/png", purpose: "any" }, { src: "/icons/voyageurs-512.png", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/icons/voyageurs-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }] };
}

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
  return { name: "SMTL " + r.label, short_name: "SMTL " + r.label.split(" ")[0], description: "Application SMTL Digital : " + r.label, start_url: "/app.html", scope: "/", display: "standalone", orientation: "portrait", background_color: "#0C2244", theme_color: "#0C2244", lang: "fr",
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
      const cs = await db.q("select id,name,slug,active,created_at from companies order by created_at");
      for (const c of cs) { c.active = Number(c.active) === 1; c.accounts = Number((await db.q("select count(*) as n from accounts where company=?", [c.id]))[0].n); c.keys = Number((await db.q("select count(*) as n from parts where company=?", [c.id]))[0].n); }
      return send(res, 200, { companies: cs });
    }
    if (url.pathname === "/api/maint/companies" && req.method === "POST") {
      const b = await body(req, 1e4), name = String(b.name || "").trim();
      if (name.length < 2 || name.length > 80) return send(res, 400, { error: "Nom de l'entreprise invalide." });
      const id = uid(), want = slugify(String(b.slug || "").trim() || name); if (!/^[a-z0-9-]{2,30}$/.test(want) || ["api", "v", "icons", "manifest", "health", "app", "maintenance"].includes(want)) return send(res, 400, { error: "Adresse publique invalide (lettres minuscules, chiffres et tirets)." });
      const slug = await uniqueSlug(want, id); await db.q("insert into companies (id,name,active,created_at,slug) values (?,?,1,?,?)", [id, name, now(), slug]);
      const d = newDirectionAccount(id, "Direction générale", "Maintenance"); await d.run();
      await log(id, "Maintenance", "Entreprise créée : " + name);
      return send(res, 200, { id, name, slug, code: d.code });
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
    if (url.pathname.startsWith("/api/public/")) { const ip0 = req.headers["x-forwarded-for"] ? req.headers["x-forwarded-for"].split(",")[0].trim() : req.socket.remoteAddress; return await publicApi(req, res, url, ip0); }
    let pm;
    if ((pm = url.pathname.match(/^\/v\/([a-z0-9-]+)\/?$/))) {
      const c = await companyBySlug(pm[1]); if (!c) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Page introuvable"); }
      const o = origin(req), canon = o + "/v/" + c.slug, ref = (url.searchParams.get("t") || "").toUpperCase();
      const html = TPL().replace(/\{\{NAME\}\}/g, esc(c.name)).replace(/\{\{SHORT\}\}/g, esc(c.slug.length <= 6 ? c.slug.toUpperCase() : c.name)).replace(/\{\{SLUG\}\}/g, c.slug).replace(/\{\{URL\}\}/g, canon).replace(/\{\{ORIGIN\}\}/g, o).replace(/\{\{GSC\}\}/g, esc(process.env.GOOGLE_VERIFICATION || "")).replace(/\{\{NOINDEX\}\}/g, ref ? '<meta name="robots" content="noindex">' : "");
      res.writeHead(200, Object.assign({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }, SECHDR)); return res.end(html);
    }
    if ((pm = url.pathname.match(/^\/manifest\/v\/([a-z0-9-]+)\.webmanifest$/))) { const c = await companyBySlug(pm[1]); if (!c) return send(res, 404, { error: "Introuvable." }); return send(res, 200, publicManifest(c, req), { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" }); }
    if (url.pathname === "/robots.txt") { res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("User-agent: *\nAllow: /v/\nDisallow: /api/\nDisallow: /app.html\nDisallow: /maintenance.html\nSitemap: " + origin(req) + "/sitemap.xml\n"); }
    if (url.pathname === "/sitemap.xml") { const cs = await db.q("select slug from companies where active=1 and slug is not null"); res.writeHead(200, { "Content-Type": "application/xml; charset=utf-8" }); return res.end('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + cs.map((c) => "<url><loc>" + origin(req) + "/v/" + c.slug + "</loc><changefreq>daily</changefreq></url>").join("") + "</urlset>"); }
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

(async () => { await openDb(); await backfillSlugs(); await seedMaintenance(); http.createServer(serve).listen(PORT, () => console.log("SMTL Digital en ligne sur le port " + PORT + " (base : " + db.kind + ")")); })().catch((e) => { console.error(e); process.exit(1); });
