import { art } from './art.js';

const app = document.getElementById('app');

// ---------- utilities ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initial = (name) => esc((name || '?').trim().charAt(0).toUpperCase());
const $ = (sel) => app.querySelector(sel);
const $$ = (sel) => [...app.querySelectorAll(sel)];
const on = (sel, ev, fn) => $$(sel).forEach((el) => el.addEventListener(ev, fn));
const COLORS = ['#b3342a', '#3b5ba5', '#2f7d6d', '#7a3b6e', '#d9674f'];

const money = (n, cur = '₹') => cur + Number(n).toLocaleString(cur === '₹' ? 'en-IN' : 'en-GB');
const parseDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parseDate(iso).toLocaleDateString('en-GB', opts);
function daysLeft(iso) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const n = Math.round((parseDate(iso) - t) / 86400000);
  return n > 1 ? `${n} days left` : n === 1 ? 'Tomorrow' : n === 0 ? 'Today' : 'Date has passed';
}
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const randomPin = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');

function avatar(m, cls = '', extra = '') {
  return `<div class="av ${cls}" style="background:${esc(m.color)};${extra}" aria-hidden="true">${initial(m.name)}</div>`;
}

let toastTimer;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2400);
}
async function copy(text, msg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast(msg); } catch { prompt('Copy this:', text); }
    ta.remove();
  }
}
async function shareOrCopy(text, title = 'Secret Santa') {
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copy(text, 'Copied. Paste it into your chat.');
}

// ---------- API ----------
async function api(method, url, body, token) {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status, data });
  return data;
}

// ---------- local storage ----------
const store = {
  get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  del: (k) => localStorage.removeItem(k),
};
const adminKey = (gid) => `santa.admin.${gid}`;
const sessionKey = (gid) => `santa.session.${gid}`;

// ---------- router ----------
function go(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  route();
}
window.addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-nav]');
  if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); go(a.getAttribute('href')); }
});

let poll;
function render(html, bg) {
  clearInterval(poll);
  app.innerHTML = `<div class="screen ${bg}">${html}</div>`;
  window.scrollTo(0, 0);
  const h = app.querySelector('h1');
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}
const loading = () => { app.innerHTML = `<div class="screen bg-cocoa"><div class="spinner" role="status" aria-label="Loading"></div></div>`; };

async function route() {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  let m;
  try {
    if (p === '/') return await welcome();
    if (p === '/new') return await wizard();
    if ((m = p.match(/^\/admin\/([\w-]+)\/share$/))) return await adminShare(m[1]);
    if ((m = p.match(/^\/admin\/([\w-]+)$/))) return await dashboard(m[1]);
    if ((m = p.match(/^\/g\/([\w-]+)$/))) return await landing(m[1]);
    if ((m = p.match(/^\/g\/([\w-]+)\/who$/))) return await pickName(m[1]);
    if ((m = p.match(/^\/g\/([\w-]+)\/pin\/([\w-]+)$/))) return await enterPin(m[1], m[2]);
    if ((m = p.match(/^\/g\/([\w-]+)\/me(?:\/(\w[\w-]*))?$/))) return await participant(m[1], m[2]);
    return await invalid();
  } catch (e) {
    if (e.status === 404) return await invalid();
    console.error(e);
    render(`<h1>Something went wrong</h1><p class="lede">${esc(e.message)}</p><div class="grow"></div><button class="btn ghost" id="retry">Try again</button>`, 'bg-cocoa');
    on('#retry', 'click', route);
  }
}

// =====================================================================
// Admin: welcome
// =====================================================================
function welcome() {
  const mine = Object.keys(localStorage).filter((k) => k.startsWith('santa.admin.'))
    .map((k) => store.get(k)).filter((x) => x?.id);
  render(`
    <h1 class="h-xl">Time to<br>Secret Santa!</h1>
    <p class="lede">Pick a date, set a budget and let the draw surprise everyone.</p>
    <div class="grow">${art.sack.replace('<svg', '<svg class="art-sack"')}</div>
    ${mine.length ? `<div class="stack" style="margin-bottom:8px">${mine.map((g) =>
      `<a data-nav class="btn ghost" href="/admin/${esc(g.id)}">Open ${esc(g.name)}</a>`).join('')}</div>` : ''}
    <div class="swipe" id="swipe">
      <button class="swipe-knob" id="knob" aria-label="Get started">›››</button>
      <div class="swipe-text" aria-hidden="true">Swipe to get started</div>
    </div>`, 'bg-ember');

  const knob = $('#knob'), track = $('#swipe');
  let startX = null, dx = 0, moved = false;
  const max = () => track.clientWidth - knob.offsetWidth - 12;
  knob.addEventListener('pointerdown', (e) => { startX = e.clientX; moved = false; knob.setPointerCapture(e.pointerId); });
  knob.addEventListener('pointermove', (e) => {
    if (startX === null) return;
    dx = Math.max(0, Math.min(max(), e.clientX - startX));
    if (dx > 4) moved = true;
    knob.style.transform = `translateX(${dx}px)`;
  });
  const end = () => {
    if (startX === null) return;
    startX = null;
    if (dx > max() * 0.7) { knob.style.transform = `translateX(${max()}px)`; setTimeout(() => go('/new'), 120); }
    else { knob.style.transition = 'transform .2s'; knob.style.transform = ''; setTimeout(() => (knob.style.transition = ''), 200); }
    dx = 0;
  };
  knob.addEventListener('pointerup', end);
  knob.addEventListener('pointercancel', end);
  knob.addEventListener('click', () => { if (!moved) go('/new'); });
}

