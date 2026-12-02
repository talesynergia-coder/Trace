// nlp.js — TRACE's on-device "AI": no servers, no API keys, nothing leaves the device.
// Tokenising + tf-idf index, related memories, auto-tags, extractive summaries and
// natural-language search ("photos from last week", "what did I save about calculus?").

const STOP = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by can cannot could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not of off on once only or other ought our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves get got one two like really still even much many us via vs etc don didn isn doesn won ll ve re`
    .split(/\s+/)
);
// extra words that only make sense in a *query*
const QSTOP = new Set(
  `find show tell remember looking look search searching saved save about please give list anything everything something stuff things thing`.split(/\s+/)
);

const WORD_SPLIT = /[^\p{L}\p{N}\p{M}]+/u;
const DISPLAY = new Map(); // stem -> nicest raw form seen

export function stem(w) {
  if (w.length < 4 || !/^[a-z]+$/.test(w)) return w;
  if (w.endsWith('ies') && w.length > 4) w = w.slice(0, -3) + 'y';
  else if (/(ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  return w;
}

export function tokens(text, { query = false } = {}) {
  const out = [];
  for (const raw of String(text || '').toLowerCase().split(WORD_SPLIT)) {
    if (raw.length < 2) continue;
    if (/^\d+$/.test(raw) && raw.length < 4) continue;
    if (STOP.has(raw) || (query && QSTOP.has(raw))) continue;
    out.push({ raw, stem: stem(raw) });
  }
  return out;
}

export function display(stemWord) {
  return DISPLAY.get(stemWord) || stemWord;
}
function noteDisplay(s, raw) {
  const cur = DISPLAY.get(s);
  if (!cur || raw.length < cur.length) DISPLAY.set(s, raw);
}

function urlWords(url) {
  if (!url) return '';
  try {
    const u = new URL(url);
    return (u.hostname.replace(/^www\./, '').replace(/\.[a-z]{2,}$/i, '') + ' ' + decodeURIComponent(u.pathname)).replace(/[-_/.]+/g, ' ');
  } catch {
    return String(url);
  }
}

/* ------------------------------------------------------------------ index */

const docCache = new Map(); // id -> {ver, tf}

function termFreq(m) {
  const tf = new Map();
  const add = (text, wt) => {
    for (const { raw, stem: s } of tokens(text)) {
      tf.set(s, (tf.get(s) || 0) + wt);
      noteDisplay(s, raw);
    }
  };
  add(m.title, 3);
  for (const t of m.tags || []) add(String(t).replace(/[-_]/g, ' '), 3);
  add(String(m.content || '').slice(0, 60000), 1);
  add(urlWords(m.url), 1);
  add(m.file_name, 1);
  return tf;
}

export function buildIndex(memories) {
  const docs = new Map();
  const df = new Map();
  const tags = new Map();
  for (const m of memories) {
    let d = docCache.get(m.id);
    if (!d || d.ver !== m.updated_at) {
      d = { ver: m.updated_at, tf: termFreq(m) };
      docCache.set(m.id, d);
    }
    docs.set(m.id, d);
    tags.set(m.id, new Set((m.tags || []).map((t) => String(t).toLowerCase())));
    for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  }
  const N = Math.max(memories.length, 1);
  const idf = (t) => Math.log(1 + N / (df.get(t) || 1));
  const vecs = new Map();
  const norms = new Map();
  for (const [id, d] of docs) {
    const v = new Map();
    let sq = 0;
    for (const [t, c] of d.tf) {
      const w = (1 + Math.log(c)) * idf(t);
      v.set(t, w);
      sq += w * w;
    }
    vecs.set(id, v);
    norms.set(id, Math.sqrt(sq) || 1);
  }
  return { N, df, idf, docs, vecs, norms, tags };
}

function cosine(ix, a, b) {
  const va = ix.vecs.get(a);
  const vb = ix.vecs.get(b);
  if (!va || !vb) return 0;
  const [s, l] = va.size < vb.size ? [va, vb] : [vb, va];
  let dot = 0;
  for (const [t, w] of s) {
    const w2 = l.get(t);
    if (w2) dot += w * w2;
  }
  return dot / (ix.norms.get(a) * ix.norms.get(b));
}

export function similarity(ix, a, b) {
  const ta = ix.tags.get(a);
  const tb = ix.tags.get(b);
  let shared = 0;
  if (ta && tb) for (const t of ta) if (tb.has(t)) shared++;
  return cosine(ix, a, b) + 0.15 * Math.min(shared, 3);
}

export function related(ix, id, n = 5, min = 0.04) {
  const out = [];
  for (const other of ix.docs.keys()) {
    if (other === id) continue;
    const s = similarity(ix, id, other);
    if (s >= min) out.push({ id: other, score: s });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, n);
}

export function keywords(ix, id, n = 5) {
  const v = ix.vecs.get(id);
  if (!v) return [];
  return [...v]
    .filter(([t]) => t.length >= 3 && !/^\d+$/.test(t))
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([t]) => display(t));
}

export function topKeywords(ix, ids, n = 8) {
  const agg = new Map();
  const count = new Map();
  for (const id of ids) {
    const v = ix.vecs.get(id);
    if (!v) continue;
    const norm = ix.norms.get(id);
    for (const [t, w] of v) {
      if (t.length < 3 || /^\d+$/.test(t)) continue;
      agg.set(t, (agg.get(t) || 0) + w / norm);
      count.set(t, (count.get(t) || 0) + 1);
    }
  }
  return [...agg]
    .filter(([t]) => (count.get(t) || 0) >= (ids.length >= 4 ? 2 : 1))
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([t, score]) => ({ term: t, label: display(t), score, count: count.get(t) }));
}

/* ------------------------------------------------------------------ tags */

export function normTag(t) {
  return String(t || '')
    .toLowerCase()
    .trim()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
}

export function autoTags(text, ix, { existing = new Set(), n = 4 } = {}) {
  const found = new Map();
  for (const h of String(text || '').matchAll(/#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)) {
    const t = normTag(h[1]);
    if (t) found.set(t, 100);
  }
  const tf = new Map();
  const raws = new Map();
  for (const { raw, stem: s } of tokens(text)) {
    tf.set(s, (tf.get(s) || 0) + 1);
    if (!raws.has(s) || raw.length < raws.get(s).length) raws.set(s, raw);
  }
  for (const [s, c] of tf) {
    const raw = raws.get(s);
    if (raw.length < 4 || /^\d+$/.test(raw)) continue;
    let w = (1 + Math.log(c)) * (ix ? ix.idf(s) : 1.5);
    w *= Math.min(1.4, 0.8 + raw.length / 20);
    if (existing.has(raw) || existing.has(s)) w *= 1.8;
    const tag = normTag(raw);
    if (tag) found.set(tag, Math.max(found.get(tag) || 0, w));
  }
  return [...found].sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]);
}

/* --------------------------------------------------------------- summary */

function sentences(text) {
  return String(text || '')
    .replace(/([.!?])\s+/g, '$1\u0001')
    .split(/[\u0001\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
}

export function summarize(text, n = 2) {
  const sents = sentences(text);
  if (sents.length < 4 && String(text || '').length < 320) return '';
  const freq = new Map();
  for (const s of sents) for (const { stem: t } of tokens(s)) freq.set(t, (freq.get(t) || 0) + 1);
  const scored = sents.map((s, i) => {
    const ts = tokens(s);
    if (ts.length < 4) return { s, i, score: 0 };
    let sc = 0;
    for (const { stem: t } of ts) sc += freq.get(t) || 0;
    sc = sc / Math.sqrt(ts.length) + (i === 0 ? 1.5 : 0);
    return { s, i, score: sc };
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
    .join(' ');
}

/* ----------------------------------------------------------------- query */

const KIND_WORDS = {
  note: 'note', notes: 'note',
  idea: 'idea', ideas: 'idea',
  link: 'link', links: 'link', article: 'link', articles: 'link', website: 'link', websites: 'link',
  photo: 'photo', photos: 'photo', image: 'photo', images: 'photo', picture: 'photo', pictures: 'photo',
  screenshot: 'photo', screenshots: 'photo',
  voice: 'voice', audio: 'voice', recording: 'voice', recordings: 'voice', voicememo: 'voice',
  file: 'file', files: 'file', doc: 'file', docs: 'file', document: 'file', documents: 'file', pdf: 'file', pdfs: 'file',
};
const MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startOfWeek = (d) => { const x = startOfDay(d); const dow = (x.getDay() + 6) % 7; return addDays(x, -dow); };

export function rangeFor(key, now = new Date()) {
  const sod = startOfDay(now);
  switch (key) {
    case 'today': return { from: sod, to: addDays(sod, 1), label: 'today' };
    case 'yesterday': return { from: addDays(sod, -1), to: sod, label: 'yesterday' };
    case 'week': return { from: startOfWeek(now), to: addDays(sod, 1), label: 'this week' };
    case 'lastweek': { const s = startOfWeek(now); return { from: addDays(s, -7), to: s, label: 'last week' }; }
    case 'month': return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: addDays(sod, 1), label: 'this month' };
    case 'lastmonth': return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: new Date(now.getFullYear(), now.getMonth(), 1), label: 'last month' };
    case 'recent': return { from: addDays(sod, -14), to: addDays(sod, 1), label: 'last 2 weeks' };
    default: return null;
  }
}

export function isQuestion(q) {
  return /\?\s*$/.test(q) || /^\s*(what|when|where|who|which|how|why|did|do|does|have|has|is|are|can|summari[sz]e|tell me|remind me)\b/i.test(q);
}

export function parseQuery(input, now = new Date()) {
  let q = ' ' + String(input || '').toLowerCase() + ' ';
  const phrases = [];
  q = q.replace(/"([^"]{2,})"/g, (_, p) => { phrases.push(p.trim()); return ' '; });

  let range = null;
  const take = (re, fn) => {
    const m = q.match(re);
    if (m) { range = fn(m); q = q.replace(re, ' '); }
  };
  take(/\byesterday\b/, () => rangeFor('yesterday', now));
  take(/\btoday\b/, () => rangeFor('today', now));
  if (!range) take(/\blast week\b/, () => rangeFor('lastweek', now));
  if (!range) take(/\bthis week\b/, () => rangeFor('week', now));
  if (!range) take(/\blast month\b/, () => rangeFor('lastmonth', now));
  if (!range) take(/\bthis month\b/, () => rangeFor('month', now));
  if (!range) take(/\b(?:last|past) (\d{1,3}) days?\b/, (m) => ({ from: addDays(startOfDay(now), -Number(m[1])), to: addDays(startOfDay(now), 1), label: `last ${m[1]} days` }));
  if (!range) take(/\b(?:recent|recently|lately)\b/, () => rangeFor('recent', now));
  if (!range) {
    for (let i = 0; i < 12; i++) {
      if (i === 4) continue; // "may" is also a verb
      const re = new RegExp(`\\b${MONTHS[i]}\\b`);
      if (re.test(q)) {
        const y = i > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear();
        range = { from: new Date(y, i, 1), to: new Date(y, i + 1, 1), label: MONTHS[i][0].toUpperCase() + MONTHS[i].slice(1) };
        q = q.replace(re, ' ');
        break;
      }
    }
  }

  const kinds = new Set();
  q = q.replace(/[\p{L}\p{N}]+/gu, (w) => {
    if (KIND_WORDS[w]) { kinds.add(KIND_WORDS[w]); return ' '; }
    return w;
  });

  const toks = tokens(q, { query: true });
  const terms = [...new Set(toks.map((t) => t.stem))];
  const raws = [...new Set(toks.map((t) => t.raw))];
  return { input, terms, raws, phrases, kinds, range, question: isQuestion(String(input || '')) };
}

/* ---------------------------------------------------------------- search */

function withinOne(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function haystack(m) {
  return [m.title, m.content, (m.tags || []).join(' '), m.url, m.file_name].filter(Boolean).join('\n').toLowerCase();
}

export function search(ix, memories, parsed, filters = {}) {
  const kinds = filters.kinds && filters.kinds.size ? filters.kinds : null;
  const range = filters.range || null;
  const now = Date.now();
  const base = memories.filter((m) => {
    if (kinds && !kinds.has(m.kind)) return false;
    if (range) {
      const t = Date.parse(m.created_at);
      if (t < range.from.getTime() || t >= range.to.getTime()) return false;
    }
    return true;
  });

  const { terms, phrases } = parsed;
  if (!terms.length && !phrases.length) {
    if (!kinds && !range) return [];
    return base.map((m) => ({ m, score: 0 }));
  }

  const need = terms.length >= 2 ? Math.ceil(terms.length * 0.5) : terms.length;
  const out = [];
  for (const m of base) {
    const hay = phrases.length || terms.length ? haystack(m) : '';
    if (phrases.length && !phrases.every((p) => hay.includes(p))) continue;
    const vec = ix.vecs.get(m.id);
    const norm = ix.norms.get(m.id) || 1;
    let score = 0;
    let matched = 0;
    if (vec && terms.length) {
      for (const t of terms) {
        let w = vec.get(t) || 0;
        if (!w && t.length >= 3) {
          for (const [k, kw] of vec) {
            if (k.startsWith(t)) { w = Math.max(w, kw * 0.6); }
          }
        }
        if (!w && t.length >= 5) {
          for (const [k, kw] of vec) {
            if (withinOne(t, k)) { w = Math.max(w, kw * 0.4); }
          }
        }
        if (w) { matched++; score += (w / norm) * 10; }
      }
      if (matched < need) continue;
      score *= Math.pow(matched / terms.length, 2);
    }
    if (phrases.length) score += 2 * phrases.length;
    const ageDays = (now - Date.parse(m.created_at)) / 864e5;
    score += 0.3 * Math.exp(-ageDays / 60);
    if (m.pinned) score += 0.2;
    out.push({ m, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function snippet(m, parsed, len = 150) {
  const text = String(m.content || '').replace(/\s+/g, ' ').trim();
  if (!text) return m.url ? String(m.url).replace(/^https?:\/\//, '') : m.file_name || '';
  const needles = [...(parsed?.raws || []), ...(parsed?.phrases || [])].filter(Boolean);
  const low = text.toLowerCase();
  let at = -1;
  for (const n of needles) {
    const i = low.indexOf(n);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return text.length > len ? text.slice(0, len).trimEnd() + '…' : text;
  const start = Math.max(0, at - 40);
  const s = text.slice(start, start + len);
  return (start > 0 ? '…' : '') + s.trim() + (start + len < text.length ? '…' : '');
}

// Builds a short "answer" from the most relevant sentences in the top results.
export function answer(parsed, results, max = 3) {
  const terms = new Set(parsed.terms);
  if (!terms.size || !results.length) return null;
  const picks = [];
  for (const { m, score } of results.slice(0, 6)) {
    for (const s of sentences(m.content || '')) {
      const ts = tokens(s, { query: true });
      let hit = 0;
      for (const { stem: t } of ts) if (terms.has(t)) hit++;
      if (hit) picks.push({ s, m, sc: hit / Math.sqrt(ts.length || 1) + score * 0.05 });
    }
  }
  if (!picks.length) return null;
  picks.sort((a, b) => b.sc - a.sc);
  const seen = new Set();
  const out = [];
  for (const p of picks) {
    if (seen.has(p.s)) continue;
    seen.add(p.s);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}
