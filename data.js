// data.js — storage + sync layer.
//
//  • Cloud mode (config.js filled in): Supabase auth, Postgres, private file storage and realtime.
//    Every change is applied locally first, then pushed through an offline-safe outbox, so the app
//    keeps working with no connection and catches up on its own.
//  • Local mode (config.js empty): same API, but everything stays on this device.

import { CONFIG } from './config.js';

export const configured = !!(
  CONFIG.SUPABASE_URL &&
  CONFIG.SUPABASE_ANON_KEY &&
  /^https?:\/\//.test(CONFIG.SUPABASE_URL)
);

const BUCKET = 'trace-files';
const LOCAL_USER = { id: 'local-device', email: '', user_metadata: { name: 'You' } };

let sb = null;
let H = {};
let uid = null;
let channel = null;
let outbox = [];
let running = false;
let retryTimer = null;
const urlCache = new Map();

const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const setSync = (s) => H.onSync && H.onSync(s);
const redirect = () => location.origin + location.pathname;

/* ------------------------------------------------ IndexedDB (local-mode files) */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('trace-local', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('files', mode);
    const req = fn(tx.objectStore('files'));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
  });
}
const idbPut = (k, v) => idbOp('readwrite', (s) => s.put(v, k));
const idbGet = (k) => idbOp('readonly', (s) => s.get(k));
const idbDel = (k) => idbOp('readwrite', (s) => s.delete(k));

/* ------------------------------------------------------------------ outbox */
const opKey = (op) => op.t.slice(-1) + ':' + (op.row ? op.row.id : op.id); // m:<id> | c:<id>
const saveOutbox = () => jset('trace.outbox.' + uid, outbox);

function isNetworkError(e) {
  if (!e) return false;
  if (!navigator.onLine) return true;
  const msg = String(e.message || e);
  return e.name === 'TypeError' || e.status === 0 || /fetch|network|load failed|timeout|timed out|offline|jwt/i.test(msg);
}

function noTables(e) {
  return e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message || ''));
}

async function runOp(op) {
  let error = null;
  if (op.t === 'upm') ({ error } = await sb.from('memories').upsert(op.row, { onConflict: 'id' }));
  else if (op.t === 'upc') ({ error } = await sb.from('collections').upsert(op.row, { onConflict: 'id' }));
  else if (op.t === 'delm') {
    ({ error } = await sb.from('memories').delete().eq('id', op.id));
    if (!error && op.path) { try { await sb.storage.from(BUCKET).remove([op.path]); } catch { /* ignore */ } }
  } else if (op.t === 'delc') ({ error } = await sb.from('collections').delete().eq('id', op.id));
  return error;
}

async function flush() {
  if (!sb || !uid || running) return;
  if (!outbox.length) { setSync('synced'); return; }
  running = true;
  setSync('syncing');
  try {
    while (outbox.length) {
      const op = outbox[0];
      let err;
      try { err = await runOp(op); } catch (e) { err = e; }
      if (err) {
        if (isNetworkError(err)) {
          setSync(navigator.onLine ? 'error' : 'offline');
          clearTimeout(retryTimer);
          retryTimer = setTimeout(flush, 15000);
          return;
        }
        console.warn('TRACE sync: dropping op', op, err);
        if (H.onProblem) H.onProblem(noTables(err) ? 'Database tables not found — run schema.sql in Supabase.' : 'A change could not be saved: ' + (err.message || err));
      }
      const i = outbox.indexOf(op);
      if (i >= 0) outbox.splice(i, 1);
      saveOutbox();
    }
    setSync('synced');
  } finally {
    running = false;
  }
}