// =====================================================================
// Admin: setup wizard (4 steps)
// =====================================================================
const DEFAULT_QUESTIONS = [
  { id: 'love', text: 'What do you love?', required: true, chips: ['Coffee', 'Board games', 'Books', 'Plants', 'Snacks', 'Skincare', 'Music'] },
  { id: 'sizes', text: 'Sizes or colours?', required: false },
  { id: 'avoid', text: 'Anything to avoid?', required: true },
  { id: 'wishlist', text: 'Link to a wishlist', required: false, kind: 'link' },
];
function newDraft() {
  const d = new Date(); d.setDate(d.getDate() + 10);
  return { step: 1, name: '', date: isoDate(d), cap: 1500, currency: '₹', members: [], organiser: '', playing: false, questions: structuredClone(DEFAULT_QUESTIONS) };
}
const draft = () => JSON.parse(sessionStorage.getItem('santa.draft') || 'null') || newDraft();
const saveDraft = (d) => sessionStorage.setItem('santa.draft', JSON.stringify(d));
const allMembers = (d) => (d.playing && d.organiser.trim() ? [{ name: d.organiser.trim(), pin: d.organiserPin }, ...d.members] : d.members);

function dots(step) {
  return `<div class="dots" aria-label="Step ${step} of 4">${[1, 2, 3, 4].map((i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('')}</div>`;
}

function wizard() {
  const d = draft();
  ({ 1: stepDetails, 2: stepMembers, 3: stepPins, 4: stepQuestions }[d.step] || stepDetails)(d);
}
function toStep(d, n) { d.step = n; saveDraft(d); wizard(); }

function stepDetails(d) {
  render(`
    <div class="row" style="justify-content:space-between;align-items:flex-start">${dots(1)}<a data-nav href="/" class="pill" style="margin-top:-14px;text-decoration:none">Cancel</a></div>
    <h1 style="font-size:36px">Set up your<br>gift exchange</h1>
    <form id="f" class="grow" style="display:flex;flex-direction:column" novalidate>
      <div class="card" style="margin-top:30px">
        <label class="label" for="name">Group name</label>
        <input class="bare-input" id="name" maxlength="80" placeholder="e.g. Design team Santa" value="${esc(d.name)}" style="margin:2px 0 14px" autocomplete="off">
        <div class="divider"></div>
        <div class="row" style="justify-content:space-between;padding:14px 0">
          <div style="flex:1">
            <label class="label" for="date">Exchange date</label>
            <input type="date" id="date" class="bare-input" style="font-size:20px" value="${esc(d.date)}" min="${isoDate(new Date())}" required>
          </div>
          <div class="chip" id="left" style="padding:8px 14px;font-weight:600">${daysLeft(d.date)}</div>
        </div>
        <div class="divider"></div>
        <div class="label" style="margin:16px 0 8px" id="cap-label">Price cap per gift</div>
        <div class="row" style="justify-content:space-between" role="group" aria-labelledby="cap-label">
          <button type="button" class="round lg soft" id="minus" aria-label="Decrease price cap">−</button>
          <div style="font-size:40px;font-weight:800;letter-spacing:-1px" id="cap" aria-live="polite">${money(d.cap, d.currency)}</div>
          <button type="button" class="round lg" id="plus" aria-label="Increase price cap">+</button>
        </div>
        <div class="error" id="err" role="alert" style="margin-top:10px"></div>
      </div>
      <div class="grow"></div>
      <button class="btn" style="margin-top:24px">Add members</button>
    </form>`, 'bg-green');

  const stepOf = (v) => (v < 1000 ? 100 : v < 5000 ? 250 : 500);
  on('#minus', 'click', () => { d.cap = Math.max(0, d.cap - stepOf(d.cap - 1)); $('#cap').textContent = money(d.cap, d.currency); saveDraft(d); });
  on('#plus', 'click', () => { d.cap += stepOf(d.cap); $('#cap').textContent = money(d.cap, d.currency); saveDraft(d); });
  on('#date', 'change', (e) => { d.date = e.target.value; $('#left').textContent = d.date ? daysLeft(d.date) : ''; saveDraft(d); });
  on('#name', 'input', (e) => { d.name = e.target.value; saveDraft(d); });
  on('#f', 'submit', (e) => {
    e.preventDefault();
    if (!d.name.trim()) { $('#err').textContent = 'Give your group a name.'; return $('#name').focus(); }
    if (!d.date) { $('#err').textContent = 'Pick an exchange date.'; return $('#date').focus(); }
    toStep(d, 2);
  });
}

