// TRACE — your life, searchable.
// app.js: UI, state and wiring. Storage/sync lives in data.js, search/"AI" in nlp.js.

import { data, configured } from './data.js';
import * as nlp from './nlp.js';

/* ============================================================ helpers */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
const ts = (x) => Date.parse(x) || 0;
const fixTs = (s) => (typeof s === 'string' ? s.replace(/(\.\d{3})\d+/, '$1') : s);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const weekStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function fmtDay(d) {
  const dt = new Date(d);
  const y = new Date(); y.setDate(y.getDate() - 1);
  const k = dayKey(dt);
  if (k === dayKey(new Date())) return 'Today';
  if (k === dayKey(y)) return 'Yesterday';
  return dt.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: dt.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
}
function timeShort(d) {
  const dt = new Date(d);
  const diff = Date.now() - dt;
  if (diff < 60e3) return 'now';
  if (diff < 36e5) return Math.floor(diff / 6e4) + 'm';
  if (dayKey(dt) === dayKey(new Date())) return fmtTime(dt);
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (dayKey(dt) === dayKey(y)) return 'Yesterday';
  return dt.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
function ago(d) {
  const days = Math.floor((Date.now() - ts(d)) / 864e5);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const yrs = Math.round(days / 365);
  return `${yrs} year${yrs > 1 ? 's' : ''} ago`;
}
const fmtBytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');

function safeUrl(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) && x.hostname.includes('.') ? x.href : '';
  } catch { return ''; }
}
const domainOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || ''; } };
const safeName = (n) => String(n || 'file').replace(/[^\w.\-]+/g, '_').slice(-80) || 'file';
const firstGlyph = (s) => {
  s = String(s || '').trim();
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].map((x) => x.segment) : Array.from(s);
  return seg[0] || '✨';
};

function toast(msg, ms = 2800) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 300); }, ms);
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some((s) => s.src === src)) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.appendChild(s);
  });
}

/* ============================================================ icons */
const ICONS = {
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  timeline: '<path d="M12 3v18"/><circle cx="12" cy="7" r="2"/><circle cx="12" cy="17" r="2"/><path d="M14 7h6M4 17h6"/>',
  graph: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="8" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8 7l8 1M7.5 8l3.5 8M16.5 10l-3.5 6"/>',
  chart: '<path d="M5 21v-7M12 21V4M19 21V10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>',
  idea: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  pin: '<path d="M12 17v5M8 3h8l-1 6 3 4H6l3-4z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  google: '<path d="M21 12.2c0-.6-.1-1.2-.2-1.7H12v3.3h5a4.3 4.3 0 0 1-1.9 2.8v2.3h3c1.8-1.6 2.9-4 2.9-6.7z" fill="currentColor" stroke="none"/><path d="M12 21c2.5 0 4.6-.8 6.1-2.3l-3-2.3c-.8.6-1.9.9-3.1.9a5.4 5.4 0 0 1-5.1-3.7H3.8v2.4A9 9 0 0 0 12 21z" fill="currentColor" stroke="none" opacity=".8"/><path d="M6.9 13.6a5.4 5.4 0 0 1 0-3.2V8H3.8a9 9 0 0 0 0 8.1z" fill="currentColor" stroke="none" opacity=".6"/><path d="M12 6.6c1.4 0 2.6.5 3.6 1.4l2.7-2.7A9 9 0 0 0 3.8 8l3.1 2.4A5.4 5.4 0 0 1 12 6.6z" fill="currentColor" stroke="none" opacity=".9"/>',
};
const ic = (n, s = 20) => `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

const KINDS = {
  note: { label: 'Note', plural: 'Notes', icon: 'note', color: '#a78bfa' },
  idea: { label: 'Idea', plural: 'Ideas', icon: 'idea', color: '#fbbf24' },
  link: { label: 'Link', plural: 'Links', icon: 'link', color: '#38bdf8' },
  photo: { label: 'Photo', plural: 'Photos', icon: 'photo', color: '#f472b6' },
  voice: { label: 'Voice', plural: 'Voice', icon: 'mic', color: '#34d399' },
  file: { label: 'File', plural: 'Files', icon: 'file', color: '#fb923c' },
};
const NAV = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'memories', label: 'Memories', icon: 'grid' },
  { id: 'timeline', label: 'Timeline', icon: 'timeline' },
  { id: 'connections', label: 'Connections', icon: 'graph' },
  { id: 'insights', label: 'Insights', icon: 'chart' },
];
const SYNC = {
  synced: ['ok', 'Synced'],
  syncing: ['busy', 'Syncing…'],
  offline: ['off', 'Offline — saved on this device'],
  error: ['err', 'Sync issue — retrying'],
  local: ['loc', 'Local only'],
};

/* ============================================================ state */
const S = {
  user: null, name: '',
  memories: [], collections: [], byId: new Map(),
  ix: null, ixDirty: true, ver: 0, graph: null,
  route: 'home',
  mem: { kind: 'all', col: 'all', tag: null, sort: 'new', layout: 'grid', limit: 60 },
  tl: { kind: 'all', limit: 80 },
  search: { q: '', kinds: new Set(), range: null, off: new Set() },
  graphSel: null,
  ai: null,
  resurface: 0,
  sync: 'synced',
  lastSync: null,
  recovery: false,
  authMode: 'signin',
  sheet: null,
};

const ix = () => {
  if (S.ixDirty || !S.ix) { S.ix = nlp.buildIndex(S.memories); S.ixDirty = false; }
  return S.ix;
};

function setMemories(list) {
  S.memories = list.sort((a, b) => ts(b.created_at) - ts(a.created_at));
  S.byId = new Map(S.memories.map((m) => [m.id, m]));
  S.ixDirty = true; S.ver++;
}

function normMem(r) {
  return {
    id: r.id, user_id: r.user_id, kind: KINDS[r.kind] ? r.kind : 'note',
    title: r.title || '', content: r.content || '', url: r.url || null,
    tags: Array.isArray(r.tags) ? r.tags : [], collection_id: r.collection_id || null,
    file_path: r.file_path || null, file_name: r.file_name || null, file_type: r.file_type || null,
    file_size: r.file_size ?? null, thumb: r.thumb || null, pinned: !!r.pinned,
    created_at: fixTs(r.created_at), updated_at: fixTs(r.updated_at),
  };
}
const normCol = (r) => ({ id: r.id, user_id: r.user_id, name: r.name || 'Untitled', emoji: r.emoji || '✨', created_at: fixTs(r.created_at), updated_at: fixTs(r.updated_at) });

const persist = debounce(() => { if (S.user) data.saveCache({ memories: S.memories, collections: S.collections }); }, 250);

function afterChange() {
  persist();
  if (!S.user) return;
  if (S.route === 'search') updateSearch(); else render();
}

function saveMemory(m) {
  m.updated_at = new Date().toISOString();
  if (!S.byId.has(m.id)) { S.memories.push(m); S.memories.sort((a, b) => ts(b.created_at) - ts(a.created_at)); }
  S.byId.set(m.id, m);
  S.ixDirty = true; S.ver++;
  data.queue({ t: 'upm', row: { ...m } });
  afterChange();
}
function removeMemory(id) {
  const m = S.byId.get(id);
  if (!m) return;
  S.memories = S.memories.filter((x) => x.id !== id);
  S.byId.delete(id);
  S.ixDirty = true; S.ver++;
  data.queue({ t: 'delm', id, path: m.file_path || null });
  afterChange();
}
function saveCollection(c) {
  c.updated_at = new Date().toISOString();
  if (!S.collections.includes(c)) S.collections.push(c);
  data.queue({ t: 'upc', row: { ...c } });
  afterChange();
}

/* ============================================================ session */
const nameOf = (u) => {
  const md = (u && u.user_metadata) || {};
  const n = md.name || md.full_name || (u && u.email ? u.email.split('@')[0] : '') || 'there';
  return n.charAt(0).toUpperCase() + n.slice(1);
};

function handleAuth(event, session) {
  setTimeout(() => {
    if (event === 'PASSWORD_RECOVERY') S.recovery = true;
    const user = session && session.user;
    if (user) {
      if (!S.user || S.user.id !== user.id) startSession(user);
      else { S.user = user; S.name = nameOf(user); renderChrome(); if (S.route === 'home' || S.route === 'settings') render(); }
      if (S.recovery) { S.recovery = false; openPasswordSheet(); }
    } else {
      if (S.user) endSession();
      showAuth();
    }
  }, 0);
}

function startSession(user) {
  S.user = user;
  S.name = nameOf(user);
  data.begin(user.id);
  const c = data.loadCache();
  setMemories((c && c.memories ? c.memories : []).map(normMem));
  S.collections = (c && c.collections ? c.collections : []).map(normCol);
  S.lastSync = null;
  $('#boot').hidden = true;
  $('#auth').hidden = true;
  $('#app').hidden = false;
  renderChrome();
  onHash();
  data.subscribe();
  syncNow();
}

function endSession() {
  data.end(true);
  S.user = null; S.memories = []; S.collections = []; S.byId = new Map(); S.ixDirty = true; S.ai = null;
  closeSheet();
  $('#app').hidden = true;
}

function showAuth(note) {
  $('#boot').hidden = true;
  $('#app').hidden = true;
  $('#auth').hidden = false;
  renderAuth(S.authMode, note);
}

async function syncNow(delta = false) {
  if (!S.user) return;
  const since = delta && S.lastSync ? S.lastSync : null;
  const started = new Date(Date.now() - 60000).toISOString();
  const r = await data.fetch(since);
  if (!r || !S.user) return;
  mergeRemote(r);
  S.lastSync = started;
  const seedKey = 'trace.seeded.' + S.user.id;
  if (r.full) {
    if (S.collections.length) { try { localStorage.setItem(seedKey, '1'); } catch { /* ignore */ } }
    else if (!localStorage.getItem(seedKey)) {
      try { localStorage.setItem(seedKey, '1'); } catch { /* ignore */ }
      [['📖', 'Study Notes'], ['💡', 'Project Ideas'], ['🏔️', 'Inspirations'], ['👥', 'People']].forEach(([emoji, name]) => {
        const now = new Date().toISOString();
        S.collections.push({ id: uid(), user_id: S.user.id, name, emoji, created_at: now, updated_at: now });
        data.queue({ t: 'upc', row: { ...S.collections[S.collections.length - 1] } });
      });
    }
  }
  persist();
  if (S.route === 'search') updateSearch(); else render();
}

function mergeRemote(r) {
  const pending = data.pendingIds();
  const cmap = new Map(r.collections.map(normCol).map((c) => [c.id, c]));
  S.collections.forEach((c) => { if (pending.has(c.id)) cmap.set(c.id, c); });
  S.collections = [...cmap.values()].sort((a, b) => ts(a.created_at) - ts(b.created_at));
  let map;
  if (r.full) {
    map = new Map(r.memories.map(normMem).map((m) => [m.id, m]));
    S.memories.forEach((m) => { if (pending.has(m.id)) map.set(m.id, m); });
  } else {
    map = new Map(S.byId);
    r.memories.forEach((row) => {
      const m = normMem(row);
      if (pending.has(m.id)) return;
      const cur = map.get(m.id);
      if (!cur || ts(m.updated_at) >= ts(cur.updated_at)) map.set(m.id, m);
    });
    if (r.ids) [...map.keys()].forEach((id) => { if (!r.ids.has(id) && !pending.has(id)) map.delete(id); });
  }
  setMemories([...map.values()]);
}

function onRemote(ev) {
  if (!S.user) return;
  if (ev.table === 'memories') {
    if (ev.type === 'DELETE') {
      if (!S.byId.has(ev.id)) return;
      S.memories = S.memories.filter((m) => m.id !== ev.id);
      S.byId.delete(ev.id); S.ixDirty = true; S.ver++;
    } else if (ev.row) {
      const m = normMem(ev.row);
      const cur = S.byId.get(m.id);
      if ((cur && ts(cur.updated_at) >= ts(m.updated_at)) || data.pendingIds().has(m.id)) return;
      if (cur) Object.assign(cur, m);
      else { S.memories.push(m); S.byId.set(m.id, m); S.memories.sort((a, b) => ts(b.created_at) - ts(a.created_at)); }
      S.ixDirty = true; S.ver++;
    }
  } else if (ev.table === 'collections') {
    if (ev.type === 'DELETE') S.collections = S.collections.filter((c) => c.id !== ev.id);
    else if (ev.row) {
      const c = normCol(ev.row);
      const cur = S.collections.find((x) => x.id === c.id);
      if (cur) { if (ts(cur.updated_at) >= ts(c.updated_at)) return; Object.assign(cur, c); } else S.collections.push(c);
    }
  }
  afterChange();
}

function onSync(s) {
  S.sync = s;
  const [cls, label] = SYNC[s] || SYNC.synced;
  $$('.sync-pill').forEach((el) => { el.className = 'sync-pill ' + cls; el.querySelector('.lbl').textContent = label; });
}

/* ============================================================ routing */
function onHash() {
  const m = location.hash.match(/^#\/([a-z]+)/);
  const r = m && (NAV.some((n) => n.id === m[1]) || m[1] === 'settings') ? m[1] : 'home';
  S.route = r;
  render();
  window.scrollTo(0, 0);
}
const nav = (r) => { if (location.hash === '#/' + r) { render(); window.scrollTo(0, 0); } else location.hash = '#/' + r; };

function render() {
  if (!S.user) return;
  const v = VIEWS[S.route] || VIEWS.home;
  const out = v();
  const el = $('#view');
  el.innerHTML = out.html;
  if (out.bind) out.bind(el);
  markNav();
}

function markNav() {
  $$('[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === S.route));
  $$('.tabbar [data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === S.route));
  const moreOn = ['connections', 'insights', 'settings'].includes(S.route);
  const mb = $('.tabbar [data-act="more"]');
  if (mb) mb.classList.toggle('on', moreOn);
}

function renderChrome() {
  const [cls, label] = SYNC[S.sync] || SYNC.synced;
  const pill = `<span class="sync-pill ${cls}"><i></i><span class="lbl">${label}</span></span>`;
  $('#side').innerHTML = `
    <a class="brand" href="#/home"><img src="icon.svg" width="34" height="34" alt=""><span>TRACE<b>.</b></span></a>
    <nav class="side-nav">${NAV.map((n) => `<a href="#/${n.id}" data-nav="${n.id}">${ic(n.icon)}<span>${n.label}</span></a>`).join('')}</nav>
    <div class="side-foot">
      ${pill}
      <a class="me" href="#/settings" data-nav="settings"><span class="avatar">${esc(S.name.charAt(0).toUpperCase() || '?')}</span><span class="me-t"><b>${esc(S.name)}</b><small>${configured ? esc((S.user && S.user.email) || '') : 'Local mode'}</small></span></a>
    </div>`;
  $('#topbar').innerHTML = `
    <a class="brand" href="#/home"><img src="icon.svg" width="30" height="30" alt=""><span>TRACE<b>.</b></span></a>
    <span class="sp"></span>
    ${pill}
    <a class="avatar btn-avatar" href="#/settings" data-nav="settings" aria-label="Settings">${esc(S.name.charAt(0).toUpperCase() || '?')}</a>`;
  $('#tabbar').innerHTML = [
    ...NAV.filter((n) => ['home', 'search', 'memories', 'timeline'].includes(n.id)).map((n) => `<a href="#/${n.id}" data-nav="${n.id}">${ic(n.icon, 22)}<span>${n.label}</span></a>`),
    `<button data-act="more">${ic('more', 22)}<span>More</span></button>`,
  ].join('');
  $('#fab').innerHTML = ic('plus', 28);
  markNav();
}

/* ============================================================ shared components */
function titleOf(m) {
  if (m.title) return m.title;
  const line = String(m.content || '').split('\n').find((l) => l.trim());
  if (line) return line.trim().length > 70 ? line.trim().slice(0, 70) + '…' : line.trim();
  if (m.kind === 'link') return domainOf(m.url);
  return `Untitled ${KINDS[m.kind].label.toLowerCase()}`;
}

function hl(text, parsed) {
  const words = parsed ? [...new Set([...(parsed.raws || []), ...(parsed.terms || []), ...(parsed.phrases || [])])].filter((w) => w && w.length > 1) : [];
  if (!words.length) return esc(text);
  words.sort((a, b) => b.length - a.length);
  const re = new RegExp('(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'giu');
  return String(text).split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
}

function memIcon(m) {
  const k = KINDS[m.kind] || KINDS.note;
  return `<span class="mico" style="--c:${k.color}">${m.thumb ? `<img src="${esc(m.thumb)}" alt="">` : ic(k.icon, 20)}</span>`;
}

function memRow(m, parsed) {
  const snip = nlp.snippet(m, parsed, 140);
  return `<button class="mrow" data-open="${esc(m.id)}">
    ${memIcon(m)}
    <span class="mbody"><span class="mtitle">${hl(titleOf(m), parsed)}</span>${snip ? `<span class="msnip">${hl(snip, parsed)}</span>` : ''}</span>
    <span class="mmeta"><span class="mtime">${esc(timeShort(m.created_at))}</span>${m.pinned ? `<span class="pinned">${ic('pin', 13)}</span>` : ''}</span>
  </button>`;
}

function memCard(m) {
  const k = KINDS[m.kind] || KINDS.note;
  const snip = nlp.snippet(m, null, 110);
  return `<button class="mcard" data-open="${esc(m.id)}" style="--c:${k.color}">
    ${m.thumb ? `<span class="mcard-img"><img src="${esc(m.thumb)}" alt=""></span>` : `<span class="mcard-ico">${ic(k.icon, 26)}</span>`}
    <span class="mcard-b">
      <span class="mtitle">${esc(titleOf(m))}</span>
      ${snip ? `<span class="msnip">${esc(snip)}</span>` : ''}
      <span class="mfoot"><span class="kdot">${ic(k.icon, 13)} ${k.label}</span><span>${esc(timeShort(m.created_at))}</span>${m.pinned ? `<span class="pinned">${ic('pin', 13)}</span>` : ''}</span>
    </span>
  </button>`;
}

const emptyState = (title, body, cta = true) => `<div class="empty">
  <div class="empty-orb">${ic('spark', 30)}</div><h3>${esc(title)}</h3><p>${esc(body)}</p>
  ${cta ? `<button class="btn primary" data-act="capture">${ic('plus', 18)} Capture a memory</button>` : ''}