/* --------------------------------------------------------------------- API */
export const data = {
  configured,
  LOCAL_USER,

  async init(handlers) {
    H = handlers || {};
    if (!configured) {
      setTimeout(() => H.onAuth('INITIAL_SESSION', { user: LOCAL_USER }), 0);
      return;
    }
    const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = mod.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
    sb.auth.onAuthStateChange((event, session) => H.onAuth(event, session));
  },

  async getSession() {
    if (!sb) return { user: LOCAL_USER };
    const { data: d } = await sb.auth.getSession();
    return d && d.session;
  },

  begin(userId) {
    uid = userId;
    outbox = jget('trace.outbox.' + uid, []);
    setSync(configured ? (navigator.onLine ? 'synced' : 'offline') : 'local');
    window.addEventListener('online', flush);
  },

  end(clear = false) {
    if (channel && sb) { try { sb.removeChannel(channel); } catch { /* ignore */ } }
    channel = null;
    if (clear && uid && !outbox.length) {
      try { localStorage.removeItem('trace.cache.' + uid); } catch { /* ignore */ }
    }
    window.removeEventListener('online', flush);
    uid = null;
    outbox = [];
    urlCache.clear();
  },

  loadCache() { return jget('trace.cache.' + uid, null); },
  saveCache(obj) {
    if (!jset('trace.cache.' + uid, obj)) {
      // storage is full: keep the data, drop the (re-fetchable) thumbnails
      jset('trace.cache.' + uid, { ...obj, memories: obj.memories.map((m) => ({ ...m, thumb: null })) });
    }
  },

  pendingIds() {
    return new Set(outbox.map((o) => (o.row ? o.row.id : o.id)));
  },
  pendingCount: () => outbox.length,

  // Fetch from the cloud. With `since`, only rows changed after it (plus all ids, to spot deletions).
  async fetch(since) {
    if (!sb) {
      const c = this.loadCache() || { memories: [], collections: [] };
      return { memories: c.memories, collections: c.collections, full: true };
    }
    try {
      await flush();
      const memories = [];
      for (let from = 0; ; from += 1000) {
        let q = sb.from('memories').select('*').order('created_at', { ascending: false }).range(from, from + 999);
        if (since) q = q.gt('updated_at', since);
        const { data: rows, error } = await q;
        if (error) throw error;
        memories.push(...rows);
        if (rows.length < 1000) break;
      }
      const { data: cols, error: e2 } = await sb.from('collections').select('*').order('created_at');
      if (e2) throw e2;
      let ids = null;
      if (since) {
        ids = new Set();
        for (let from = 0; ; from += 1000) {
          const { data: rows, error } = await sb.from('memories').select('id').range(from, from + 999);
          if (error) throw error;
          rows.forEach((r) => ids.add(r.id));
          if (rows.length < 1000) break;
        }
      }
      setSync(outbox.length ? 'syncing' : 'synced');
      return { memories, collections: cols, full: !since, ids };
    } catch (e) {
      console.warn('TRACE fetch failed', e);
      if (noTables(e)) { if (H.onProblem) H.onProblem('Database tables not found — run schema.sql in Supabase.'); setSync('error'); }
      else setSync(navigator.onLine ? 'error' : 'offline');
      return null;
    }
  },

  // op: {t:'upm'|'upc', row} | {t:'delm', id, path?} | {t:'delc', id}
  queue(op) {
    if (!sb) {
      if (op.t === 'delm' && op.path) idbDel(op.path).catch(() => {});
      return;
    }
    const start = running ? 1 : 0;
    const key = opKey(op);
    if (op.t === 'upm' || op.t === 'upc') {
      for (let i = start; i < outbox.length; i++) {
        if (outbox[i].t === op.t && opKey(outbox[i]) === key) { outbox[i] = op; saveOutbox(); return flush(); }
      }
    } else {
      outbox = outbox.filter((o, i) => i < start || !(o.t.startsWith('up') && o.t.slice(-1) === op.t.slice(-1) && opKey(o) === key));
    }
    outbox.push(op);
    saveOutbox();
    flush();
  },

  flush,

  /* ---- files ---- */
  async upload(path, blob, type) {
    if (!sb) { await idbPut(path, blob); return; }
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: type || 'application/octet-stream', upsert: true });
    if (error) throw error;
  },

  async fileUrl(path) {
    if (!path) return null;
    if (!sb) {
      const b = await idbGet(path);
      return b ? URL.createObjectURL(b) : null;
    }
    const c = urlCache.get(path);
    if (c && c.exp > Date.now() + 60000) return c.url;
    const { data: d, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
    if (error || !d) return null;
    urlCache.set(path, { url: d.signedUrl, exp: Date.now() + 3600000 });
    return d.signedUrl;
  },

  /* ---- AI (Supabase Edge Function "ask"; the Claude key lives there, never in the browser) ---- */
  async ai(body) {
    if (!sb) throw new Error('AI needs sign-in. Add your Supabase keys first (see the README).');
    if (!navigator.onLine) throw new Error("You're offline. AI needs a connection.");
    const { data: d, error } = await sb.functions.invoke('ask', { body });
    if (error) {
      let msg = error.message || 'AI request failed.';
      const res = error.context;
      if (res && typeof res.json === 'function') {
        try { const j = await res.json(); if (j && j.error) msg = j.error; } catch { /* keep default */ }
        if (res.status === 404) msg = 'AI isn\'t set up yet. Deploy the "ask" function (README, step 6).';
      } else if (error.name === 'FunctionsFetchError') {
        msg = "Couldn't reach the AI service. Check your connection, and that the \"ask\" function is deployed.";
      }
      throw new Error(msg);
    }
    if (d && d.error) throw new Error(d.error);
    return d;
  },

  /* ---- realtime ---- */
  subscribe() {
    if (!sb || !uid) return;
    if (channel) { try { sb.removeChannel(channel); } catch { /* ignore */ } }
    const filter = `user_id=eq.${uid}`;
    const handler = (table) => (p) =>
      H.onRemote && H.onRemote({ table, type: p.eventType, row: p.new, id: (p.old && p.old.id) || (p.new && p.new.id) });
    channel = sb
      .channel('trace-' + uid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'memories', filter }, handler('memories'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'collections', filter }, handler('collections'))
      .subscribe();
  },

  /* ---- auth ---- */
  auth: {
    signUp: (email, password, name) => sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: redirect() } }),
    signIn: (email, password) => sb.auth.signInWithPassword({ email, password }),
    magicLink: (email) => sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } }),
    google: () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect() } }),
    reset: (email) => sb.auth.resetPasswordForEmail(email, { redirectTo: redirect() }),
    setPassword: (password) => sb.auth.updateUser({ password }),
    setName: (name) => sb.auth.updateUser({ data: { name } }),
    signOut: () => sb.auth.signOut(),
  },
};