function stepMembers(d) {
  const total = allMembers(d).length;
  render(`
    ${dots(2)}
    <h1>Who’s playing?</h1>
    <form id="add" class="add-bar" style="margin-top:28px">
      <label for="newname" class="sr-only">Add a name</label>
      <input id="newname" placeholder="Add a name" maxlength="40" autocomplete="off" enterkeyhint="done">
      <button class="round" aria-label="Add person">+</button>
    </form>
    <div class="error" id="err" role="alert" style="margin-top:8px"></div>
    <div class="list" style="margin-top:4px">
      ${d.members.map((m, i) => `
        <div class="item">
          ${avatar({ name: m.name, color: COLORS[(i + (d.playing ? 1 : 0)) % 5] })}
          <div class="name">${esc(m.name)}</div>
          <button class="icon-btn" data-rm="${i}" aria-label="Remove ${esc(m.name)}">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>
          </button>
        </div>`).join('')}
    </div>
    <div class="item" style="margin-top:16px;background:var(--glass-soft);color:#fff;flex-wrap:wrap">
      <label for="playing" style="flex:1;font-weight:800;font-size:16px">I’m playing too</label>
      <label class="toggle"><input type="checkbox" id="playing" ${d.playing ? 'checked' : ''}><span></span></label>
      ${d.playing ? `<label for="orgname" class="sr-only">Your name</label><input id="orgname" class="field" style="flex-basis:100%;margin-top:4px" placeholder="Your name" maxlength="40" value="${esc(d.organiser)}" autocomplete="name">` : ''}
    </div>
    <div class="grow"></div>
    <div class="note center" style="margin:24px 0 12px">${total} ${total === 1 ? 'person' : 'people'} · you need at least 3</div>
    <div class="btn-row">
      <button class="btn ghost" id="back" style="flex:.5">Back</button>
      <button class="btn" id="next" ${total < 3 ? 'disabled' : ''}>Set PINs</button>
    </div>`, 'bg-green');

  const nameTaken = (n) => allMembers(d).some((m) => m.name.toLowerCase() === n.toLowerCase());
  on('#add', 'submit', (e) => {
    e.preventDefault();
    const n = $('#newname').value.trim();
    if (!n) return;
    if (nameTaken(n)) { $('#err').textContent = `${n} is already on the list. Add an initial to tell them apart.`; return; }
    d.members.push({ name: n }); saveDraft(d); stepMembers(d); $('#newname').focus();
  });
  on('[data-rm]', 'click', (e) => { d.members.splice(+e.currentTarget.dataset.rm, 1); saveDraft(d); stepMembers(d); });
  on('#playing', 'change', (e) => { d.playing = e.target.checked; saveDraft(d); stepMembers(d); if (d.playing) $('#orgname').focus(); });
  on('#orgname', 'input', (e) => {
    d.organiser = e.target.value; saveDraft(d);
    const total = allMembers(d).length;
    $('.note').textContent = `${total} ${total === 1 ? 'person' : 'people'} · you need at least 3`;
    $('#next').disabled = total < 3;
  });
  on('#back', 'click', () => toStep(d, 1));
  on('#next', 'click', () => {
    if (d.playing && d.organiser.trim() && d.members.some((m) => m.name.toLowerCase() === d.organiser.trim().toLowerCase())) {
      $('#err').textContent = 'Your name is already on the list. Turn off “I’m playing too” or remove the duplicate.'; return;
    }
    if (d.playing && !d.organiser.trim()) d.playing = false;
    toStep(d, 3);
  });
}

function stepPins(d) {
  const people = allMembers(d);
  if (d.playing) d.organiserPin ||= '';
  render(`
    <div class="row" style="justify-content:space-between;align-items:flex-start">${dots(3)}<button class="pill" id="auto" style="margin-top:-14px">Auto-fill</button></div>
    <h1>Give everyone a PIN</h1>
    <div class="list" style="margin-top:28px">
      ${people.map((m, i) => `
        <div class="item" style="min-height:60px">
          ${avatar({ name: m.name, color: COLORS[i % 5] })}
          <label class="name" for="pin${i}">${esc(m.name)}</label>
          <input class="pin-input" id="pin${i}" data-i="${i}" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="····" value="${esc(m.pin || '')}" autocomplete="off">
        </div>`).join('')}
    </div>
    <p class="note center" style="margin:20px 6px 0">Leave a PIN blank and we’ll pick one. Everyone picks their own PIN when they join, so you won’t be able to see it after that.</p>
    <div class="error center" id="err" role="alert" style="margin-top:8px"></div>
    <div class="grow"></div>
    <div class="btn-row" style="margin-top:20px">
      <button class="btn ghost" id="back" style="flex:.5">Back</button>
      <button class="btn" id="next">Add questions</button>
    </div>`, 'bg-green');

  const setPin = (i, v) => { if (d.playing && i === 0) d.organiserPin = v; else d.members[i - (d.playing ? 1 : 0)].pin = v; };
  on('.pin-input', 'input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); setPin(+e.target.dataset.i, e.target.value); saveDraft(d); });
  on('#auto', 'click', () => { people.forEach((_, i) => setPin(i, randomPin())); saveDraft(d); stepPins(d); });
  on('#back', 'click', () => toStep(d, 2));
  on('#next', 'click', () => {
    const bad = $$('.pin-input').find((el) => el.value && el.value.length !== 4);
    if (bad) { $('#err').textContent = 'PINs need 4 digits.'; return bad.focus(); }
    people.forEach((m, i) => { if (!(d.playing && i === 0 ? d.organiserPin : m.pin)) setPin(i, randomPin()); });
    toStep(d, 4);
  });
}

function stepQuestions(d) {
  const qs = d.questions;
  render(`
    ${dots(4)}
    <h1>Ask a few questions</h1>
    <div class="list" style="margin-top:28px">
      ${qs.map((q, i) => `
        <div class="item" style="min-height:78px;border-radius:22px;padding-left:6px">
          <div style="display:flex;flex-direction:column">
            <button class="icon-btn" style="height:32px" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move “${esc(q.text)}” up">▲</button>
            <button class="icon-btn" style="height:32px" data-down="${i}" ${i === qs.length - 1 ? 'disabled' : ''} aria-label="Move “${esc(q.text)}” down">▼</button>
          </div>
          <div class="name" style="font-size:16px;line-height:1.25">${esc(q.text)}</div>
          ${q.custom ? `<button class="icon-btn" data-rm="${i}" aria-label="Remove “${esc(q.text)}”"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button>` : ''}
          <label style="text-align:center;font-size:11px;font-weight:600;color:var(--muted);display:flex;flex-direction:column;align-items:center;gap:2px">Required
            <span class="toggle"><input type="checkbox" data-req="${i}" ${q.required ? 'checked' : ''}><span></span></span></label>
        </div>`).join('')}
    </div>
    ${qs.length < 12 ? `<form id="addq" class="add-bar" style="margin-top:12px;background:var(--glass-soft)">
      <label for="newq" class="sr-only">Add your own question</label>
      <input id="newq" placeholder="+ Add your own question" maxlength="120" autocomplete="off" style="color:#fff">
      <button class="round" aria-label="Add question">+</button>
    </form>` : ''}
    <div class="error center" id="err" role="alert" style="margin-top:8px"></div>
    <div class="grow"></div>
    <div class="btn-row" style="margin-top:20px">
      <button class="btn ghost" id="back" style="flex:.5">Back</button>
      <button class="btn" id="create">Review</button>
    </div>`, 'bg-green');

  const move = (i, j) => { [qs[i], qs[j]] = [qs[j], qs[i]]; saveDraft(d); stepQuestions(d); };
  on('[data-up]', 'click', (e) => move(+e.currentTarget.dataset.up, +e.currentTarget.dataset.up - 1));
  on('[data-down]', 'click', (e) => move(+e.currentTarget.dataset.down, +e.currentTarget.dataset.down + 1));
  on('[data-rm]', 'click', (e) => { qs.splice(+e.currentTarget.dataset.rm, 1); saveDraft(d); stepQuestions(d); });
  on('[data-req]', 'change', (e) => { qs[+e.target.dataset.req].required = e.target.checked; saveDraft(d); });
  on('#addq', 'submit', (e) => {
    e.preventDefault();
    const t = $('#newq').value.trim(); if (!t) return;
    qs.push({ id: 'q' + Date.now().toString(36), text: t, required: false, custom: true }); saveDraft(d); stepQuestions(d); $('#newq')?.focus();
  });
  on('#back', 'click', () => toStep(d, 3));
  on('#create', 'click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const res = await api('POST', '/api/groups', {
        name: d.name, date: d.date, cap: d.cap, currency: d.currency,
        members: allMembers(d), questions: qs,
      });
      store.set(adminKey(res.id), { id: res.id, token: res.adminToken, name: res.group.name });
      sessionStorage.removeItem('santa.draft');
      go(`/admin/${res.id}/share`);
    } catch (err) { $('#err').textContent = err.message; e.currentTarget.disabled = false; }
  });
}