</div>`;

function kindChips(active, act, counts) {
  const all = [['all', 'All', counts ? counts.all : null], ...Object.entries(KINDS).map(([k, v]) => [k, v.plural, counts ? counts[k] : null])];
  return all.map(([k, label, n]) => `<button class="chip ${active === k ? 'on' : ''}" data-act="${act}" data-v="${k}">${label}${n != null ? `<i>${n}</i>` : ''}</button>`).join('');
}

function countKinds() {
  const c = { all: S.memories.length };
  Object.keys(KINDS).forEach((k) => (c[k] = 0));
  S.memories.forEach((m) => c[m.kind]++);
  return c;
}

/* ============================================================ HOME */
function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function pickResurface() {
  const old = S.memories.filter((m) => Date.now() - ts(m.created_at) > 2 * 864e5);
  const pool = old.length ? old : S.memories;
  if (!pool.length) return null;
  return pool[(hashStr(dayKey(new Date()) + (S.user ? S.user.id : '')) + S.resurface) % pool.length];
}

function insight() {
  const ms = S.memories;
  if (!ms.length) return { title: 'Start your trace', body: 'Capture anything you see, hear or think — notes, screenshots, voice, links. It all becomes searchable.', foot: '' };
  const recent = ms.filter((m) => Date.now() - ts(m.created_at) < 14 * 864e5);
  const pool = recent.length >= 2 ? recent : ms;
  const kws = nlp.topKeywords(ix(), pool.map((m) => m.id), 3);
  const wk = ms.filter((m) => ts(m.created_at) >= weekStart(new Date()).getTime()).length;
  let body;
  if (kws.length >= 2) body = `You've been focusing a lot on ${kws[0].label} and ${kws[1].label}. Keep it up!`;
  else if (kws.length === 1) body = `${kws[0].label[0].toUpperCase() + kws[0].label.slice(1)} keeps coming up in your memories.`;
  else body = `You've captured ${ms.length} ${ms.length === 1 ? 'memory' : 'memories'} so far. Keep going!`;
  return { title: 'Insight', body, foot: `${wk} new ${wk === 1 ? 'memory' : 'memories'} this week` };
}

function viewHome() {
  const counts = {};
  S.memories.forEach((m) => { if (m.collection_id) counts[m.collection_id] = (counts[m.collection_id] || 0) + 1; });
  const recent = S.memories.slice(0, 6);
  const rs = pickResurface();
  const ins = insight();
  const first = S.name.split(' ')[0];
  const html = `
  <div class="home">
    <div class="home-main">
      <div class="hello"><h1>${greeting()}, ${esc(first)} <span class="twinkle">✦</span></h1><p>Let's organize your day <span class="heart">♥</span></p></div>
      <form class="bigsearch" data-form="home-search" autocomplete="off">
        ${ic('search', 24)}
        <input name="q" type="search" placeholder="What are you looking for?" enterkeyhint="search" autocapitalize="off" spellcheck="false" aria-label="Search your memories">
        <button class="go" aria-label="Search">${ic('arrow', 20)}</button>
      </form>

      <div class="sec-head"><h2>Collections</h2><button class="link" data-act="new-collection">+ New</button></div>
      <div class="cards">
        ${S.collections.map((c) => `<button class="ccard" data-act="open-collection" data-id="${esc(c.id)}"><span class="cemoji">${esc(c.emoji)}</span><span class="cname">${esc(c.name)}</span><span class="ccount">${counts[c.id] || 0} ${(counts[c.id] || 0) === 1 ? 'card' : 'cards'}</span></button>`).join('')}
        <button class="ccard add" data-act="new-collection"><span class="cemoji">${ic('plus', 22)}</span><span class="cname">New collection</span></button>
      </div>

      <div class="sec-head"><h2>Recently captured</h2>${S.memories.length ? `<a class="link" href="#/memories">See all</a>` : ''}</div>
      ${recent.length ? `<div class="mlist">${recent.map((m) => memRow(m)).join('')}</div>` : emptyState('Nothing here yet', 'Tap the + button to capture your first note, photo, voice memo, link or file.')}
    </div>

    <aside class="home-rail">
      ${rs ? `<div class="panel resurf">
        <div class="eyebrow">${ic('spark', 14)} Resurfaced for you</div>
        <button class="resurf-body" data-open="${esc(rs.id)}">
          <span class="resurf-when">${esc(ago(rs.created_at))}</span>
          <span class="resurf-title">${esc(titleOf(rs))}</span>
          <span class="resurf-snip">${esc(nlp.snippet(rs, null, 170))}</span>
        </button>
        ${S.memories.length > 1 ? `<button class="link" data-act="resurface-next">Show another</button>` : ''}
      </div>` : ''}
      <div class="panel insight">
        <div class="eyebrow">${ic('spark', 14)} ${esc(ins.title)} <small>on-device</small></div>
        <p class="insight-body">${esc(ins.body)}</p>
        ${ins.foot ? `<div class="muted small">${esc(ins.foot)}</div>` : ''}
      </div>
    </aside>
  </div>`;
  return { html };
}

