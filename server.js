// Secret Santa server: a dependency-free Node HTTP server with a JSON-file store.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const MAX_TRIES = 3;
const LOCK_MS = 10 * 60 * 1000;
const COLORS = ['#b3342a', '#3b5ba5', '#2f7d6d', '#7a3b6e', '#d9674f'];

// ---------- store ----------
export function createStore(file) {
  let db = { groups: {} };
  if (file && fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, 'utf8'));
  return {
    db,
    save() {
      if (!file) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
      fs.renameSync(tmp, file);
    },
  };
}

// ---------- helpers ----------
const id = (n = 9) => crypto.randomBytes(n).toString('base64url');
const randomPin = () => String(crypto.randomInt(0, 10000)).padStart(4, '0');
const hashPin = (pin, salt = id(12)) =>
  salt + ':' + crypto.scryptSync(pin, salt, 32).toString('hex');
function checkPin(pin, stored) {
  const [salt, hex] = stored.split(':');
  const a = Buffer.from(hex, 'hex');
  const b = crypto.scryptSync(pin, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const safeEq = (a, b) =>
  typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const isPin = (p) => typeof p === 'string' && /^\d{4}$/.test(p);
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Random derangement: nobody draws themselves. Returns giverId -> receiverId. */
export function drawNames(ids, rand = Math.random) {
  if (ids.length < 2) throw new Error('Need at least 2 people');
  // Shuffle, then each person gives to the next one in the circle: a single cycle,
  // so no one draws themselves and no pair just swaps (for 3+ people).
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const out = {};
  order.forEach((giver, i) => { out[giver] = order[(i + 1) % order.length]; });
  return out;
}

const answeredAll = (g, m) =>
  g.questions.every((q) => !q.required || str(m.answers?.[q.id], 2000));

function publicGroup(g) {
  return {
    id: g.id, name: g.name, date: g.date, cap: g.cap, currency: g.currency,
    drawn: !!g.drawnAt,
    questions: g.questions,
    members: g.members.map((m) => ({
      id: m.id, name: m.name, color: m.color,
      joined: !!m.pinHash && !m.initialPin, answered: answeredAll(g, m) && !!m.answeredAt,
    })),
  };
}

function adminGroup(g) {
  const pub = publicGroup(g);
  pub.members = pub.members.map((pm) => {
    const m = g.members.find((x) => x.id === pm.id);
    return { ...pm, initialPin: m.initialPin || null, bought: !!m.bought };
  });
  pub.createdAt = g.createdAt;
  return pub;
}

// ---------- API ----------
export function createApi(store, now = () => Date.now()) {
  const groups = store.db.groups;
  const getGroup = (gid) => groups[gid] || fail(404, 'Group not found');
  const sessions = () => (store.db.sessions ||= {});

  function memberFromToken(req) {
    const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
    const s = tok && sessions()[tok];
    if (!s) fail(401, 'Please sign in again');
    const g = getGroup(s.groupId);
    const m = g.members.find((x) => x.id === s.memberId) || fail(401, 'Please sign in again');
    return { g, m };
  }
  function adminGroupFor(req, gid) {
    const g = getGroup(gid);
    const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!safeEq(tok, g.adminToken)) fail(403, 'This link can’t manage the group');
    return g;
  }

  const routes = [
    ['POST', /^\/api\/groups$/, (req, body) => {
      const name = str(body.name, 80) || fail(400, 'Give the group a name');
      const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : fail(400, 'Pick an exchange date');
      const cap = Number.isFinite(body.cap) && body.cap >= 0 && body.cap <= 1e7 ? Math.round(body.cap) : fail(400, 'Set a price cap');
      const currency = str(body.currency, 4) || '₹';
      const list = Array.isArray(body.members) ? body.members : [];
      const names = list.map((m) => str(m?.name, 40)).filter(Boolean);
      if (names.length < 3) fail(400, 'You need at least 3 people');
      if (names.length > 100) fail(400, 'That’s a lot of people. Keep it to 100.');
      const lower = names.map((n) => n.toLowerCase());
      if (new Set(lower).size !== lower.length) fail(400, 'Two people have the same name. Add an initial to tell them apart.');
      const members = list.filter((m) => str(m?.name, 40)).map((m, i) => {
        const pin = isPin(m.pin) ? m.pin : randomPin();
        return { id: id(6), name: str(m.name, 40), color: COLORS[i % COLORS.length],
          initialPin: pin, pinHash: hashPin(pin), answers: {}, tries: 0 };
      });
      const qs = (Array.isArray(body.questions) ? body.questions : []).slice(0, 12)
        .map((q) => ({ id: str(q?.id, 20) || id(4), text: str(q?.text, 120), required: !!q?.required,
          chips: Array.isArray(q?.chips) ? q.chips.map((c) => str(c, 30)).filter(Boolean).slice(0, 12) : undefined,
          kind: q?.kind === 'link' ? 'link' : 'text' }))
        .filter((q) => q.text);
      let gid = id(6);
      while (groups[gid]) gid = id(6);
      const g = { id: gid, name, date, cap, currency, questions: qs, members,
        adminToken: id(18), createdAt: new Date(now()).toISOString(), drawnAt: null };
      groups[gid] = g;
      store.save();
      return { id: gid, adminToken: g.adminToken, group: adminGroup(g) };
    }],

    ['GET', /^\/api\/groups\/([\w-]+)$/, (req, body, [gid]) => publicGroup(getGroup(gid))],

    ['POST', /^\/api\/groups\/([\w-]+)\/login$/, (req, body, [gid]) => {
      const g = getGroup(gid);
      const m = g.members.find((x) => x.id === body.memberId) || fail(404, 'We can’t find that name');
      if (m.lockedUntil && m.lockedUntil > now()) {
        const mins = Math.ceil((m.lockedUntil - now()) / 60000);
        fail(429, `Too many tries. Wait ${mins} min or ask your organiser for a new PIN.`);
      }
      if (!isPin(body.pin) || !checkPin(body.pin, m.pinHash)) {
        m.tries = (m.tries || 0) + 1;
        let left = MAX_TRIES - m.tries;
        if (left <= 0) { m.lockedUntil = now() + LOCK_MS; m.tries = 0; left = 0; }
        store.save();
        throw Object.assign(new HttpError(401, 'Wrong PIN'), { extra: { triesLeft: left } });
      }
      m.tries = 0; m.lockedUntil = null;
      const token = id(24);
      sessions()[token] = { groupId: g.id, memberId: m.id, at: now() };
      store.save();
      return { token, memberId: m.id, mustSetPin: !!m.initialPin };
    }],

    ['GET', /^\/api\/me$/, (req) => {
      const { g, m } = memberFromToken(req);
      const out = { group: publicGroup(g), me: { id: m.id, name: m.name, color: m.color,
        answers: m.answers || {}, mustSetPin: !!m.initialPin, bought: !!m.bought } };
      if (g.drawnAt) {
        const r = g.members.find((x) => x.id === m.giftee);
        out.giftee = r && { id: r.id, name: r.name, color: r.color, answers: r.answers || {} };
      }
      return out;
    }],

    ['POST', /^\/api\/me\/pin$/, (req, body) => {
      const { m } = memberFromToken(req);
      if (!isPin(body.pin)) fail(400, 'A PIN is 4 digits');
      m.pinHash = hashPin(body.pin);
      m.initialPin = null;
      store.save();
      return { ok: true };
    }],

    ['PUT', /^\/api\/me\/answers$/, (req, body) => {
      const { g, m } = memberFromToken(req);
      const answers = {};
      for (const q of g.questions) {
        const v = str(body.answers?.[q.id], 2000);
        if (v) answers[q.id] = v;
      }
      m.answers = answers;
      if (body.final) m.answeredAt = new Date(now()).toISOString();
      store.save();
      return { ok: true, complete: answeredAll(g, m) };
    }],

    ['POST', /^\/api\/me\/bought$/, (req, body) => {
      const { m } = memberFromToken(req);
      m.bought = !!body.bought;
      store.save();
      return { ok: true, bought: m.bought };
    }],

    ['GET', /^\/api\/admin\/([\w-]+)$/, (req, body, [gid]) => adminGroup(adminGroupFor(req, gid))],

    ['POST', /^\/api\/admin\/([\w-]+)\/draw$/, (req, body, [gid]) => {
      const g = adminGroupFor(req, gid);
      if (g.drawnAt) fail(409, 'Names have already been drawn');
      if (!publicGroup(g).members.every((m) => m.answered)) fail(409, 'Wait until everyone has answered');
      const pairs = drawNames(g.members.map((m) => m.id));
      for (const m of g.members) m.giftee = pairs[m.id];
      g.drawnAt = new Date(now()).toISOString();
      store.save();
      return adminGroup(g);
    }],

    ['POST', /^\/api\/admin\/([\w-]+)\/reset-pin$/, (req, body, [gid]) => {
      const g = adminGroupFor(req, gid);
      const m = g.members.find((x) => x.id === body.memberId) || fail(404, 'No such person');
      const pin = randomPin();
      m.initialPin = pin; m.pinHash = hashPin(pin); m.tries = 0; m.lockedUntil = null;
      for (const [t, s] of Object.entries(sessions())) if (s.memberId === m.id) delete sessions()[t];
      store.save();
      return adminGroup(g);
    }],
  ];

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    try {
      const route = routes.find(([mth, re]) => mth === req.method && re.test(url.pathname));
      if (!route) fail(404, 'Not found');
      let body = {};
      if (req.method !== 'GET') {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 100_000) fail(413, 'Too large'); }
        try { body = raw ? JSON.parse(raw) : {}; } catch { fail(400, 'Bad JSON'); }
      }
      const out = route[2](req, body, url.pathname.match(route[1]).slice(1));
      send(res, 200, out);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong', ...(e.extra || {}) });
    }
  };
}

function send(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

export function createServer({ dataFile } = {}) {
  const api = createApi(createStore(dataFile));
  return http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) return api(req, res);
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(PUBLIC, path.normalize(p).replace(/^([/\\])+/, ''));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(PUBLIC, 'index.html'); // client-side routes
    }
    res.writeHead(200, { 'content-type': (TYPES[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
    fs.createReadStream(file).pipe(res);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const dataFile = process.env.DATA_FILE || path.join(ROOT, 'data', 'db.json');
  createServer({ dataFile }).listen(port, () => console.log(`Secret Santa running on http://localhost:${port}`));
}