// =====================================================================
// Admin: share + dashboard
// =====================================================================
function adminAuth(gid) {
  // An organiser link carries the key in the URL fragment (never sent to the server in logs).
  const k = new URLSearchParams(location.hash.slice(1)).get('key');
  if (k) {
    store.set(adminKey(gid), { ...(store.get(adminKey(gid)) || {}), id: gid, token: k });
    history.replaceState({}, '', location.pathname);
  }
  return store.get(adminKey(gid))?.token;
}
const groupLink = (gid) => `${location.origin}/g/${gid}`;
const organiserLink = (gid, token) => `${location.origin}/admin/${gid}#key=${token}`;
const pinMessage = (g, m) =>
  `Hi ${m.name}! You’re in “${g.name}” Secret Santa. Gifts up to ${money(g.cap, g.currency)}, exchange on ${fmtDate(g.date)}.\n` +
  `Join here: ${groupLink(g.id)}\nYour PIN: ${m.initialPin}`;

async function loadAdmin(gid) {
  const token = adminAuth(gid);
  if (!token) { noAdmin(); return null; }
  try {
    const g = await api('GET', `/api/admin/${gid}`, null, token);
    store.set(adminKey(gid), { id: gid, token, name: g.name });
    return { g, token };
  } catch (e) {
    if (e.status === 403) { noAdmin(); return null; }
    throw e;
  }
}
function noAdmin() {
  render(`<h1 style="margin-top:120px">This device can’t manage that group</h1>
    <p class="lede">Open the organiser link you saved when you created the group.</p>
    <div class="grow"></div><a data-nav class="btn ghost" href="/">Start a new group</a>`, 'bg-cocoa');
}

async function adminShare(gid) {
  loading();
  const r = await loadAdmin(gid); if (!r) return;
  const { g, token } = r;
  const pending = g.members.filter((m) => m.initialPin);
  const all = pending.map((m) => pinMessage(g, m)).join('\n\n');
  render(`
    <h1 style="margin-top:30px">Ready to share</h1>
    <div class="card" style="margin-top:28px">
      <div style="font-size:24px;font-weight:800">${esc(g.name)}</div>
      <div class="chips" style="margin:14px 0;gap:8px">
        <span class="chip">${fmtDate(g.date)}</span><span class="chip">${money(g.cap, g.currency)} cap</span>
        <span class="chip">${g.members.length} people</span><span class="chip">${g.questions.length} questions</span>
      </div>
      <div class="divider" style="margin:4px 0 14px"></div>
      <div class="label">Group link</div>
      <div class="row" style="margin-top:6px;padding:10px 10px 10px 16px;border-radius:18px;background:var(--chip);font-size:15px;font-weight:800;gap:8px">
        <div style="flex:1;overflow-wrap:anywhere">${esc(groupLink(g.id).replace(/^https?:\/\//, ''))}</div>
        <button class="pill dark" id="copylink">Copy</button>
      </div>
      <div class="label" style="margin-top:14px">Your organiser link: keep it private</div>
      <div class="row" style="margin-top:6px;padding:10px 10px 10px 16px;border-radius:18px;background:var(--chip);font-size:13px;font-weight:700;gap:8px">
        <div style="flex:1;overflow-wrap:anywhere;color:var(--muted)">Opens your dashboard on any device</div>
        <button class="pill dark" id="copyadmin">Copy</button>
      </div>
    </div>
    <p class="note warm center" style="margin:24px 12px 16px;color:var(--blush)">Each person gets a message with the link and their own PIN, ready to send.</p>
    <div class="stack">
      ${pending.map((m) => `<div class="item" style="background:var(--glass-soft);color:#fff">${avatar(m)}<div class="name">${esc(m.name)}</div><button class="pill" data-send="${esc(m.id)}">Send</button></div>`).join('')}
    </div>
    <div class="grow"></div>
    <div class="stack" style="margin-top:20px">
      <button class="btn ghost" id="copyall" ${pending.length ? '' : 'disabled'}>Copy all PIN messages</button>
      <a class="btn" data-nav href="/admin/${esc(g.id)}">Go to dashboard</a>
    </div>`, 'bg-wine');

  on('#copylink', 'click', () => copy(groupLink(g.id), 'Group link copied'));
  on('#copyadmin', 'click', () => copy(organiserLink(g.id, token), 'Organiser link copied. Keep it somewhere safe.'));
  on('#copyall', 'click', () => copy(all, 'All PIN messages copied'));
  on('[data-send]', 'click', (e) => shareOrCopy(pinMessage(g, g.members.find((m) => m.id === e.currentTarget.dataset.send))));
}