/* ============================================================ SEARCH */
const SUGGESTIONS = ['Photos from this week', 'Voice memos', 'Links I saved last month', 'Ideas', 'What did I write yesterday?'];

function getRecent() { try { return JSON.parse(localStorage.getItem('trace.recent') || '[]'); } catch { return []; } }
function pushRecent(q) {
  q = (q || '').trim();
  if (q.length < 2) return;
  const r = [q, ...getRecent().filter((x) => x !== q)].slice(0, 8);
  try { localStorage.setItem('trace.recent', JSON.stringify(r)); } catch { /* ignore */ }
}

function viewSearch() {
  const html = `
    <div class="page-head"><h1>Search</h1><p class="sub">Ask in plain words — “photos from last week”, “what did I save about calculus?”</p></div>
    <form class="bigsearch" data-form="search" autocomplete="off">
      ${ic('search', 24)}
      <input id="q" name="q" type="search" value="${esc(S.search.q)}" placeholder="What are you looking for?" enterkeyhint="search" autocapitalize="off" spellcheck="false" aria-label="Search your memories">
      <button class="go" aria-label="Search">${ic('arrow', 20)}</button>
    </form>
    <div id="s-filters"></div>
    <div id="s-body"></div>`;
  return {
    html,
    bind(root) {
      const q = $('#q', root);
      q.addEventListener('input', debounce(() => { S.search.q = q.value; S.search.off.clear(); updateSearch(); }, 120));
      updateSearch();
      if (!S.search.q) q.focus({ preventScroll: true });
    },
  };
}

function effectiveFilters(parsed) {
  const kinds = S.search.kinds.size ? S.search.kinds : S.search.off.has('kind') ? new Set() : parsed.kinds;
  const range = S.search.range ? nlp.rangeFor(S.search.range) : S.search.off.has('range') ? null : parsed.range;
  return { kinds, range };
}