const SLOTS = [[155, 20], [95, 105], [215, 105], [55, 195], [155, 190], [255, 195], [105, 280], [210, 280]];
function tree(members, meId) {
  const onTree = members.slice(0, SLOTS.length), rest = members.slice(SLOTS.length);
  return `<div class="tree" role="img" aria-label="${members.filter((m) => m.answered).length} of ${members.length} people are ready">
      ${art.tree}
      ${onTree.map((m, i) => avatar(m, `md ${m.answered ? '' : 'dim'} ${m.id === meId ? 'me' : ''}`, `left:${SLOTS[i][0]}px;top:${SLOTS[i][1]}px`)).join('')}
    </div>
    ${rest.length ? `<div class="more-people" aria-hidden="true">${rest.map((m) => avatar(m, `${m.answered ? '' : 'dim'} ${m.id === meId ? 'ring' : ''}`)).join('')}</div>` : ''}`;
}

async function dashboard(gid) {
  loading();
  const r = await loadAdmin(gid); if (!r) return;
  const { g, token } = r;
  const done = g.members.filter((m) => m.answered).length;
  const todo = g.members.filter((m) => !m.answered);
  const pct = Math.round((done / g.members.length) * 100);
  const bought = g.members.filter((m) => m.bought).length;
  render(`
    <div class="row" style="align-items:flex-start;justify-content:space-between">
      <div><div class="note" style="font-size:14px">${fmtDate(g.date)} · ${money(g.cap, g.currency)} cap</div><h1 style="font-size:30px;line-height:1.15">${esc(g.name)}</h1></div>
      <div class="progress-ring" style="background:conic-gradient(var(--cream) 0 ${pct}%,rgba(255,255,255,.18) 0)" aria-label="${done} of ${g.members.length} ready"><div>${done}/${g.members.length}</div></div>
    </div>
    ${tree(g.members)}
    <div class="grow"></div>
    <div class="stack" style="margin-top:12px">
      <div class="note center" style="font-size:14px">${g.drawn ? `Names are drawn! ${bought} of ${g.members.length} gifts bought.` :
        todo.length ? `${todo.length} ${todo.length === 1 ? 'person' : 'people'} still to answer the questionnaire` : 'Everyone’s ready. Time to draw!'}</div>
      <div class="btn-row">
        ${g.drawn ? '' : `<button class="btn ghost" id="remind" ${todo.length ? '' : 'disabled'}>Remind</button>`}
        <button class="btn" id="draw" style="flex:1.4" ${g.drawn || todo.length ? 'disabled' : ''}>${g.drawn ? 'Names drawn' : 'Draw names'}</button>
      </div>
    </div>
    <details style="margin-top:20px">
      <summary class="link-btn" style="cursor:pointer;text-align:center;list-style:none">People and PINs</summary>
      <div class="stack" style="margin-top:8px">
        ${g.members.map((m) => `<div class="item" style="background:var(--glass-soft);color:#fff">${avatar(m)}
          <div class="name">${esc(m.name)}<div style="font-size:13px;font-weight:600;color:var(--mint)">${
            m.initialPin ? `Not joined yet · PIN ${esc(m.initialPin)}` : m.answered ? (g.drawn ? (m.bought ? 'Gift bought' : 'Shopping') : 'Ready') : 'Joined, answering'}</div></div>
          ${m.initialPin ? `<button class="pill" data-send="${esc(m.id)}">Send</button>` : `<button class="pill" data-reset="${esc(m.id)}">New PIN</button>`}
        </div>`).join('')}
        <button class="btn ghost" id="copyadmin" style="margin-top:8px;font-size:15px">Copy my organiser link</button>
      </div>
    </details>`, 'bg-green');

  on('#remind', 'click', () => shareOrCopy(
    `Secret Santa reminder for “${g.name}”! ${todo.map((m) => m.name).join(', ')}: please answer the questionnaire so we can draw names.\n${groupLink(g.id)}`));
  on('#draw', 'click', async (e) => {
    if (!confirm(`Draw names for ${g.members.length} people? This can’t be undone.`)) return;
    e.currentTarget.disabled = true;
    try { await api('POST', `/api/admin/${gid}/draw`, {}, token); toast('Names drawn! Everyone can now unwrap theirs.'); dashboard(gid); }
    catch (err) { toast(err.message); e.currentTarget.disabled = false; }
  });
  on('[data-send]', 'click', (e) => shareOrCopy(pinMessage(g, g.members.find((m) => m.id === e.currentTarget.dataset.send))));
  on('[data-reset]', 'click', async (e) => {
    const m = g.members.find((x) => x.id === e.currentTarget.dataset.reset);
    if (!confirm(`Give ${m.name} a new PIN? Their old PIN will stop working.`)) return;
    const ng = await api('POST', `/api/admin/${gid}/reset-pin`, { memberId: m.id }, token);
    await shareOrCopy(pinMessage(ng, ng.members.find((x) => x.id === m.id)));
    dashboard(gid);
  });
  on('#copyadmin', 'click', () => copy(organiserLink(g.id, token), 'Organiser link copied. Keep it private.'));
  if (!g.drawn) poll = setInterval(async () => {
    try {
      const ng = await api('GET', `/api/admin/${gid}`, null, token);
      if (ng.members.filter((m) => m.answered).length !== done) dashboard(gid);
    } catch { /* keep polling */ }
  }, 15000);
}

// =====================================================================
// Participant
// =====================================================================
async function getGroup(gid) { return api('GET', `/api/groups/${gid}`); }

async function landing(gid) {
  loading();
  if (store.get(sessionKey(gid))) return go(`/g/${gid}/me`, true);
  const g = await getGroup(gid);
  render(`
    ${art.giftSmall.replace('<svg', '<svg style="display:block;margin:10px auto 0"')}
    <h1 class="center" style="margin-top:20px">You’re invited!</h1>
    <div class="center" style="font-size:22px;font-weight:600;color:var(--cream);margin-top:12px">${esc(g.name)}</div>
    <div class="stats">
      <div class="stat"><b>${fmtDate(g.date, { day: 'numeric', month: 'short' })}</b><span>Exchange</span></div>
      <div class="stat"><b>${money(g.cap, g.currency)}</b><span>Price cap</span></div>
      <div class="stat"><b>${g.members.length}</b><span>People</span></div>
    </div>
    <p class="note warm center" style="margin-top:36px">Join with the PIN your organiser sent you.</p>
    <div class="grow"></div>
    <a class="btn" data-nav href="/g/${esc(gid)}/who" style="margin-top:24px">Join the group</a>`, 'bg-cocoa');
}

async function pickName(gid) {
  loading();
  const g = await getGroup(gid);
  let chosen = null;
  render(`
    <h1 style="font-size:36px;margin-top:16px">Who are you?</h1>
    <div style="margin-top:24px;border-radius:22px;background:var(--glass-soft);padding:14px 18px;font-size:15px;line-height:1.45">
      <b>${esc(g.name)}</b><br><span style="color:var(--rose)">Gifts up to ${money(g.cap, g.currency)} · exchange on ${fmtDate(g.date)}</span>
    </div>
    <div class="people" role="group" aria-label="Pick your name">
      ${g.members.map((m) => `<button class="person" data-id="${esc(m.id)}" aria-pressed="false">${avatar(m, 'lg')}<span>${esc(m.name)}</span></button>`).join('')}
    </div>
    <div class="grow"></div>
    <button class="btn" id="go" disabled style="margin-top:24px">Pick your name</button>`, 'bg-cocoa');
  on('.person', 'click', (e) => {
    chosen = g.members.find((m) => m.id === e.currentTarget.dataset.id);
    $$('.person').forEach((b) => { const sel = b === e.currentTarget; b.setAttribute('aria-pressed', sel); b.querySelector('.av').classList.toggle('ring', sel); });
    $('#go').disabled = false; $('#go').textContent = `I’m ${chosen.name}`;
  });
  on('#go', 'click', () => chosen && go(`/g/${gid}/pin/${chosen.id}`));
}

/** Renders a 4-digit keypad. onDone(pin) may return a promise. */
function keypad(onDone) {
  let pin = '';
  const dotsEl = $('.dots-pin');
  const paint = () => dotsEl.querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async (k) => {
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    paint();
    if (pin.length === 4) {
      const p = pin;
      const ok = await onDone(p);
      if (ok === false) { pin = ''; dotsEl.classList.remove('shake'); void dotsEl.offsetWidth; dotsEl.classList.add('shake'); paint(); }
    }
  };
  on('.keypad button', 'click', (e) => press(e.currentTarget.dataset.k));
  const onKey = (e) => {
    if (!document.body.contains(dotsEl)) return document.removeEventListener('keydown', onKey);
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
  };
  document.addEventListener('keydown', onKey);
}
const keypadHtml = () => `
  <div class="dots-pin" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
  <div class="keypad">
    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
    <button data-k="0" class="zero">0</button>
    <button data-k="del" class="del" aria-label="Delete">⌫</button>
  </div>`;

async function enterPin(gid, mid) {
  loading();
  const g = await getGroup(gid);
  const m = g.members.find((x) => x.id === mid);
  if (!m) return go(`/g/${gid}/who`, true);
  render(`
    <div style="--ring-bg:var(--green);margin:20px auto 0">${avatar({ ...m, color: '#2f7d6d' }, 'lg ring')}</div>
    <h1 class="center" style="font-size:28px;margin-top:18px" id="title">Hi ${esc(m.name)}</h1>
    <p class="note center" id="msg" role="status" style="margin:10px 20px 0">Enter the PIN your organiser sent you</p>
    ${keypadHtml()}
    <div class="grow"></div>
    <a class="link-btn center" data-nav href="/g/${esc(gid)}/who" style="margin-top:16px">Not ${esc(m.name)}? Pick another name</a>
    <div class="note center" style="margin-top:6px">Forgot your PIN? Ask your organiser</div>`, 'bg-green');
  keypad(async (pin) => {
    try {
      const r = await api('POST', `/api/groups/${gid}/login`, { memberId: mid, pin });
      store.set(sessionKey(gid), { token: r.token, memberId: mid });
      go(`/g/${gid}/me`, true);
    } catch (e) {
      $('#title').textContent = e.status === 401 ? 'That’s not it' : 'Hold on';
      $('#msg').textContent = e.status === 401
        ? (e.data.triesLeft > 0 ? `The PIN doesn’t match. You have ${e.data.triesLeft} ${e.data.triesLeft === 1 ? 'try' : 'tries'} left.`
          : 'Too many tries. Wait 10 minutes or ask your organiser for a new PIN.')
        : e.message;
      return false;
    }
  });
}