function updateSearch() {
  const body = $('#s-body');
  const fil = $('#s-filters');
  if (!body || !fil) return;
  const q = S.search.q.trim();
  const parsed = nlp.parseQuery(q);
  const eff = effectiveFilters(parsed);
  const manualKinds = S.search.kinds;

  const interp = [];
  if (!manualKinds.size && parsed.kinds.size && !S.search.off.has('kind')) interp.push(`<button class="chip on soft" data-act="s-off" data-v="kind">${[...parsed.kinds].map((k) => KINDS[k].plural.toLowerCase()).join(', ')} ×</button>`);
  if (!S.search.range && parsed.range && !S.search.off.has('range')) interp.push(`<button class="chip on soft" data-act="s-off" data-v="range">${esc(parsed.range.label)} ×</button>`);
  fil.innerHTML = `
    <div class="chips">${Object.entries({ all: 'All', ...Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.plural])) }).map(([k, l]) => `<button class="chip ${(k === 'all' && !manualKinds.size) || manualKinds.has(k) ? 'on' : ''}" data-act="s-kind" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="chips">${[['', 'Any time'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month']].map(([k, l]) => `<button class="chip ${(S.search.range || '') === k ? 'on' : ''}" data-act="s-range" data-v="${k}">${l}</button>`).join('')}${interp.length ? `<span class="interp">Understood as</span>${interp.join('')}` : ''}</div>`;

  if (!q && !eff.kinds.size && !eff.range) {
    const recent = getRecent();
    const kws = S.memories.length >= 3 ? nlp.topKeywords(ix(), S.memories.slice(0, 40).map((m) => m.id), 6) : [];
    body.innerHTML = `
      ${recent.length ? `<div class="sec-head"><h2>Recent searches</h2><button class="link" data-act="s-clear-recent">Clear</button></div><div class="chips">${recent.map((r) => `<button class="chip" data-act="s-q" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
      ${kws.length ? `<div class="sec-head"><h2>Your topics</h2></div><div class="chips">${kws.map((k) => `<button class="chip" data-act="s-q" data-v="${esc(k.label)}">${esc(k.label)}</button>`).join('')}</div>` : ''}
      <div class="sec-head"><h2>Try asking</h2></div><div class="chips">${SUGGESTIONS.map((r) => `<button class="chip" data-act="s-q" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div>`;
    return;
  }

  const res = nlp.search(ix(), S.memories, parsed, eff);
  const ans = parsed.question && res.length ? nlp.answer(parsed, res) : null;
  const aiBlock = !configured || !q ? ''
    : S.ai && S.ai.q === q ? aiPanel(S.ai)
    : `<button class="btn ai wide" data-act="ai-ask">${ic('spark', 18)} Ask AI about this</button>`;
  const limit = S.search.limit || 40;
  body.innerHTML = `
    ${aiBlock}
    ${ans && !(S.ai && S.ai.q === q && S.ai.state === 'done') ? `<div class="panel answer"><div class="eyebrow">${ic('spark', 14)} From your memories</div>${ans.map((a) => `<p>${hl(a.s, parsed)} <button class="src" data-open="${esc(a.m.id)}">${esc(titleOf(a.m))}</button></p>`).join('')}</div>` : ''}
    <div class="sec-head"><h2>${res.length} ${res.length === 1 ? 'result' : 'results'}</h2></div>
    ${res.length ? `<div class="mlist">${res.slice(0, limit).map((r) => memRow(r.m, parsed)).join('')}</div>${res.length > limit ? `<button class="btn ghost wide" data-act="s-more">Show more</button>` : ''}` : emptyState('No matches', 'Try fewer words, or remove a filter. Tip: search also looks inside tags, links and file names.', false)}`;
}

/* ============================================================ AI */
function renderAnswer(text, sources) {
  const html = esc(text).replace(/\[(\d{1,2})\]/g, (all, n) => {
    const m = sources[Number(n) - 1];
    return m ? `<button class="cite" data-open="${esc(m.id)}" title="${esc(titleOf(m))}">${n}</button>` : '';
  });
  return html.split(/\n{2,}/).map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`).join('');
}

function aiPanel(a) {
  if (a.state === 'loading') return `<div class="panel ai-panel"><div class="eyebrow">${ic('spark', 14)} AI</div><div class="ai-think"><i></i><i></i><i></i><span>Reading your memories…</span></div></div>`;
  if (a.state === 'err') return `<div class="panel ai-panel err"><div class="eyebrow">${ic('spark', 14)} AI</div><p>${esc(a.error)}</p><button class="btn ghost small" data-act="ai-ask">Try again</button></div>`;
  const used = a.sources.filter((m, i) => new RegExp('\\[' + (i + 1) + '\\]').test(a.answer));
  return `<div class="panel ai-panel"><div class="eyebrow">${ic('spark', 14)} AI answer <small>from ${a.sources.length} ${a.sources.length === 1 ? 'memory' : 'memories'}</small></div>
    <div class="ai-text">${renderAnswer(a.answer, a.sources)}</div>
    ${used.length ? `<div class="ai-src">${used.map((m) => `<button class="src" data-open="${esc(m.id)}">${esc(titleOf(m))}</button>`).join('')}</div>` : ''}
    <div class="muted small">AI can make mistakes. Tap a number to open the memory it came from.</div></div>`;
}

async function askAI() {
  const q = S.search.q.trim();
  if (!q) return;
  const parsed = nlp.parseQuery(q);
  let picks = nlp.search(ix(), S.memories, parsed, effectiveFilters(parsed)).map((r) => r.m);
  if (picks.length < 3) {
    const seen = new Set(picks.map((m) => m.id));
    for (const m of S.memories) { if (picks.length >= 8) break; if (!seen.has(m.id)) picks.push(m); }
  }
  picks = picks.slice(0, 8);
  if (!picks.length) { toast('Capture a few memories first.'); return; }
  const tok = (S.ai = { q, state: 'loading', sources: picks });
  updateSearch();
  try {
    const out = await data.ai({
      task: 'ask',
      question: q,
      memories: picks.map((m) => ({ kind: m.kind, date: String(m.created_at).slice(0, 10), title: titleOf(m), content: m.content, url: m.url, tags: m.tags })),
    });
    if (S.ai !== tok) return;
    S.ai = { ...tok, state: 'done', answer: String(out.answer || '').trim() || 'No answer came back. Try rephrasing.' };
  } catch (e) {
    if (S.ai !== tok) return;
    S.ai = { ...tok, state: 'err', error: e.message || 'AI request failed.' };
  }
  if (S.route === 'search') updateSearch();
}

/* ============================================================ MEMORIES */
function viewMemories() {
  const f = S.mem;
  let list = S.memories.slice();
  if (f.kind !== 'all') list = list.filter((m) => m.kind === f.kind);
  if (f.col === 'none') list = list.filter((m) => !m.collection_id);
  else if (f.col !== 'all') list = list.filter((m) => m.collection_id === f.col);
  if (f.tag) list = list.filter((m) => m.tags.includes(f.tag));
  if (f.sort === 'old') list.sort((a, b) => ts(a.created_at) - ts(b.created_at));
  else if (f.sort === 'pinned') list.sort((a, b) => (b.pinned - a.pinned) || ts(b.created_at) - ts(a.created_at));
  const col = f.col !== 'all' && f.col !== 'none' ? S.collections.find((c) => c.id === f.col) : null;
  const shown = list.slice(0, f.limit);
  const html = `
    <div class="page-head row">
      <div><h1>${col ? `${esc(col.emoji)} ${esc(col.name)}` : 'Memories'}</h1><p class="sub">${list.length} ${list.length === 1 ? 'memory' : 'memories'}${f.tag ? ` tagged #${esc(f.tag)}` : ''}</p></div>
      <div class="head-actions">
        ${col ? `<button class="btn ghost small" data-act="edit-collection" data-id="${esc(col.id)}">Edit</button>` : ''}
        <div class="seg mini"><button class="${f.layout === 'grid' ? 'on' : ''}" data-act="mem-layout" data-v="grid" aria-label="Grid">${ic('grid', 18)}</button><button class="${f.layout === 'list' ? 'on' : ''}" data-act="mem-layout" data-v="list" aria-label="List">${ic('list', 18)}</button></div>
      </div>
    </div>
    <div class="chips">${kindChips(f.kind, 'mem-kind', countKinds())}</div>
    <div class="toolbar">
      <select data-change="mem-col" aria-label="Collection"><option value="all">All collections</option><option value="none" ${f.col === 'none' ? 'selected' : ''}>Unsorted</option>${S.collections.map((c) => `<option value="${esc(c.id)}" ${f.col === c.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`).join('')}</select>
      <select data-change="mem-sort" aria-label="Sort"><option value="new" ${f.sort === 'new' ? 'selected' : ''}>Newest first</option><option value="old" ${f.sort === 'old' ? 'selected' : ''}>Oldest first</option><option value="pinned" ${f.sort === 'pinned' ? 'selected' : ''}>Pinned first</option></select>
      ${f.tag ? `<button class="chip on" data-act="mem-tag-clear">#${esc(f.tag)} ×</button>` : ''}
    </div>
    ${shown.length ? `<div class="${f.layout === 'grid' ? 'grid' : 'mlist'}">${shown.map((m) => (f.layout === 'grid' ? memCard(m) : memRow(m))).join('')}</div>${list.length > shown.length ? `<button class="btn ghost wide" data-act="mem-more">Show more</button>` : ''}` : emptyState(S.memories.length ? 'Nothing matches these filters' : 'No memories yet', S.memories.length ? 'Try a different filter.' : 'Capture something and it will show up here.', !S.memories.length)}`;
  return { html };
}

/* ============================================================ TIMELINE */
function viewTimeline() {
  let list = S.memories;
  if (S.tl.kind !== 'all') list = list.filter((m) => m.kind === S.tl.kind);
  const shown = list.slice(0, S.tl.limit);
  const groups = [];
  shown.forEach((m) => {
    const k = dayKey(m.created_at);
    let g = groups[groups.length - 1];
    if (!g || g.k !== k) { g = { k, date: m.created_at, items: [] }; groups.push(g); }
    g.items.push(m);
  });
  const html = `
    <div class="page-head"><h1>Timeline</h1><p class="sub">Everything you've captured, in order.</p></div>
    <div class="chips">${kindChips(S.tl.kind, 'tl-kind', null)}</div>
    ${groups.length ? groups.map((g) => `
      <section class="tl-day">
        <h3>${esc(fmtDay(g.date))} <span>${g.items.length}</span></h3>
        <div class="tl-items">${g.items.map((m) => { const k = KINDS[m.kind]; return `<button class="tl-item" data-open="${esc(m.id)}" style="--c:${k.color}"><span class="tl-dot"></span><span class="tl-time">${esc(fmtTime(m.created_at))}</span><span class="tl-card">${memIcon(m)}<span class="mbody"><span class="mtitle">${esc(titleOf(m))}</span><span class="msnip">${esc(nlp.snippet(m, null, 110))}</span></span></span></button>`; }).join('')}</div>
      </section>`).join('') : emptyState('Your timeline is empty', 'Memories appear here in the order you capture them.', !S.memories.length)}
    ${list.length > shown.length ? `<button class="btn ghost wide" data-act="tl-more">Show more</button>` : ''}`;
  return { html };
}

/* ============================================================ CONNECTIONS */
function buildGraph() {
  if (S.graph && S.graph.ver === S.ver) return S.graph;
  const index = ix();
  const nodes = S.memories.slice(0, 120);
  const n = nodes.length;
  const cand = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = nlp.similarity(index, nodes[i].id, nodes[j].id);
      if (s >= 0.045) { cand[i].push({ j, s }); cand[j].push({ j: i, s }); }
    }
  }
  const emap = new Map();
  cand.forEach((arr, i) => arr.sort((a, b) => b.s - a.s).slice(0, 4).forEach(({ j, s }) => {
    const a = Math.min(i, j), b = Math.max(i, j);
    emap.set(a + '-' + b, { a, b, s });
  }));
  const edges = [...emap.values()];
  const deg = new Array(n).fill(0);
  edges.forEach((e) => { deg[e.a]++; deg[e.b]++; });

  const W = 1000, H = 640;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pos = nodes.map((_, i) => ({ x: W / 2 + Math.cos(i * 2.399) * Math.sqrt(i + 1) * 24 + (rnd() - 0.5) * 20, y: H / 2 + Math.sin(i * 2.399) * Math.sqrt(i + 1) * 24 + (rnd() - 0.5) * 20, dx: 0, dy: 0 }));
  const k = 66;
  let t = 70;
  for (let it = 0; it < 320 && n > 1; it++) {
    pos.forEach((p) => { p.dx = 0; p.dy = 0; });
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y;
        const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
        const f = (k * k) / d;
        pos[i].dx += (dx / d) * f; pos[i].dy += (dy / d) * f;
        pos[j].dx -= (dx / d) * f; pos[j].dy -= (dy / d) * f;
      }
    }
    edges.forEach((e) => {
      const a = pos[e.a], b = pos[e.b];
      const dx = a.x - b.x, dy = a.y - b.y;
      const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const f = ((d * d) / k) * (0.6 + e.s * 2);
      a.dx -= (dx / d) * f; a.dy -= (dy / d) * f;
      b.dx += (dx / d) * f; b.dy += (dy / d) * f;
    });
    pos.forEach((p) => {
      p.dx += (W / 2 - p.x) * 0.9; p.dy += (H / 2 - p.y) * 0.9 * (W / H) * 0.5;
      const d = Math.max(Math.sqrt(p.dx * p.dx + p.dy * p.dy), 0.01);
      const m = Math.min(d, t);
      p.x = Math.max(40, Math.min(W - 40, p.x + (p.dx / d) * m));
      p.y = Math.max(40, Math.min(H - 40, p.y + (p.dy / d) * m));
    });
    t = Math.max(t * 0.985, 1.5);
  }
  S.graph = { ver: S.ver, nodes, edges, deg, pos, W, H };
  return S.graph;
}

function viewConnections() {
  const g = buildGraph();
  const connected = g.deg.filter((d) => d > 0).length;
  const tagCounts = new Map();
  S.memories.forEach((m) => m.tags.forEach((t) => tagCounts.set(t, (tagCounts.get(t) || 0) + 1)));
  const tags = [...tagCounts].sort((a, b) => b[1] - a[1]).slice(0, 24);
  const sel = S.graphSel && g.nodes.findIndex((m) => m.id === S.graphSel);
  const hasSel = sel !== null && sel >= 0 && sel !== false;
  const nb = new Set();
  if (hasSel) g.edges.forEach((e) => { if (e.a === sel) nb.add(e.b); if (e.b === sel) nb.add(e.a); });
  const topLabels = new Set(g.deg.map((d, i) => [d, i]).filter((x) => x[0] > 0).sort((x, y) => y[0] - x[0]).slice(0, g.nodes.length <= 14 ? 14 : 8).map((x) => x[1]));
  const labelFor = (i) => (hasSel ? i === sel || nb.has(i) : topLabels.has(i));
  const svg = `<svg class="graph" viewBox="0 0 ${g.W} ${g.H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Map of connected memories">
    ${g.edges.map((e) => { const dim = hasSel && e.a !== sel && e.b !== sel; const a = g.pos[e.a], b = g.pos[e.b]; return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" class="ge ${dim ? 'dim' : ''}" style="stroke-width:${(1 + e.s * 3).toFixed(1)}"/>`; }).join('')}
    ${g.nodes.map((m, i) => { const p = g.pos[i]; const r = 7 + Math.min(g.deg[i], 6) * 1.6; const dim = hasSel && i !== sel && !nb.has(i); return `<g class="gn ${i === sel ? 'sel' : ''} ${dim ? 'dim' : ''}" data-act="graph-sel" data-id="${esc(m.id)}"><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 12}" fill="transparent"/><circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${KINDS[m.kind].color}"/>${labelFor(i) ? `<text x="${p.x.toFixed(1)}" y="${(p.y + r + 15).toFixed(1)}" text-anchor="middle">${esc(titleOf(m).slice(0, 26))}</text>` : ''}</g>`; }).join('')}
  </svg>`;
  const selM = hasSel ? g.nodes[sel] : null;
  const html = `
    <div class="page-head"><h1>Connections</h1><p class="sub">Memories that share topics are linked automatically — ${connected} of ${g.nodes.length} connected.</p></div>
    ${g.nodes.length < 2 || !g.edges.length
      ? emptyState('No connections yet', 'Add a few memories about the same topics (or share tags) and TRACE will link them here.', !S.memories.length)
      : `<div class="panel graph-wrap">${svg}<div class="legend">${Object.entries(KINDS).map(([k, v]) => `<span><i style="background:${v.color}"></i>${v.plural}</span>`).join('')}</div></div>
         <div class="panel graph-info">${selM ? `
            <div class="eyebrow">Selected</div>
            <button class="mrow flat" data-open="${esc(selM.id)}">${memIcon(selM)}<span class="mbody"><span class="mtitle">${esc(titleOf(selM))}</span><span class="msnip">${esc(nlp.snippet(selM, null, 120))}</span></span></button>
            ${nb.size ? `<div class="eyebrow">Connected to</div><div class="mlist">${[...nb].map((i) => memRow(g.nodes[i])).join('')}</div>` : '<p class="muted">Nothing linked to this one yet.</p>'}`
          : '<p class="muted">Tap a dot to see what it connects to.</p>'}</div>`}
    ${tags.length ? `<div class="sec-head"><h2>Tags</h2></div><div class="chips">${tags.map(([t, c]) => `<button class="chip" data-act="open-tag" data-v="${esc(t)}">#${esc(t)}<i>${c}</i></button>`).join('')}</div>` : ''}`;
  return { html };
}

/* ============================================================ INSIGHTS */
function viewInsights() {
  const ms = S.memories;
  const now = new Date();
  const days = new Set(ms.map((m) => dayKey(m.created_at)));
  let streak = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
  const w0 = weekStart(now);
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const s = new Date(w0); s.setDate(s.getDate() - i * 7);
    const e = new Date(s); e.setDate(e.getDate() + 7);
    weeks.push({ s, n: ms.filter((m) => ts(m.created_at) >= s.getTime() && ts(m.created_at) < e.getTime()).length });
  }
  const thisWk = weeks[7].n, lastWk = weeks[6].n;
  const counts = countKinds();
  const max = Math.max(1, ...Object.keys(KINDS).map((k) => counts[k]));
  const topics = ms.length >= 2 ? nlp.topKeywords(ix(), ms.slice(0, 150).map((m) => m.id), 10) : [];
  const g = ms.length ? buildGraph() : null;
  const linked = g ? g.edges.length : 0;
  const topConn = g ? g.nodes.map((m, i) => ({ m, n: g.deg[i] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 4) : [];
  const ins = insight();
  const wmax = Math.max(1, ...weeks.map((w) => w.n));
  const bars = weeks.map((w, i) => {
    const h = Math.round((w.n / wmax) * 100);
    return `<g><rect x="${i * 44 + 6}" y="${120 - h}" width="30" height="${Math.max(h, 2)}" rx="7" class="bar ${i === 7 ? 'now' : ''}"/><text x="${i * 44 + 21}" y="${112 - h}" text-anchor="middle" class="bn">${w.n || ''}</text><text x="${i * 44 + 21}" y="140" text-anchor="middle" class="bl">${w.s.getDate()}/${w.s.getMonth() + 1}</text></g>`;
  }).join('');

  const html = `
    <div class="page-head"><h1>Insights</h1><p class="sub">${esc(ins.body)}</p></div>
    ${ms.length ? `
    <div class="stats">
      <div class="stat"><b>${ms.length}</b><span>Memories</span></div>
      <div class="stat"><b>${thisWk}</b><span>This week${lastWk ? ` <em class="${thisWk >= lastWk ? 'up' : 'down'}">${thisWk >= lastWk ? '▲' : '▼'} vs ${lastWk}</em>` : ''}</span></div>
      <div class="stat"><b>${streak}</b><span>Day streak</span></div>
      <div class="stat"><b>${linked}</b><span>Connections</span></div>
    </div>
    <div class="cols">
      <div class="panel"><h3>Last 8 weeks</h3><svg class="bars" viewBox="0 0 356 148" role="img" aria-label="Memories captured per week">${bars}</svg></div>
      <div class="panel"><h3>By type</h3>${Object.entries(KINDS).map(([k, v]) => `<div class="hbar"><span class="hl">${ic(v.icon, 16)} ${v.plural}</span><span class="ht"><i style="width:${(counts[k] / max) * 100}%;background:${v.color}"></i></span><b>${counts[k]}</b></div>`).join('')}</div>
    </div>
    <div class="cols">
      <div class="panel"><h3>Top topics</h3>${topics.length ? `<div class="chips">${topics.map((t) => `<button class="chip" data-act="s-q" data-v="${esc(t.label)}">${esc(t.label)}<i>${t.count}</i></button>`).join('')}</div>` : '<p class="muted">Topics appear once you have a few memories.</p>'}</div>
      <div class="panel"><h3>Most connected</h3>${topConn.length ? `<div class="mlist">${topConn.map((x) => memRow(x.m)).join('')}</div>` : '<p class="muted">Add memories on related topics to see links.</p>'}</div>
    </div>` : emptyState('No insights yet', 'Capture a few memories and TRACE will show your streaks, topics and connections.')}`;
  return { html };
}

/* ============================================================ SETTINGS */
function viewSettings() {
  const [cls, label] = SYNC[S.sync] || SYNC.synced;
  const html = `
    <div class="page-head"><h1>Settings</h1></div>
    <section class="panel">
      <h3>Account</h3>
      ${configured
        ? `<div class="kv"><span>Signed in as</span><b>${esc((S.user && S.user.email) || '')}</b></div>`
        : `<div class="note warn"><b>Local-only mode.</b> Your data stays on this device. To enable sign-in and sync across devices, add your Supabase keys to <code>config.js</code> (see the README).</div>`}
      <div class="kv"><span>Name</span><span class="inline"><b>${esc(S.name)}</b> ${configured ? '<button class="link" data-act="edit-name">Edit</button>' : ''}</span></div>
      <div class="kv"><span>Sync</span><span class="sync-pill ${cls}"><i></i><span class="lbl">${label}</span></span></div>
      ${configured ? '<button class="btn ghost" data-act="signout">Sign out</button>' : ''}
    </section>
    <section class="panel">
      <h3>Collections</h3>
      <div class="mlist">${S.collections.map((c) => `<button class="mrow flat" data-act="edit-collection" data-id="${esc(c.id)}"><span class="mico plain">${esc(c.emoji)}</span><span class="mbody"><span class="mtitle">${esc(c.name)}</span></span><span class="mmeta">Edit</span></button>`).join('') || '<p class="muted">No collections.</p>'}</div>
      <button class="btn ghost" data-act="new-collection">${ic('plus', 18)} New collection</button>
    </section>
    <section class="panel">
      <h3>Your data</h3>
      <p class="muted">${S.memories.length} memories · ${S.collections.length} collections. Files and photos are stored privately — only you can open them.</p>
      <button class="btn ghost" data-act="export">Export everything (JSON)</button>
    </section>
    <section class="panel">
      <h3>Install as an app</h3>
      <p class="muted"><b>iPhone / iPad:</b> Safari → Share → Add to Home Screen.<br><b>Android / Chrome:</b> menu → Install app.<br>Paste a screenshot or link anywhere in TRACE to capture it instantly.</p>
    </section>`;
  return { html };
}

const VIEWS = { home: viewHome, search: viewSearch, memories: viewMemories, timeline: viewTimeline, connections: viewConnections, insights: viewInsights, settings: viewSettings };

/* ============================================================ SHEETS */
const sheetRoot = () => $('#sheet-root');

function openSheet(html, { cls = '', onClose } = {}) {
  closeSheet();
  sheetRoot().innerHTML = `<div class="scrim" data-act="close-sheet"></div><div class="sheet ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.classList.add('noscroll');
  S.sheet = { onClose };
  requestAnimationFrame(() => sheetRoot().classList.add('open'));
}

function closeSheet() {
  const s = S.sheet;
  S.sheet = null;
  if (s && s.onClose) { try { s.onClose(); } catch (e) { console.warn(e); } }
  const r = sheetRoot();
  if (r) { r.classList.remove('open'); r.innerHTML = ''; }
  document.body.classList.remove('noscroll');
}

function mountTagBox(container, tags, onChange) {
  const draw = (focus) => {
    container.innerHTML = tags.map((t) => `<span class="tag">#${esc(t)}<button type="button" data-rm="${esc(t)}" aria-label="Remove tag ${esc(t)}">×</button></span>`).join('') + `<input placeholder="${tags.length ? '' : 'Add a tag…'}" aria-label="Add tag" autocapitalize="off" autocomplete="off">`;
    const input = $('input', container);
    const add = () => {
      const parts = input.value.split(/[,\n]+/).map(nlp.normTag).filter(Boolean);
      let changed = false;
      parts.forEach((t) => { if (!tags.includes(t)) { tags.push(t); changed = true; } });
      input.value = '';
      if (changed) { onChange(tags); draw(true); }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
      else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); onChange(tags); draw(true); }
    });
    input.addEventListener('blur', add);
    $$('[data-rm]', container).forEach((b) => b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const i = tags.indexOf(b.dataset.rm);
      if (i >= 0) { tags.splice(i, 1); onChange(tags); draw(); }
    }));
    if (focus) input.focus();
  };
  draw();
  return { add: (t) => { t = nlp.normTag(t); if (t && !tags.includes(t)) { tags.push(t); onChange(tags); draw(); } } };
}

function suggestionsFor(text, tags) {
  if (String(text || '').trim().length < 20) return [];
  const existing = new Set();
  S.memories.forEach((m) => m.tags.forEach((t) => existing.add(t)));
  return nlp.autoTags(text, ix(), { existing, n: 6 }).filter((t) => !tags.includes(t)).slice(0, 5);
}

/* ---------- memory detail ---------- */
function openDetail(id) {
  const m = S.byId.get(id);
  if (!m) return;
  const k = KINDS[m.kind] || KINDS.note;
  let dirty = false, timer = null;
  const saved = (t) => { const el = $('#d-saved'); if (el) el.textContent = t; };
  const saveNow = () => { clearTimeout(timer); if (!dirty) return; dirty = false; saveMemory(m); saved('Saved'); };
  const saveSoon = () => { dirty = true; clearTimeout(timer); timer = setTimeout(saveNow, 700); saved('Editing…'); };

  const rel = nlp.related(ix(), m.id, 5).map((r) => S.byId.get(r.id)).filter(Boolean);
  const summary = (m.content || '').length > 300 ? nlp.summarize(m.content, 2) : '';
  const url = m.kind === 'link' ? safeUrl(m.url) : '';

  let media = '';
  if (m.kind === 'photo') media = `<a class="media" id="d-imgwrap" target="_blank" rel="noopener"><img id="d-img" src="${esc(m.thumb || '')}" alt=""></a>`;
  else if (m.kind === 'voice') media = `<div class="media audio"><audio id="d-audio" controls preload="none"></audio></div>`;
  else if (m.kind === 'file') media = `<div class="filecard">${ic('file', 26)}<span class="mbody"><span class="mtitle">${esc(m.file_name || 'File')}</span><span class="msnip">${m.file_size ? fmtBytes(m.file_size) : ''}</span></span><a class="btn ghost small" id="d-file" target="_blank" rel="noopener" download="${esc(m.file_name || 'file')}" hidden>Open</a></div>`;

  openSheet(`
    <header class="sheet-h">
      <span class="kchip" style="--c:${k.color}">${ic(k.icon, 16)} ${k.label}</span>
      <span class="sdate">${esc(new Date(m.created_at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</span>
      <span class="sp"></span>
      <button class="ibtn ${m.pinned ? 'on' : ''}" id="d-pin" aria-label="Pin">${ic('pin', 19)}</button>
      <button class="ibtn danger" id="d-del" aria-label="Delete">${ic('trash', 19)}</button>
      <button class="ibtn" data-act="close-sheet" aria-label="Close">${ic('close', 19)}</button>
    </header>
    <div class="sheet-b">
      ${media}
      <input class="t-input" id="d-title" value="${esc(m.title)}" placeholder="Title" aria-label="Title">
      ${m.kind === 'link' ? `<div class="urlrow"><input id="d-url" inputmode="url" value="${esc(m.url || '')}" placeholder="https://…" aria-label="Link">${url ? `<a class="btn ghost small" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ''}</div>` : ''}
      <textarea class="area" id="d-content" placeholder="Write something…" aria-label="Content">${esc(m.content)}</textarea>
      ${summary ? `<div class="panel inset"><div class="eyebrow">${ic('spark', 14)} Summary <small>on-device</small></div><p>${esc(summary)}</p></div>` : ''}
      ${configured ? `<button class="btn ghost small ai-btn" id="d-ai">${ic('spark', 16)} AI summary &amp; tags</button><div id="d-aiout"></div>` : ''}
      <div class="field"><label>Tags</label><div class="tagbox" id="d-tags"></div><div class="sugs" id="d-sugs"></div></div>
      <div class="field"><label>Collection</label><select id="d-col"><option value="">None</option>${S.collections.map((c) => `<option value="${esc(c.id)}" ${m.collection_id === c.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`).join('')}</select></div>
      ${rel.length ? `<div class="field"><label>Connected memories</label><div class="mlist">${rel.map((r) => memRow(r)).join('')}</div></div>` : ''}
    </div>
    <footer class="sheet-f"><span class="muted" id="d-saved"></span><button class="btn primary" data-act="close-sheet">Done</button></footer>`, { cls: 'detail', onClose: saveNow });

  const area = $('#d-content');
  const fit = () => { area.style.height = 'auto'; area.style.height = Math.min(area.scrollHeight + 2, window.innerHeight * 0.5) + 'px'; };
  fit();
  area.addEventListener('input', () => { m.content = area.value; fit(); saveSoon(); drawSugs(); });
  $('#d-title').addEventListener('input', (e) => { m.title = e.target.value; saveSoon(); });
  const u = $('#d-url');
  if (u) u.addEventListener('input', (e) => { m.url = e.target.value.trim() || null; saveSoon(); });
  $('#d-col').addEventListener('change', (e) => { m.collection_id = e.target.value || null; saveNow(); dirty = true; saveNow(); });
  $('#d-pin').addEventListener('click', (e) => { m.pinned = !m.pinned; e.currentTarget.classList.toggle('on', m.pinned); dirty = true; saveNow(); });
  $('#d-del').addEventListener('click', () => {
    if (!confirm('Delete this memory? This also removes it from your other devices.')) return;
    dirty = false; clearTimeout(timer);
    removeMemory(m.id);
    closeSheet();
    toast('Deleted');
  });
  const box = mountTagBox($('#d-tags'), m.tags, () => { saveSoon(); drawSugs(); });
  function drawSugs() {
    const el = $('#d-sugs');
    if (!el) return;
    const s = suggestionsFor(m.title + '\n' + m.content, m.tags);
    el.innerHTML = s.length ? `<span class="muted small">Suggested</span>` + s.map((t) => `<button type="button" class="chip soft" data-sug="${esc(t)}">+ ${esc(t)}</button>`).join('') : '';
    $$('[data-sug]', el).forEach((b) => b.addEventListener('click', () => box.add(b.dataset.sug)));
  }
  drawSugs();

  const aiBtn = $('#d-ai');
  if (aiBtn) aiBtn.addEventListener('click', async () => {
    const out = $('#d-aiout');
    aiBtn.disabled = true;
    out.innerHTML = `<div class="panel inset"><div class="ai-think"><i></i><i></i><i></i><span>Reading…</span></div></div>`;
    try {
      const r = await data.ai({ task: 'digest', memory: { kind: m.kind, title: m.title, content: m.content, url: m.url } });
      if (!S.sheet || !$('#d-aiout')) return;
      const newTags = (r.tags || []).filter((t) => !m.tags.includes(t));
      out.innerHTML = `<div class="panel inset"><div class="eyebrow">${ic('spark', 14)} AI summary</div><p>${esc(r.summary)}</p>
        <div class="sugs"><button class="chip soft" id="d-ai-add" type="button">Add to note</button>${newTags.map((t) => `<button class="chip soft" type="button" data-aitag="${esc(t)}">+ ${esc(t)}</button>`).join('')}</div></div>`;
      $('#d-ai-add').addEventListener('click', (e) => {
        m.content = (m.content ? m.content.trimEnd() + '\n\n' : '') + 'Summary: ' + r.summary;
        area.value = m.content; fit(); saveSoon();
        e.currentTarget.remove(); toast('Added to your note');
      });
      $$('[data-aitag]', out).forEach((b) => b.addEventListener('click', () => { box.add(b.dataset.aitag); b.remove(); }));
    } catch (e) {
      if (out.isConnected) out.innerHTML = `<div class="panel inset"><p>${esc(e.message)}</p></div>`;
    }
    aiBtn.disabled = false;
  });

  if (m.file_path) {
    data.fileUrl(m.file_path).then((src) => {
      if (!src || S.sheet === null) return;
      if (m.kind === 'photo') { const im = $('#d-img'); const w = $('#d-imgwrap'); if (im) im.src = src; if (w) w.href = src; }
      if (m.kind === 'voice') { const a = $('#d-audio'); if (a) a.src = src; }
      if (m.kind === 'file') { const a = $('#d-file'); if (a) { a.href = src; a.hidden = false; } }
    });
  }
}

/* ---------- capture ---------- */
let cap = null;
let rec = null;

function openCapture(kind = 'note', preset = {}) {
  const col = S.mem.col && S.mem.col !== 'all' && S.mem.col !== 'none' ? S.mem.col : '';
  cap = { kind, title: '', content: '', url: '', tags: [], col, blob: null, thumb: null, fileName: '', fileType: '', fileSize: 0, previewUrl: '', busy: false, recording: false, live: !isIOS, ...preset };
  openSheet(`
    <header class="sheet-h"><h2>Capture</h2><span class="sp"></span><button class="ibtn" data-act="close-sheet" aria-label="Close">${ic('close', 19)}</button></header>
    <div class="seg scroll" id="cap-seg"></div>
    <div class="sheet-b" id="cap-body"></div>
    <footer class="sheet-f"><span class="muted" id="cap-hint"></span><button class="btn primary" id="cap-save">Save memory</button></footer>`,
    { cls: 'cap', onClose: () => { stopRec(true); if (cap && cap.previewUrl) URL.revokeObjectURL(cap.previewUrl); cap = null; } });
  $('#cap-save').addEventListener('click', saveCapture);
  renderCap();
}

const capHint = (t) => { const el = $('#cap-hint'); if (el) el.textContent = t || ''; };

function resetMedia() {
  if (cap.previewUrl) URL.revokeObjectURL(cap.previewUrl);
  Object.assign(cap, { blob: null, thumb: null, fileName: '', fileType: '', fileSize: 0, previewUrl: '' });
}

function renderCap() {
  if (!cap) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  $('#cap-seg').innerHTML = Object.entries(KINDS).map(([k, v]) => `<button class="${cap.kind === k ? 'on' : ''}" data-cap-kind="${k}">${ic(v.icon, 18)}<span>${v.label}</span></button>`).join('');
  const titleField = `<div class="field"><input class="t-input" id="c-title" value="${esc(cap.title)}" placeholder="Title (optional)" aria-label="Title"></div>`;
  const text = (ph, tall) => `<div class="field"><textarea class="area ${tall ? 'tall' : ''}" id="c-content" placeholder="${ph}" aria-label="Content">${esc(cap.content)}</textarea></div>`;
  let main = '';
  if (cap.kind === 'note' || cap.kind === 'idea') {
    main = titleField + text(cap.kind === 'idea' ? "What's the idea?" : 'Write it down…', true);
  } else if (cap.kind === 'link') {
    main = `<div class="field"><input class="t-input" id="c-url" inputmode="url" autocapitalize="off" autocomplete="off" value="${esc(cap.url)}" placeholder="Paste a link — https://…" aria-label="Link"></div>` + titleField + text('Why are you saving this? (optional)');
  } else if (cap.kind === 'photo') {
    main = `<div class="drop">${cap.previewUrl ? `<img class="preview" src="${esc(cap.previewUrl)}" alt="Selected photo">` : `<div class="drop-empty">${ic('photo', 34)}<p>Add a photo or screenshot</p><span>Paste or drag one in, too</span></div>`}
      <div class="drop-btns"><label class="btn ghost small"><input type="file" id="c-cam" accept="image/*" capture="environment" hidden>Take photo</label><label class="btn ghost small"><input type="file" id="c-img" accept="image/*" hidden>Choose image</label>${cap.blob ? '<button class="btn ghost small" id="c-ocr" type="button">Read text in image</button>' : ''}</div></div>` + titleField + text('Add context or notes (optional)');
  } else if (cap.kind === 'voice') {
    main = `<div class="recorder">
      <button class="rec-btn ${cap.recording ? 'live' : ''}" id="c-rec" type="button" aria-label="${cap.recording ? 'Stop recording' : 'Start recording'}">${cap.recording ? ic('stop', 28) : ic('mic', 30)}</button>
      <div class="rec-time" id="c-time">${rec ? fmtDur(rec.sec) : cap.blob ? '' : '0:00'}</div>
      <p class="muted">${cap.recording ? 'Recording… tap to stop' : cap.blob ? 'Recorded — tap the mic to record again' : 'Tap to start recording'}</p>
      ${cap.previewUrl && !cap.recording ? `<audio controls src="${esc(cap.previewUrl)}"></audio>` : ''}
      ${SR && !cap.recording && !cap.blob ? `<label class="check"><input type="checkbox" id="c-live" ${cap.live ? 'checked' : ''}> Live transcript (beta)</label>` : ''}
    </div>` + titleField + text(SR ? 'Transcript / notes' : 'Notes (optional)');
  } else if (cap.kind === 'file') {
    main = `<div class="drop">${cap.blob ? `<div class="filecard">${ic('file', 26)}<span class="mbody"><span class="mtitle">${esc(cap.fileName)}</span><span class="msnip">${fmtBytes(cap.fileSize)}</span></span></div>` : `<div class="drop-empty">${ic('file', 34)}<p>Add a document or file</p><span>PDF, Word, text, anything up to 25 MB</span></div>`}
      <div class="drop-btns"><label class="btn ghost small"><input type="file" id="c-file" hidden>Choose file</label></div></div>` + titleField + text('Notes about this file (optional)');
  }
  const tail = `<div class="field"><label>Tags</label><div class="tagbox" id="cap-tags"></div><div class="sugs" id="cap-sugs"></div></div>
    <div class="field"><label>Collection</label><select id="cap-col"><option value="">None</option>${S.collections.map((c) => `<option value="${esc(c.id)}" ${cap.col === c.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`).join('')}</select></div>`;
  $('#cap-body').innerHTML = main + tail;

  $$('[data-cap-kind]').forEach((b) => b.addEventListener('click', () => {
    if (cap.kind === b.dataset.capKind) return;
    if (cap.recording) stopRec(true);
    const media = ['photo', 'voice', 'file'];
    if (media.includes(cap.kind) || media.includes(b.dataset.capKind)) resetMedia();
    cap.kind = b.dataset.capKind;
    renderCap();
  }));
  const bindVal = (sel, key, extra) => { const el = $(sel); if (el) el.addEventListener('input', () => { cap[key] = el.value; if (extra) extra(); }); };
  bindVal('#c-title', 'title');
  bindVal('#c-content', 'content', debounce(drawCapSugs, 400));
  bindVal('#c-url', 'url');
  $('#cap-col').addEventListener('change', (e) => { cap.col = e.target.value; });
  const box = mountTagBox($('#cap-tags'), cap.tags, () => drawCapSugs());
  function drawCapSugs() {
    const el = $('#cap-sugs');
    if (!el || !cap) return;
    const s = suggestionsFor(cap.title + '\n' + cap.content, cap.tags);
    el.innerHTML = s.length ? `<span class="muted small">Suggested</span>` + s.map((t) => `<button type="button" class="chip soft" data-sug="${esc(t)}">+ ${esc(t)}</button>`).join('') : '';
    $$('[data-sug]', el).forEach((b) => b.addEventListener('click', () => { box.add(b.dataset.sug); }));
  }
  drawCapSugs();

  const pick = (sel, fn) => { const el = $(sel); if (el) el.addEventListener('change', () => { const f = el.files && el.files[0]; if (f) fn(f); el.value = ''; }); };
  pick('#c-cam', handleImage);
  pick('#c-img', handleImage);
  pick('#c-file', (f) => (f.type.startsWith('image/') ? (cap.kind = 'photo', handleImage(f)) : handleFile(f)));
  const ocr = $('#c-ocr'); if (ocr) ocr.addEventListener('click', runOCR);
  const recBtn = $('#c-rec'); if (recBtn) recBtn.addEventListener('click', () => (cap.recording ? stopRec() : startRec()));
  const live = $('#c-live'); if (live) live.addEventListener('change', () => { cap.live = live.checked; });
}

async function processImage(file, max = 2000, thumbMax = 360) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { bmp = await createImageBitmap(file); }
  const draw = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.drawImage(bmp, 0, 0, w, h);
    return c;
  };
  const sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const full = draw(Math.max(1, Math.round(bmp.width * sc)), Math.max(1, Math.round(bmp.height * sc)));
  const blob = await new Promise((r) => full.toBlob(r, 'image/jpeg', 0.86));
  const tsc = Math.min(1, thumbMax / Math.max(bmp.width, bmp.height));
  const thumb = draw(Math.max(1, Math.round(bmp.width * tsc)), Math.max(1, Math.round(bmp.height * tsc))).toDataURL('image/jpeg', 0.6);
  if (bmp.close) bmp.close();
  return { blob, thumb };
}

async function handleImage(file) {
  if (!cap) return;
  if (!file.type.startsWith('image/')) { toast("That doesn't look like an image."); return; }
  if (file.size > 40 * 1048576) { toast('Image is too large (40 MB max).'); return; }
  cap.busy = true; capHint('Processing image…');
  resetMedia();
  const base = (file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
  try {
    const { blob, thumb } = await processImage(file);
    Object.assign(cap, { blob, thumb, fileName: base + '.jpg', fileType: 'image/jpeg', fileSize: blob.size, previewUrl: URL.createObjectURL(blob) });
  } catch {
    if (file.size > 25 * 1048576) { toast("Couldn't read that image."); cap.busy = false; capHint(''); return; }
    Object.assign(cap, { blob: file, thumb: null, fileName: file.name || 'photo', fileType: file.type, fileSize: file.size, previewUrl: URL.createObjectURL(file) });
  }
  cap.kind = 'photo'; cap.busy = false; capHint('');
  renderCap();
}

async function handleFile(file) {
  if (!cap) return;
  if (file.size > 25 * 1048576) { toast('File is too large (25 MB max).'); return; }
  resetMedia();
  Object.assign(cap, { blob: file, fileName: file.name || 'file', fileType: file.type || 'application/octet-stream', fileSize: file.size });
  if (/^text\//.test(file.type) || /\.(md|txt|csv|json|log|tex)$/i.test(file.name)) {
    try { const t = await file.text(); if (!cap.content) cap.content = t.slice(0, 40000); } catch { /* ignore */ }
  }
  if (!cap.title) cap.title = cap.fileName.replace(/\.[^.]+$/, '');
  cap.kind = 'file';
  renderCap();
}

async function runOCR() {
  if (!cap || !cap.blob) return;
  const btn = $('#c-ocr');
  if (btn) { btn.disabled = true; btn.textContent = 'Reading…'; }
  capHint('Reading text… first run downloads a small model');
  try {
    await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
    const r = await window.Tesseract.recognize(cap.blob, 'eng');
    const t = (r.data.text || '').trim();
    if (t) { cap.content = (cap.content ? cap.content + '\n\n' : '') + t; toast('Text added — now searchable'); }
    else toast('No text found in that image.');
  } catch (e) { toast("Couldn't read text: " + (e.message || e)); }
  capHint('');
  renderCap();
}

/* ---------- voice ---------- */
const fmtDur = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

async function startRec() {
  if (!cap) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast("Recording isn't supported in this browser."); return; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('Microphone access is needed to record.'); return; }
  resetMedia();
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
  const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  const chunks = [];
  rec = { mr, stream, chunks, sec: 0, timer: null, sr: null, discard: false };
  mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  mr.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    clearInterval(rec && rec.timer);
    const r = rec; rec = null;
    if (!r || r.discard || !cap) return;
    const type = mr.mimeType || mime || 'audio/webm';
    const blob = new Blob(chunks, { type });
    const ext = /mp4/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm';
    Object.assign(cap, { blob, fileName: `voice-${dayKey(new Date())}-${pad(new Date().getHours())}${pad(new Date().getMinutes())}.${ext}`, fileType: type.split(';')[0], fileSize: blob.size, previewUrl: URL.createObjectURL(blob), recording: false });
    renderCap();
  };
  mr.start(1000);
  cap.recording = true;
  rec.timer = setInterval(() => {
    rec.sec++;
    const el = $('#c-time'); if (el) el.textContent = fmtDur(rec.sec);
    if (rec.sec >= 900) stopRec();
  }, 1000);
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR && cap.live) {
    try {
      const sr = new SR();
      sr.continuous = true; sr.interimResults = false; sr.lang = navigator.language || 'en-US';
      sr.onresult = (e) => {
        let add = '';
        for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) add += e.results[i][0].transcript + ' ';
        if (add && cap) { cap.content = (cap.content ? cap.content.trimEnd() + ' ' : '') + add.trim(); const ta = $('#c-content'); if (ta) ta.value = cap.content; }
      };
      sr.onend = () => { if (rec && rec.sr === sr && cap && cap.recording) { try { sr.start(); } catch { /* ignore */ } } };
      sr.onerror = () => {};
      sr.start();
      rec.sr = sr;
    } catch { /* transcript is optional */ }
  }
  renderCap();
}

function stopRec(discard = false) {
  if (!rec) { if (cap) cap.recording = false; return; }
  rec.discard = discard;
  if (rec.sr) { try { const s = rec.sr; rec.sr = null; s.stop(); } catch { /* ignore */ } }
  if (cap) cap.recording = false;
  try { if (rec.mr.state !== 'inactive') rec.mr.stop(); } catch { /* ignore */ }
  if (discard) { rec.stream.getTracks().forEach((t) => t.stop()); clearInterval(rec.timer); rec = null; }
}

/* ---------- save capture ---------- */
function autoTitle(m) {
  const line = String(m.content || '').split('\n').find((l) => l.trim());
  if (line) { const t = line.trim(); return t.length > 60 ? t.slice(0, 60).trimEnd() + '…' : t; }
  const when = new Date(m.created_at);
  if (m.kind === 'link') return domainOf(m.url);
  if (m.kind === 'photo') return `Photo · ${fmtTime(when)}`;
  if (m.kind === 'voice') return `Voice memo · ${when.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${fmtTime(when)}`;
  if (m.kind === 'file') return (m.file_name || 'File').replace(/\.[^.]+$/, '');
  return 'Untitled';
}

async function saveCapture() {
  const c = cap;
  if (!c || c.busy) return;
  if (c.recording) { toast('Stop the recording first.'); return; }
  const kind = c.kind;
  const content = c.content.trim();
  let url = null;
  if (kind === 'link') {
    url = safeUrl(c.url);
    if (!url) { toast('Enter a valid link.'); const u = $('#c-url'); if (u) u.focus(); return; }
  } else if ((kind === 'note' || kind === 'idea') && !content && !c.title.trim()) {
    toast('Write something first.'); return;
  } else if (['photo', 'voice', 'file'].includes(kind) && !c.blob) {
    toast(kind === 'photo' ? 'Add a photo first.' : kind === 'voice' ? 'Record something first.' : 'Choose a file first.'); return;
  }
  const id = uid();
  const now = new Date().toISOString();
  const m = { id, user_id: S.user.id, kind, title: c.title.trim(), content, url, tags: [], collection_id: c.col || null, file_path: null, file_name: null, file_type: null, file_size: null, thumb: null, pinned: false, created_at: now, updated_at: now };

  c.busy = true;
  const btn = $('#cap-save');
  if (btn) { btn.disabled = true; btn.textContent = c.blob ? 'Uploading…' : 'Saving…'; }
  if (c.blob) {
    const path = `${S.user.id}/${id}/${safeName(c.fileName)}`;
    try { await data.upload(path, c.blob, c.fileType); }
    catch (e) {
      toast('Upload failed: ' + (e.message || e));
      c.busy = false;
      const b = $('#cap-save'); if (b) { b.disabled = false; b.textContent = 'Save memory'; }
      return;
    }
    Object.assign(m, { file_path: path, file_name: c.fileName, file_type: c.fileType, file_size: c.fileSize, thumb: c.thumb || null });
  }
  let tags = c.tags.map(nlp.normTag).filter(Boolean);
  if (!tags.length) {
    const body = (m.title + '\n' + m.content).trim();
    const hashtags = [...body.matchAll(/#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)].map((x) => nlp.normTag(x[1]));
    tags = hashtags.length ? hashtags.slice(0, 5) : body.length >= 24 ? nlp.autoTags(body, ix()).slice(0, 3) : [];
  }
  m.tags = [...new Set(tags)];
  if (!m.title) m.title = autoTitle(m);
  saveMemory(m);
  closeSheet();
  toast('Saved to TRACE');
}

/* ---------- collections / misc sheets ---------- */
function openCollectionSheet(id) {
  const c = id ? S.collections.find((x) => x.id === id) : null;
  const emojis = ['📖', '💡', '🏔️', '👥', '🎯', '🧪', '🎨', '🎧', '💼', '🌱', '✈️', '🍜'];
  let emoji = c ? c.emoji : emojis[S.collections.length % emojis.length];
  openSheet(`
    <header class="sheet-h"><h2>${c ? 'Edit collection' : 'New collection'}</h2><span class="sp"></span><button class="ibtn" data-act="close-sheet" aria-label="Close">${ic('close', 19)}</button></header>
    <div class="sheet-b">
      <div class="field"><label>Name</label><input class="t-input" id="col-name" value="${esc(c ? c.name : '')}" placeholder="e.g. Biology notes" maxlength="40"></div>
      <div class="field"><label>Icon</label><div class="emojis" id="col-emojis">${emojis.map((e) => `<button type="button" class="emo ${e === emoji ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
        <input class="t-input small" id="col-emoji" value="${esc(emoji)}" maxlength="8" aria-label="Custom emoji" style="max-width:120px;margin-top:10px"></div>
    </div>
    <footer class="sheet-f">${c ? '<button class="btn danger-ghost" id="col-del">Delete</button>' : '<span></span>'}<button class="btn primary" id="col-save">Save</button></footer>`);
  const setEmoji = (e) => { emoji = e; $('#col-emoji').value = e; $$('#col-emojis .emo').forEach((b) => b.classList.toggle('on', b.dataset.e === e)); };
  $$('#col-emojis .emo').forEach((b) => b.addEventListener('click', () => setEmoji(b.dataset.e)));
  $('#col-emoji').addEventListener('input', (e) => { emoji = firstGlyph(e.target.value); $$('#col-emojis .emo').forEach((b) => b.classList.toggle('on', b.dataset.e === emoji)); });
  $('#col-save').addEventListener('click', () => {
    const name = $('#col-name').value.trim();
    if (!name) { toast('Give it a name.'); return; }
    const now = new Date().toISOString();
    if (c) { c.name = name; c.emoji = firstGlyph(emoji); saveCollection(c); }
    else saveCollection({ id: uid(), user_id: S.user.id, name, emoji: firstGlyph(emoji), created_at: now, updated_at: now });
    closeSheet();
  });
  const del = $('#col-del');
  if (del) del.addEventListener('click', () => {
    if (!confirm(`Delete “${c.name}”? Its memories are kept, just unsorted.`)) return;
    S.memories.filter((m) => m.collection_id === c.id).forEach((m) => { m.collection_id = null; saveMemory(m); });
    S.collections = S.collections.filter((x) => x.id !== c.id);
    data.queue({ t: 'delc', id: c.id });
    if (S.mem.col === c.id) S.mem.col = 'all';
    closeSheet();
    afterChange();
  });
}

function openMore() {
  openSheet(`
    <header class="sheet-h"><h2>More</h2><span class="sp"></span><button class="ibtn" data-act="close-sheet" aria-label="Close">${ic('close', 19)}</button></header>
    <div class="sheet-b more-list">
      <a class="mrow flat" href="#/connections" data-act="close-sheet">${`<span class="mico plain">${ic('graph', 20)}</span>`}<span class="mbody"><span class="mtitle">Connections</span><span class="msnip">See how your memories link up</span></span></a>
      <a class="mrow flat" href="#/insights" data-act="close-sheet"><span class="mico plain">${ic('chart', 20)}</span><span class="mbody"><span class="mtitle">Insights</span><span class="msnip">Streaks, topics and trends</span></span></a>
      <a class="mrow flat" href="#/settings" data-act="close-sheet"><span class="mico plain">${ic('sliders', 20)}</span><span class="mbody"><span class="mtitle">Settings</span><span class="msnip">Account, sync and export</span></span></a>
    </div>`, { cls: 'small' });
}

function openPasswordSheet() {
  openSheet(`
    <header class="sheet-h"><h2>Set a new password</h2></header>
    <div class="sheet-b"><div class="field"><input class="t-input" id="np" type="password" autocomplete="new-password" placeholder="New password (6+ characters)"></div><div class="auth-msg" id="np-msg"></div></div>
    <footer class="sheet-f"><button class="btn ghost" data-act="close-sheet">Later</button><button class="btn primary" id="np-save">Save password</button></footer>`, { cls: 'small' });
  $('#np-save').addEventListener('click', async () => {
    const pw = $('#np').value;
    if (pw.length < 6) { $('#np-msg').textContent = 'Use at least 6 characters.'; return; }
    const { error } = await data.auth.setPassword(pw);
    if (error) { $('#np-msg').textContent = error.message; return; }
    closeSheet(); toast('Password updated');
  });
}

/* ============================================================ AUTH */
function renderAuth(mode = 'signin', note = '') {
  S.authMode = mode;
  $('#auth').innerHTML = `
    <div class="auth-card">
      <div class="auth-logo"><img src="icon.svg" width="64" height="64" alt=""><div class="auth-word">TRACE<span>.</span></div><p>Your life. Searchable.</p></div>
      <div class="seg two"><button type="button" class="${mode === 'signin' ? 'on' : ''}" data-act="auth-mode" data-v="signin">Sign in</button><button type="button" class="${mode === 'signup' ? 'on' : ''}" data-act="auth-mode" data-v="signup">Create account</button></div>
      <form id="auth-form" novalidate>
        ${mode === 'signup' ? `<label class="fl"><span>Name</span><input name="name" autocomplete="name" placeholder="What should we call you?"></label>` : ''}
        <label class="fl"><span>Email</span><input name="email" type="email" autocomplete="email" inputmode="email" autocapitalize="off" placeholder="you@example.com"></label>
        <label class="fl"><span>Password</span><input name="password" type="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" placeholder="At least 6 characters"></label>
        <div class="auth-msg" id="auth-msg" role="status">${esc(note || '')}</div>
        <button class="btn primary wide" type="submit">${mode === 'signup' ? 'Create account' : 'Sign in'}</button>
      </form>
      <div class="auth-alt">
        <button type="button" class="btn ghost wide" data-act="magic">Email me a magic link</button>
        <button type="button" class="btn ghost wide" data-act="google">${ic('google', 18)} Continue with Google</button>
      </div>
      ${mode === 'signin' ? `<button type="button" class="link center" data-act="forgot">Forgot password?</button>` : ''}
      <p class="fine">Use the same account on every device — your memories sync automatically.</p>
    </div>`;
}
const authMsg = (t, ok) => { const el = $('#auth-msg'); if (el) { el.textContent = t; el.className = 'auth-msg ' + (ok ? 'ok' : ''); } };
const friendly = (e) => (/invalid login/i.test(e.message) ? "That email and password don't match." : /already registered/i.test(e.message) ? 'That email already has an account — try signing in.' : /rate limit/i.test(e.message) ? 'Too many attempts. Please wait a minute and try again.' : e.message || 'Something went wrong.');

async function submitAuth(form) {
  const fd = new FormData(form);
  const email = String(fd.get('email') || '').trim();
  const password = String(fd.get('password') || '');
  if (!/^\S+@\S+\.\S+$/.test(email)) return authMsg('Enter a valid email address.');
  if (password.length < 6) return authMsg('Password must be at least 6 characters.');
  const btn = $('button[type=submit]', form);
  btn.disabled = true;
  authMsg('One moment…', true);
  try {
    if (S.authMode === 'signup') {
      const { data: d, error } = await data.auth.signUp(email, password, String(fd.get('name') || '').trim());
      if (error) throw error;
      if (!d.session) authMsg('Check your email to confirm your account, then sign in.', true);
    } else {
      const { error } = await data.auth.signIn(email, password);
      if (error) throw error;
    }
  } catch (e) { authMsg(friendly(e)); }
  btn.disabled = false;
}

async function authAction(kind) {
  const email = String(($('#auth-form input[name=email]') || {}).value || '').trim();
  try {
    if (kind === 'google') {
      const { error } = await data.auth.google();
      if (error) throw error;
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) return authMsg('Enter your email above first.');
    if (kind === 'magic') {
      authMsg('Sending…', true);
      const { error } = await data.auth.magicLink(email);
      if (error) throw error;
      authMsg('Magic link sent — check your email on this device.', true);
    } else if (kind === 'forgot') {
      authMsg('Sending…', true);
      const { error } = await data.auth.reset(email);
      if (error) throw error;
      authMsg('Password reset email sent.', true);
    }
  } catch (e) { authMsg(friendly(e)); }
}

/* ============================================================ events */
function exportJson() {
  const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), collections: S.collections, memories: S.memories.map(({ thumb, ...m }) => m) }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `trace-export-${dayKey(new Date())}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

function act(name, el) {
  const v = el.dataset.v;
  switch (name) {
    case 'capture': openCapture('note'); break;
    case 'close-sheet': closeSheet(); break;
    case 'more': openMore(); break;
    case 'new-collection': openCollectionSheet(); break;
    case 'edit-collection': openCollectionSheet(el.dataset.id); break;
    case 'open-collection': S.mem.col = el.dataset.id; S.mem.kind = 'all'; S.mem.tag = null; S.mem.limit = 60; nav('memories'); break;
    case 'open-tag': S.mem.tag = v; S.mem.col = 'all'; S.mem.kind = 'all'; S.mem.limit = 60; nav('memories'); break;
    case 'resurface-next': S.resurface++; render(); break;
    case 'mem-kind': S.mem.kind = v; S.mem.limit = 60; render(); break;
    case 'mem-layout': S.mem.layout = v; render(); break;
    case 'mem-tag-clear': S.mem.tag = null; render(); break;
    case 'mem-more': S.mem.limit += 60; render(); break;
    case 'tl-kind': S.tl.kind = v; S.tl.limit = 80; render(); break;
    case 'tl-more': S.tl.limit += 80; render(); break;
    case 's-kind': if (v === 'all') S.search.kinds.clear(); else if (S.search.kinds.has(v)) S.search.kinds.delete(v); else S.search.kinds.add(v); updateSearch(); break;
    case 's-range': S.search.range = v || null; updateSearch(); break;
    case 's-off': S.search.off.add(v); updateSearch(); break;
    case 's-more': S.search.limit = (S.search.limit || 40) + 40; updateSearch(); break;
    case 's-clear-recent': try { localStorage.removeItem('trace.recent'); } catch { /* ignore */ } updateSearch(); break;
    case 's-q': S.search.q = v; S.search.kinds.clear(); S.search.range = null; S.search.off.clear(); pushRecent(v); if (S.route === 'search') { const q = $('#q'); if (q) q.value = v; updateSearch(); } else nav('search'); break;
    case 'ai-ask': askAI(); break;
    case 'graph-sel': S.graphSel = S.graphSel === el.dataset.id ? null : el.dataset.id; render(); break;
    case 'auth-mode': { const em = ($('#auth-form input[name=email]') || {}).value || ''; renderAuth(v); const f = $('#auth-form input[name=email]'); if (f) f.value = em; break; }
    case 'magic': case 'google': case 'forgot': authAction(name); break;
    case 'signout': if (confirm('Sign out of TRACE on this device?')) data.auth.signOut(); break;
    case 'export': exportJson(); break;
    case 'edit-name': { const n = prompt('Your name', S.name); if (n && n.trim()) data.auth.setName(n.trim()).then(({ error }) => { if (error) toast(error.message); }); break; }
    default: break;
  }
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-open],[data-act]');
  if (!t) return;
  if (t.dataset.open) {
    if (S.route === 'search') pushRecent(S.search.q);
    openDetail(t.dataset.open);
    return;
  }
  const name = t.dataset.act;
  if (t.tagName === 'A' && name === 'close-sheet') { closeSheet(); return; }
  e.preventDefault && t.tagName !== 'A' && e.preventDefault();
  act(name, t);
});

document.addEventListener('change', (e) => {
  const t = e.target.closest('[data-change]');
  if (!t) return;
  if (t.dataset.change === 'mem-col') { S.mem.col = t.value; S.mem.limit = 60; render(); }
  if (t.dataset.change === 'mem-sort') { S.mem.sort = t.value; render(); }
});

document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.id === 'auth-form') { e.preventDefault(); submitAuth(f); return; }
  const kind = f.dataset && f.dataset.form;
  if (!kind) return;
  e.preventDefault();
  const q = String(new FormData(f).get('q') || '').trim();
  if (kind === 'home-search') {
    S.search.q = q; S.search.kinds.clear(); S.search.range = null; S.search.off.clear();
    pushRecent(q);
    nav('search');
  } else if (kind === 'search') {
    pushRecent(q);
    const inp = $('#q'); if (inp) inp.blur();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && S.sheet) closeSheet();
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && S.user) { e.preventDefault(); nav('search'); setTimeout(() => { const q = $('#q'); if (q) q.focus(); }, 50); }
});

// Paste a screenshot / link / text anywhere to capture it.
document.addEventListener('paste', (e) => {
  if (!S.user) return;
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  const img = [...((e.clipboardData && e.clipboardData.files) || [])].find((f) => f.type.startsWith('image/'));
  if (img) { e.preventDefault(); if (!cap) openCapture('photo'); handleImage(img); return; }
  if (typing || cap) return;
  const txt = ((e.clipboardData && e.clipboardData.getData('text')) || '').trim();
  if (!txt) return;
  e.preventDefault();
  if (/^https?:\/\/\S+$/i.test(txt)) openCapture('link', { url: txt }); else openCapture('note', { content: txt });
});

document.addEventListener('dragover', (e) => { if (cap) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!cap) return;
  e.preventDefault();
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) (f.type.startsWith('image/') ? handleImage(f) : handleFile(f));
});

window.addEventListener('hashchange', () => { if (S.user) onHash(); });
// Local-only mode: keep two open tabs from overwriting each other.
window.addEventListener('storage', (e) => {
  if (configured || !S.user || e.key !== 'trace.cache.' + S.user.id || !e.newValue) return;
  try {
    const c = JSON.parse(e.newValue);
    setMemories((c.memories || []).map(normMem));
    S.collections = (c.collections || []).map(normCol);
    if (S.route === 'search') updateSearch(); else render();
  } catch { /* ignore */ }
});
window.addEventListener('pagehide', () => { if (S.user) data.saveCache({ memories: S.memories, collections: S.collections }); });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (S.user && configured && Date.now() - hiddenAt > 20000) { data.subscribe(); syncNow(true); }
});
window.addEventListener('online', () => { if (S.user && configured) syncNow(true); });

/* ============================================================ boot */
async function main() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  // surface auth errors that come back in the URL (expired magic link, OAuth failure…)
  const hp = new URLSearchParams(location.hash.replace(/^#/, ''));
  const urlErr = hp.get('error_description');
  if (urlErr) history.replaceState(null, '', location.pathname + location.search);

  try {
    await data.init({
      onAuth: handleAuth,
      onSync,
      onRemote,
      onProblem: (msg) => toast(msg, 6000),
    });
  } catch (e) {
    console.error(e);
    $('#boot-sub').innerHTML = `Couldn't start — check your connection.<br><button class="btn primary" onclick="location.reload()" style="margin-top:14px">Try again</button>`;
    return;
  }
  if (urlErr) setTimeout(() => showAuth(urlErr.replace(/\+/g, ' ')), 50);
  // safety net in case the auth listener never reports
  setTimeout(async () => {
    if (!$('#boot').hidden && !S.user) {
      const s = await data.getSession();
      handleAuth('INITIAL_SESSION', s);
    }
  }, 5000);
}
main();