// ----- signed-in participant -----
async function participant(gid, sub) {
  const sess = store.get(sessionKey(gid));
  if (!sess) return go(`/g/${gid}`, true);
  loading();
  let data;
  try { data = await api('GET', '/api/me', null, sess.token); }
  catch (e) {
    if (e.status === 401) { store.del(sessionKey(gid)); return go(`/g/${gid}`, true); }
    throw e;
  }
  const { group: g, me } = data;
  if (me.mustSetPin) return setPin(gid, sess, me);
  const meStatus = g.members.find((m) => m.id === me.id);
  if (sub === 'quiz' || (!meStatus.answered && !g.drawn)) return quiz(gid, sess, g, me, sub === 'quiz');
  if (g.drawn) {
    if (sub === 'giftee' || store.get(`santa.revealed.${gid}`)) return giftee(gid, sess, data);
    return reveal(gid, data);
  }
  return waiting(gid, g, me);
}

function setPin(gid, sess, me) {
  let first = null;
  const draw = (step) => {
    render(`
      <div style="width:80px;height:80px;margin:24px auto 0;border-radius:50%;background:var(--cream);display:grid;place-items:center">${art.lock}</div>
      <h1 class="center" style="font-size:28px;margin-top:20px">${step === 1 ? 'Make it yours' : 'Once more'}</h1>
      <p class="note center" id="msg" role="status" style="margin:10px 12px 0;color:var(--mint)">${step === 1
        ? 'Choose a new PIN. After this, not even the organiser can open your account.' : 'Type your new PIN again to confirm.'}</p>
      ${keypadHtml()}
      <div class="grow"></div>
      <div class="note center" style="margin-top:16px">Step ${step} of 2</div>`, 'bg-green');
    keypad(async (pin) => {
      if (step === 1) { first = pin; draw(2); return; }
      if (pin !== first) { $('#msg').textContent = 'Those didn’t match. Try again.'; setTimeout(() => draw(1), 900); return false; }
      try { await api('POST', '/api/me/pin', { pin }, sess.token); toast('PIN saved'); go(`/g/${gid}/me`, true); }
      catch (e) { $('#msg').textContent = e.message; return false; }
    });
  };
  draw(1);
}

function quiz(gid, sess, g, me, editing) {
  const qs = g.questions;
  if (!qs.length) {
    return api('PUT', '/api/me/answers', { answers: {}, final: true }, sess.token).then(() => go(`/g/${gid}/me`, true));
  }
  const answers = { ...me.answers };
  let idx = 0, saveTimer;
  const save = (final = false) => api('PUT', '/api/me/answers', { answers, final }, sess.token);

  const draw = () => {
    const q = qs[idx];
    const val = answers[q.id] || '';
    const picked = q.chips ? q.chips.filter((c) => val.split(/,\s*/).includes(c)) : [];
    const free = q.chips ? val.split(/,\s*/).filter((s) => s && !q.chips.includes(s)).join(', ') : val;
    render(`
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${qs.length}" aria-valuenow="${idx + 1}" aria-label="Progress"><i style="width:${((idx + 1) / qs.length) * 100}%"></i></div>
      <div class="note" style="font-size:14px;margin-top:18px">Question ${idx + 1} of ${qs.length}${q.required ? '' : ' · optional'}</div>
      <h1 style="margin-top:8px">${esc(q.text)}</h1>
      <div class="card" style="margin-top:24px;border-radius:32px;padding:24px">
        ${q.chips ? `<div class="label" style="font-size:14px">Tap a few, or write your own</div>
          <div class="chips" style="margin-top:16px">${q.chips.map((c) => `<button class="chip ${picked.includes(c) ? 'on' : ''}" aria-pressed="${picked.includes(c)}" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
        <label for="ans" class="sr-only">${esc(q.text)}</label>
        <textarea id="ans" class="answer" style="margin-top:${q.chips ? 22 : 0}px" maxlength="1000" placeholder="${q.kind === 'link' ? 'Paste a link' : q.chips ? 'Anything else?' : 'Type your answer'}" ${q.kind === 'link' ? 'inputmode="url"' : ''}>${esc(free)}</textarea>
        <div class="label" id="saved" style="margin-top:12px;min-height:18px" aria-live="polite"></div>
      </div>
      <div class="grow"></div>
      <div class="btn-row" style="margin-top:24px">
        ${idx > 0 ? '<button class="btn ghost" id="prev" style="flex:.5">Back</button>' : editing ? '<button class="btn ghost" id="cancel" style="flex:.5">Cancel</button>' : ''}
        <button class="btn" id="next">${idx === qs.length - 1 ? (editing ? 'Save answers' : 'Finish') : 'Next'}</button>
      </div>`, 'bg-quiz');

    const compose = () => {
      const chips = $$('[data-chip].on').map((b) => b.dataset.chip);
      const text = $('#ans').value.trim();
      const v = q.chips ? [...chips, text].filter(Boolean).join(', ') : text;
      if (v) answers[q.id] = v; else delete answers[q.id];
      $('#next').disabled = q.required && !v;
      $('#saved').textContent = '';
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => save().then(() => ($('#saved') && ($('#saved').textContent = 'Saved'))).catch(() => {}), 700);
    };
    on('[data-chip]', 'click', (e) => { const b = e.currentTarget; b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); compose(); });
    on('#ans', 'input', compose);
    $('#next').disabled = q.required && !answers[q.id];
    on('#prev', 'click', () => { idx--; draw(); });
    on('#cancel', 'click', () => go(`/g/${gid}/me`));
    on('#next', 'click', async (e) => {
      if (idx < qs.length - 1) { idx++; return draw(); }
      clearTimeout(saveTimer);
      e.currentTarget.disabled = true;
      try { await save(true); go(`/g/${gid}/me`, true); }
      catch (err) { toast(err.message); e.currentTarget.disabled = false; }
    });
  };
  draw();
}

function waiting(gid, g, me) {
  const left = g.members.filter((m) => !m.answered).length;
  render(`
    <h1 style="margin-top:10px">You’re all set, ${esc(me.name)}</h1>
    <p class="note center" style="margin:16px 8px 0">${left ? `${left} more to go. ` : 'Everyone’s ready. '}We’ll tell you when the names are drawn.</p>
    ${tree(g.members, me.id)}
    <div class="grow"></div>
    <div class="stack" style="margin-top:16px">
      <a class="btn ghost" data-nav href="/g/${esc(gid)}/me/quiz">Edit my answers</a>
    </div>`, 'bg-green');
  poll = setInterval(async () => {
    try { const ng = await getGroup(gid); if (ng.drawn || ng.members.filter((m) => !m.answered).length !== left) participant(gid); }
    catch { /* keep polling */ }
  }, 15000);
}

function reveal(gid, data) {
  render(`
    <h1 class="center" style="margin-top:30px">Your gift is ready</h1>
    <p class="note center" style="color:var(--blush);margin-top:14px">Press and hold to find out who you’re getting.</p>
    <div class="grow">${art.gift.replace('<svg', '<svg class="gift-art"')}</div>
    <button class="hold" id="hold" aria-label="Press and hold to unwrap. Or press Enter."><span>Hold to<br>unwrap</span></button>`, 'bg-reveal');
  const btn = $('#hold'), gift = $('.gift-art');
  let raf, start;
  const DURATION = 1200;
  const tick = (t) => {
    start ??= t;
    const p = Math.min(1, (t - start) / DURATION);
    btn.style.setProperty('--p', p * 100);
    if (p >= 1) return done();
    raf = requestAnimationFrame(tick);
  };
  const begin = (e) => { e.preventDefault(); start = undefined; gift.classList.add('wiggle'); raf = requestAnimationFrame(tick); };
  const cancel = () => { cancelAnimationFrame(raf); gift.classList.remove('wiggle'); btn.style.setProperty('--p', 0); };
  const done = () => { cancelAnimationFrame(raf); store.set(`santa.revealed.${gid}`, true); giftee(gid, store.get(sessionKey(gid)), data); };
  btn.addEventListener('pointerdown', begin);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, cancel));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); done(); } });
}

function giftee(gid, sess, data) {
  const { group: g, giftee: r, me } = data;
  if (!r) return waiting(gid, g, me);
  const bars = ['#b3342a', '#2f7d6d', '#3b5ba5'];
  const valueHtml = (q, v) => {
    if (!v) return `<div class="val empty">No answer</div>`;
    if (q.kind === 'link' || /^https?:\/\/\S+$/.test(v)) {
      const url = /^https?:\/\//.test(v) ? v : null;
      if (url) return `<div class="val"><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(v.replace(/^https?:\/\//, '').slice(0, 60))}</a></div>`;
    }
    return `<div class="val">${esc(v)}</div>`;
  };
  render(`
    <div class="giftee-head">
      <h1 style="font-size:30px;line-height:1.15">That’s who<br>you got!</h1>
      ${avatar(r, 'lg')}
      <div style="font-size:22px;font-weight:800">${esc(r.name)}</div>
    </div>
    <div class="row" style="justify-content:space-between;padding:22px 20px 14px">
      <div style="font-size:20px;font-weight:800">${esc(r.name)}’s wish list</div>
      <span class="chip" style="font-weight:600;font-size:13px">Up to ${money(g.cap, g.currency)}</span>
    </div>
    <div class="wish">
      ${g.questions.map((q, i) => `<div class="wish-item"><div class="bar-mark" style="background:${bars[i % 3]}"></div>
        <div><div class="label">${esc(q.text)}</div>${valueHtml(q, r.answers[q.id])}</div></div>`).join('')}
    </div>
    <div class="grow"></div>
    <div style="padding:28px 20px 0">
      <button class="btn dark" id="bought" aria-pressed="${me.bought}">${me.bought ? '✓ Bought' : 'Mark as bought'}</button>
      <p class="label center" style="margin-top:12px">Exchange on ${fmtDate(g.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    </div>`, 'bg-paper');
  on('#bought', 'click', async (e) => {
    const b = e.currentTarget;
    try {
      const res = await api('POST', '/api/me/bought', { bought: !me.bought }, sess.token);
      me.bought = res.bought;
      b.textContent = me.bought ? '✓ Bought' : 'Mark as bought';
      b.setAttribute('aria-pressed', me.bought);
      if (me.bought) toast('Nice! Your organiser can see a gift is sorted.');
    } catch (err) { toast(err.message); }
  });
}

function invalid() {
  render(`
    <div style="width:120px;height:120px;margin:130px auto 0;border-radius:50%;background:var(--glass-soft);display:grid;place-items:center;font-size:56px;font-weight:800;color:#ffb4aa" aria-hidden="true">?</div>
    <h1 class="center" style="font-size:30px;margin-top:30px">We can’t find this group</h1>
    <p class="note warm center" style="font-size:16px;margin:20px 12px 0">The link may be old or mistyped. Ask the person who invited you to send it again.</p>
    <div class="grow"></div>
    <div class="stack" style="margin-top:24px">
      <button class="btn ghost" id="msg">Copy a message to the organiser</button>
      <a class="link-btn center" data-nav href="/">Start your own Secret Santa</a>
    </div>`, 'bg-cocoa');
  on('#msg', 'click', () => copy(`Hi! The Secret Santa link you sent me isn’t working (${location.href}). Could you send it again?`, 'Message copied'));
}

route();
