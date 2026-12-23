// All list logic, with no DOM or network, so it can be tested with `npm test`.
//
// Data model: every store, zone and item is a record { f: {field: value}, t: {field: timestamp} }.
// Merging two copies keeps the newer value of each *field*, so one person can check off milk
// in a dead zone while the other changes its quantity at home, and both edits survive.
//
// Record ids:  s:<store>   z:<store>:<zone>   i:<store>:<normalized name>
// An item's id comes from its name, so "milk" and "Milk" are the same record by construction.
import { isWord, spell, zoneByKind } from './lexicon.js';
import { seedRecords, guessKeywords } from './seed.js';
import { norm, plain, slips, typo, words } from './words.js';

const DAY = 86400000;
const MAX_QTY = 99;
const MAX_T = 4e12;

/* ---------- names ---------- */

export { norm, words };
export function itemId(store, name) {
  return `i:${store}:${norm(name).slice(0, 90) || encodeURIComponent(String(name).trim()).slice(0, 90)}`;
}
export const storeOf = (id) => id.split(':')[1];
const tidy = (s, max = 80) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/* ---------- records, merge, commit ---------- */

export function newDb() {
  return { recs: seedRecords(itemId), max: 1 };
}

const goodValue = (v) => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))
  || (Array.isArray(v) && v.every((x) => typeof x === 'string'));

// Anything arriving from a link, a file or the network goes through here first.
export function cleanRec(id, rec) {
  if (!/^(s:[^:/]+|[zi]:[^:/]+:[^:/]+)$/.test(id) || !rec || typeof rec.f !== 'object' || typeof rec.t !== 'object' || !rec.f || !rec.t) return null;
  const out = { f: {}, t: {} };
  for (const k of Object.keys(rec.f)) {
    const t = rec.t[k];
    if (k !== '__proto__' && Number.isSafeInteger(t) && t > 0 && t < MAX_T && goodValue(rec.f[k])) { out.f[k] = rec.f[k]; out.t[k] = t; }
  }
  return Object.keys(out.f).length ? out : null;
}
export function cleanRecs(recs) {
  const out = {};
  for (const [id, r] of Object.entries(recs || {})) { const c = cleanRec(id, r); if (c) out[id] = c; }
  return out;
}

const wins = (tA, vA, tB, vB) => tA > tB || (tA === tB && JSON.stringify(vA) > JSON.stringify(vB));

// Fields of `a` that `b` does not have yet, or has an older value for.
export function newerFields(a, b) {
  return Object.keys(a.f).filter((k) => !b || !(k in b.t) || wins(a.t[k], a.f[k], b.t[k], b.f[k]));
}
export function mergeRec(a, b) {
  if (!a) return b;
  const keys = newerFields(b, a);
  if (!keys.length) return a;
  const out = { f: { ...a.f }, t: { ...a.t } };
  for (const k of keys) { out.f[k] = b.f[k]; out.t[k] = b.t[k]; }
  return out;
}
// Merge already-cleaned records into db. Returns the ids that changed.
export function mergeInto(db, recs) {
  const changed = [];
  for (const [id, r] of Object.entries(recs)) {
    const m = mergeRec(db.recs[id], r);
    if (m !== db.recs[id]) {
      db.recs[id] = m;
      changed.push(id);
      for (const t of Object.values(r.t)) if (t > db.max) db.max = t;
    }
  }
  return changed;
}

// Apply [[id, {field: value}], ...]. Returns the patches that undo it.
export function commit(db, patches, now = Date.now()) {
  const t = Math.max(now, db.max + 1);
  const undo = [];
  for (const [id, fields] of patches) {
    const rec = db.recs[id] || { f: {}, t: {} };
    const next = { f: { ...rec.f }, t: { ...rec.t } };
    const back = {};
    for (const [k, v] of Object.entries(fields)) {
      const cur = rec.f[k] ?? null;
      const val = v ?? null;
      if (JSON.stringify(cur) === JSON.stringify(val)) continue;
      back[k] = cur;
      next.f[k] = val;
      next.t[k] = t;
    }
    if (!Object.keys(back).length) continue;
    db.recs[id] = next;
    db.max = t;
    undo.unshift([id, back]);
  }
  return undo;
}

/* ---------- reading ---------- */

const live = (r) => !!r && !r.f.del && !!r.f.name;
const view = (db, id) => ({ id, ...db.recs[id].f });

// Every list, quick lists included, and the real stores among them.
export function lists(db) {
  return Object.keys(db.recs).filter((id) => id.startsWith('s:') && live(db.recs[id])).map((id) => ({ ...view(db, id), slug: id.slice(2) }))
    .sort((a, b) => (a.pos ?? 99) - (b.pos ?? 99) || a.name.localeCompare(b.name));
}
export const stores = (db) => lists(db).filter((s) => !s.tmp);
export const isQuick = (db, store) => !!db.recs[`s:${store}`]?.f.tmp;
// A quick list has no layout of its own, so it borrows the first store's to sort and label things.
export function zones(db, store) {
  if (isQuick(db, store)) store = stores(db)[0]?.slug;
  const order = db.recs[`s:${store}`]?.f.zones || [];
  const at = (id) => { const i = order.indexOf(id); return i < 0 ? 1e6 : i; };
  return Object.keys(db.recs).filter((id) => id.startsWith(`z:${store}:`) && live(db.recs[id])).map((id) => view(db, id))
    .sort((a, b) => at(a.id) - at(b.id) || a.name.localeCompare(b.name));
}
export function items(db, store) {
  return Object.keys(db.recs).filter((id) => id.startsWith(store ? `i:${store}:` : 'i:') && live(db.recs[id])).map((id) => view(db, id));
}
export const buys = (it) => Object.keys(it).filter((k) => k.startsWith('b:') && it[k]).map((k) => k.slice(2)).sort();
export const lastBought = (it) => buys(it).at(-1) || null;
export const isUsual = (it) => it.usual === 1 || (it.usual == null && buys(it).length >= 3);

/* ---------- zone mapping ---------- */

const kwCache = new Map();
function keywordsOf(zone) {
  const key = `${zone.name}|${zone.kw || ''}`;
  let list = kwCache.get(key);
  if (!list) {
    list = [...zone.name.split(/[&,/]/), ...(zone.kw || '').split(/[,\n]/)].map(words).filter((w) => w.length);
    kwCache.set(key, list);
  }
  return list;
}
// Longest matching phrase wins ("peanut butter" beats "butter"); on a tie the later word wins,
// because the last word is usually the thing itself ("chocolate cereal" is cereal).
export function guessZone(zoneList, name) {
  const w = words(String(name).split(/\s+for\s+/i)[0]);
  let best = null;
  let bestScore = 0;
  for (const z of zoneList) {
    for (const kw of keywordsOf(z)) {
      for (let i = 0; i + kw.length <= w.length; i++) {
        if (!kw.every((k, j) => k === w[i + j])) continue;
        const score = kw.length * 100 + i + kw.length + (kw[0] === 'frozen' ? 1000 : 0);
        if (score > bestScore) { best = z.id; bestScore = score; }
      }
    }
  }
  return best || likelyZone(zoneList, name, w);
}
// Nothing in the store's own keywords fits, so fall back on general knowledge and fixing typos.
const likely = new Map();
function likelyZone(zoneList, name, w) {
  const key = `${zoneList.map((z) => `${z.id}${z.name}${(z.kw || '').length}`).join()}|${name}`;
  if (!likely.has(key)) {
    if (likely.size > 2000) likely.clear();
    likely.set(key, zoneByKind(zoneList, w, keywordsOf));
  }
  return likely.get(key);
}
export function zoneOf(zoneList, it) {
  return it.zone && zoneList.some((z) => z.id === it.zone) ? it.zone : guessZone(zoneList, it.name);
}

// The list for one store, grouped in walking order. Items with no zone come first so they
// are seen before you walk past them.
// `hold` = ids just checked off that should stay in place for a moment.
export function grouped(db, store, hold) {
  const zs = zones(db, store);
  const groups = new Map([[null, []], ...zs.map((z) => [z.id, []])]);
  const done = [];
  const trip = new Map(); // zone id -> how much is left and done there
  for (const it of items(db, store)) {
    if (!it.on) continue;
    const z = zoneOf(zs, it);
    if (!trip.has(z)) trip.set(z, { left: 0, done: 0 });
    trip.get(z)[it.done ? 'done' : 'left']++;
    if (it.done && !hold?.has(it.id)) done.push(it); else groups.get(z).push(it);
  }
  const out = [];
  if (groups.get(null).length) out.push({ zone: null, stop: null, items: groups.get(null) });
  zs.forEach((z, i) => { if (groups.get(z.id).length) out.push({ zone: z, stop: i + 1, items: groups.get(z.id) }); });
  for (const g of out) g.items.sort((a, b) => a.name.localeCompare(b.name));
  done.sort((a, b) => b.done - a.done);
  const route = [null, ...zs.map((z) => z.id)].filter((z) => trip.has(z)).map((z) => ({ zone: zs.find((x) => x.id === z) || null, ...trip.get(z) }));
  const left = route.reduce((n, r) => n + r.left, 0);
  return { groups: out, done, route, left, checked: route.reduce((n, r) => n + r.done, 0) };
}

// Most-bought first, then most recent, then walking order.
export function usuals(db, store) {
  const zs = zones(db, store);
  const pos = (it) => { const i = zs.findIndex((z) => z.id === zoneOf(zs, it)); return i < 0 ? 999 : i; };
  return items(db, store).filter(isUsual).map((it) => ({ ...it, _n: buys(it).length, _last: lastBought(it) || '', _pos: pos(it) }))
    .sort((a, b) => b._n - a._n || b._last.localeCompare(a._last) || a._pos - b._pos || a.name.localeCompare(b.name));
}
export function search(db, store, text, max = 6) {
  const q = words(text).join(' ');
  if (!q) return [];
  return items(db, store).map((it) => {
    const n = words(it.name).join(' ');
    const rank = n.startsWith(q) ? 0 : n.includes(` ${q}`) ? 1 : n.includes(q) ? 2 : 9;
    return { it, rank, n: buys(it).length };
  }).filter((x) => x.rank < 9).sort((a, b) => a.rank - b.rank || b.n - a.n || a.it.name.localeCompare(b.it.name)).slice(0, max).map((x) => x.it);
}

/* ---------- typing and pasting ---------- */

const UNIT = '(?:lbs?|pounds?|oz|ounces?|g|kg|gal|gallons?|qts?|quarts?|pts?|pints?|doz|dozens?|packs?|pks?|pkgs?|bags?|box|boxes|cans?|jars?|bottles?|bunch|bunches|heads?|loaf|loaves|cups?|sticks?|rolls?|cases?)';
const reUnit = new RegExp(`^(\\d+(?:[./]\\d+)?\\s*${UNIT})\\b\\.?\\s+(?:of\\s+)?(.{2,})$`, 'i');

// "2 avocados", "milk x2", "5 lb potatoes", "Taco shells (hard)", "Potatoes - for chowder", "- [ ] Milk?"
export function parseEntry(raw) {
  let s = tidy(raw, 300).replace(/^(?:[-*•–—◦▪]\s*)+/, '');
  let checked = false;
  const box = s.match(/^\[\s*([xX✓✔])?\s*\]?\s*/);
  if (box) { checked = !!box[1]; s = s.slice(box[0].length); }
  const glyph = s.match(/^([☐☑✅✓✔])\s*/);
  if (glyph) { checked = glyph[1] !== '☐'; s = s.slice(glyph[0].length); }
  const notes = [];
  let qty = null;
  s = s.replace(/\(([^)]*)\)?/g, (_, n) => {
    const x = n.trim().match(/^x\s*(\d{1,2})$/i);
    if (x) qty = +x[1]; else if (n.trim()) notes.push(n.trim());
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  const dash = s.match(/^(.+?)\s+[-–—]\s*(.+)$/);
  if (dash) { s = dash[1]; notes.unshift(dash[2]); }
  if (/\?\s*$/.test(s)) { s = s.replace(/\s*\?+\s*$/, ''); notes.push('maybe'); }
  let m;
  if ((m = s.match(/^(.+?)\s+[x×]\s*(\d{1,2})$/i)) || (m = s.match(/^(.+?)\s*[x×](\d{1,2})$/i))) { s = m[1]; qty = +m[2]; }
  else if ((m = s.match(reUnit))) { notes.unshift(m[1]); s = m[2]; }
  else if ((m = s.match(/^(\d{1,2})\s*(?:[x×]\s+|\s)(\p{L}{3}.*)$/iu))) { qty = +m[1]; s = m[2]; }
  s = tidy(s);
  return { name: s && s[0].toUpperCase() + s.slice(1), qty: qty ? Math.min(qty, MAX_QTY) : null, note: tidy(notes.join(', '), 140) || null, checked };
}

const splitCommas = (s) => s.split(/[,;](?![^(]*\))/);

// A whole pasted list. A line that is just a store's name switches to that store.
export function parseList(text, storeList, fallback) {
  const out = [];
  let store = fallback;
  const byName = (s) => storeList.find((x) => norm(x.name) === norm(s));
  for (let line of String(text).split(/\r?\n/)) {
    line = line.trim().replace(/^#+\s*/, '').replace(/^\*\*(.*)\*\*$/, '$1');
    if (!/[\p{L}\p{N}]/u.test(line)) continue;
    const head = line.match(/^([^:,]+):?\s*$/);
    if (head && byName(head[1])) { store = byName(head[1]).slug; continue; }
    const pre = line.match(/^([^:]+):\s*(.+)$/);
    if (pre && byName(pre[1])) { store = byName(pre[1]).slug; line = pre[2]; }
    for (const part of splitCommas(line)) {
      const e = parseEntry(part);
      if (/[\p{L}\p{N}]/u.test(e.name)) out.push({ store, ...e });
    }
  }
  return out;
}
export const parseQuick = (text) => splitCommas(text).map(parseEntry).filter((e) => /[\p{L}\p{N}]/u.test(e.name));

/* ---------- actions: each commits and returns undo patches ---------- */

const clampQty = (n) => Math.max(1, Math.min(MAX_QTY, Math.round(n) || 1));
const joinNote = (a, b) => (!a ? b : !b || a.toLowerCase().includes(b.toLowerCase()) ? a : tidy(`${a}, ${b}`, 140));

export function addItem(db, store, entry) {
  const id = itemId(store, entry.name);
  const cur = db.recs[id]?.f || {};
  const known = live(db.recs[id]);
  const f = { del: null, on: 1, done: null };
  if (!known) f.name = tidy(entry.name);
  let status = 'added';
  if (known && cur.on && !cur.done) {
    status = 'bumped';
    f.qty = clampQty((cur.qty || 1) + (entry.qty || 1));
    f.trip = joinNote(cur.trip, entry.note);
  } else {
    f.qty = clampQty(entry.qty || cur.dq || 1);
    f.trip = entry.note || null;
    if (known && cur.on && cur.done) f[`b:${localDay(cur.done)}`] = 1; // it was bought before it was wanted again
  }
  const undo = commit(db, [[id, f]]);
  return { id, status, undo, name: db.recs[id].f.name, qty: f.qty };
}
export function removeFromList(db, ids) {
  return commit(db, ids.map((id) => [id, { on: null, done: null, qty: null, trip: null }]));
}
export function setDone(db, id, done, now = Date.now()) {
  return commit(db, [[id, { done: done ? now : null }]]);
}
export function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Takes checked items off the list and remembers the day they were bought: all of them, or just `ids`.
// Purchases are stored one field per day, so if both phones clear the same trip it counts once.
export function clearChecked(db, store, ids) {
  const done = items(db, store).filter((it) => it.on && it.done && (!ids || ids.includes(it.id)));
  const patches = [];
  for (const it of done) {
    const day = { [`b:${localDay(it.done)}`]: 1 };
    const off = { on: null, done: null, qty: null, trip: null };
    if (!isQuick(db, storeOf(it.id))) { patches.push([it.id, { ...off, ...day }]); continue; }
    patches.push([it.id, off]);
    const home = homeOf(db, it);
    if (home) patches.push([itemId(home, it.name), day]);
  }
  return { count: done.length, undo: commit(db, patches) };
}

/* ---------- quick lists: for one stop, then gone ---------- */

// The store an item on a quick list belongs to, if any store knows it.
function homeOf(db, it) {
  const knows = (s) => live(db.recs[`s:${s}`]) && live(db.recs[itemId(s, it.name)]);
  return it.from && knows(it.from) ? it.from : stores(db).find((s) => knows(s.slug))?.slug || null;
}
// `from` = stores whose unchecked items come along.
export function addQuickList(db, name, from = [], now = Date.now()) {
  const slug = `quick-${now.toString(36)}`;
  const undo = commit(db, [[`s:${slug}`, { name: tidy(name, 40) || 'Quick stop', tmp: 1, made: now, pos: 90, color: 'orange', zones: [] }]]);
  let moved = 0;
  for (const s of from) for (const it of items(db, s)) if (it.on && !it.done) { undo.unshift(...bring(db, it.id, slug).undo); moved++; }
  return { slug, moved, undo };
}
// Move something from a store's list to a quick list, remembering where it came from.
export function bring(db, id, quick) {
  const m = moveItem(db, id, quick);
  return { id: m.id, undo: [...commit(db, [[m.id, { from: storeOf(id) }]]), ...m.undo] };
}
// Done with it: what was bought is remembered at its own store, what wasn't goes back there, and the list goes away.
export function endQuickList(db, slug) {
  const undo = [];
  const did = (patches) => undo.unshift(...commit(db, patches));
  const back = [];
  let bought = 0;
  for (const it of items(db, slug)) {
    const home = homeOf(db, it);
    if (it.on && it.done) { bought++; if (home) did([[itemId(home, it.name), { [`b:${localDay(it.done)}`]: 1 }]]); }
    if (it.on && !it.done) {
      const to = home || (it.from && live(db.recs[`s:${it.from}`]) ? it.from : stores(db)[0]?.slug);
      const cur = db.recs[itemId(to, it.name)]?.f;
      if (!(live(db.recs[itemId(to, it.name)]) && cur.on && !cur.done)) undo.unshift(...addItem(db, to, { name: it.name, qty: it.qty, note: it.trip }).undo);
      back.push(to);
    }
    did([[it.id, { del: 1, on: null, done: null, qty: null, trip: null }]]);
  }
  did([[`s:${slug}`, { del: 1 }]]);
  return { undo, bought, back: back.length, to: [...new Set(back)] };
}
export const staleQuickLists = (db, now = Date.now()) => lists(db).filter((s) => s.tmp && now - (s.made || 0) > 2 * DAY);

/* ---------- making sense of something typed quickly ---------- */

// What was meant: something you already have ("known"), a misspelling of it ("close"), a misspelling
// of a common word ("fixed"), or something "new". `name` is what would be added.
export function understand(db, store, text) {
  const e = typeof text === 'string' ? parseEntry(text) : text;
  if (!norm(e.name)) return null;
  const zs = zones(db, store);
  const here = items(db, store);
  const pool = [...here, ...stores(db).filter((s) => s.slug !== store).flatMap((s) => items(db, s.slug))];
  const say = (kind, name) => {
    const it = here.find((i) => i.id === itemId(store, name));
    return { kind, name: it?.name || name, typed: e.name, qty: e.qty, note: e.note, on: !!(it?.on && !it.done), zone: zs.find((z) => z.id === zoneOf(zs, it || { name })) || null };
  };
  const w = words(e.name);
  const same = pool.find((i) => norm(i.name) === norm(e.name));
  if (same) return say('known', same.name);

  const mine = new Set(pool.flatMap((i) => words(i.name)));
  const odd = w.filter((x) => !mine.has(x) && !isWord(x) && /^\p{L}{3,}$/u.test(x));
  if (!odd.length) return say('new', e.name);
  // Every word has to line up, and only words nobody has heard of may be misspelled: pears are not peas.
  const lines = (c) => c.length === w.length && w.every((x) => c.some((y) => x === y || (odd.includes(x) && typo(x, y))));
  const run = w.join('');
  const close = pool.find((i) => lines(words(i.name))) || pool.find((i) => { const c = words(i.name).join(''); return c === run || typo(c, run); });
  if (close) return say('close', close.name);
  if (run.length >= 4) { // the start of exactly one thing you have
    const slack = run.length < 5 ? 0 : run.length < 8 ? 1 : 2; // half-typed and misspelled at once
    const starts = pool.filter((i) => {
      const c = words(i.name).join('');
      return c.startsWith(run) || (slack && c[0] === run[0] && [-1, 0, 1].some((n) => c.length > run.length + n && slips(run, c.slice(0, run.length + n), slack) <= slack));
    });
    if (starts.length && starts.every((i) => norm(i.name) === norm(starts[0].name))) return say('close', starts[0].name);
  }
  const raw = plain(e.name);
  const fixed = raw.map((x, i) => {
    if (!odd.includes(w[i])) return x;
    const f = spell(w[i]);
    if (!f) return null;
    return /s$/.test(x) && !/s$/.test(f.as) ? f.as.replace(/([^aeiou])y$/, '$1ie') + 's' : f.as;
  });
  if (fixed.every(Boolean)) { const n = fixed.join(' '); return say('fixed', n[0].toUpperCase() + n.slice(1)); }
  return say('new', e.name);
}
// Things to offer while typing: this list's own items first, then what other stores know.
export function suggest(db, store, text, max = 6) {
  const out = [];
  for (const s of [store, ...stores(db).map((x) => x.slug)]) for (const it of search(db, s, text, max)) if (!out.some((o) => norm(o.name) === norm(it.name))) out.push(it);
  return out.slice(0, max);
}
export function moveItem(db, id, toStore) {
  const it = db.recs[id].f;
  const to = itemId(toStore, it.name);
  const cur = db.recs[to]?.f || {};
  const there = live(db.recs[to]);
  const f = { del: null, on: 1, done: null, trip: it.trip ?? null, qty: it.qty || 1 };
  if (!there) { f.name = it.name; f.note = it.note ?? null; }
  if (there && cur.on && !cur.done) { f.qty = clampQty((cur.qty || 1) + (it.qty || 1)); f.trip = joinNote(cur.trip, it.trip); }
  return { id: to, undo: commit(db, [[to, f], [id, { on: null, done: null, qty: null, trip: null }]]) };
}
// Save edits to an item. A new name means a new id, so carry everything across (merging if it exists).
export function editItem(db, id, fields) {
  const name = tidy(fields.name) || db.recs[id].f.name;
  const f = { ...fields, name };
  if (f.qty != null) f.qty = clampQty(f.qty);
  const to = itemId(storeOf(id), name);
  if (to === id) return { id, merged: false, undo: commit(db, [[id, f]]) };
  const old = { ...db.recs[id].f, ...f };
  const target = db.recs[to]?.f || {};
  const merged = live(db.recs[to]);
  const next = { ...old, del: null };
  if (merged && target.on && !target.done) {
    if (old.on && !old.done) { next.qty = clampQty((old.qty || 1) + (target.qty || 1)); next.trip = joinNote(target.trip, old.trip); } 
    else { next.on = 1; next.done = null; next.qty = target.qty; next.trip = target.trip; }
  }
  if (merged && target.usual === 1) next.usual = 1;
  return { id: to, merged, undo: commit(db, [[to, next], [id, { del: 1, on: null, done: null, qty: null, trip: null }]]) };
}
// A new entry under All items, without putting it on the list.
export function addToCatalog(db, store, { name, note, zone, usual }) {
  name = tidy(name);
  if (!norm(name)) return null;
  name = name[0].toUpperCase() + name.slice(1);
  const id = itemId(store, name);
  if (live(db.recs[id])) return { id, name: db.recs[id].f.name, existed: true, undo: [] };
  return { id, name, existed: false, undo: commit(db, [[id, { name, del: null, on: null, done: null, note: tidy(note, 140) || null, zone: zone || null, usual: usual ? 1 : null }]]) };
}
// Move an item to another store for good: its note, purchase dates and place on the list go along,
// and combine with whatever that store already had under the same name.
export function relocateItem(db, id, toStore) {
  const it = db.recs[id].f;
  const to = itemId(toStore, it.name);
  const cur = live(db.recs[to]) ? db.recs[to].f : {};
  const f = { del: null, name: cur.name || it.name, note: cur.note || it.note || null, dq: cur.dq || it.dq || null,
    usual: cur.usual === 1 || it.usual === 1 ? 1 : cur.usual ?? it.usual ?? null };
  for (const day of buys(it)) f[`b:${day}`] = 1;
  const waiting = cur.on && !cur.done;
  if (it.on && !(waiting && it.done)) {
    f.on = 1;
    f.done = it.done || null;
    f.qty = waiting ? clampQty((cur.qty || 1) + (it.qty || 1)) : it.qty || 1;
    f.trip = waiting ? joinNote(cur.trip, it.trip) ?? null : it.trip ?? null;
  }
  return { id: to, undo: commit(db, [[to, f], [id, { del: 1, on: null, done: null, qty: null, trip: null }]]) };
}
export const deleteRecord = (db, id) => commit(db, [[id, id.startsWith('i:') ? { del: 1, on: null, done: null, qty: null, trip: null } : { del: 1 }]]);

const PALETTE = ['green', 'blue', 'red', 'purple', 'orange', 'teal'];
export function addStore(db, name) {
  name = tidy(name, 40);
  const slug = norm(name);
  if (!slug) return null;
  if (live(db.recs[`s:${slug}`])) return { slug, undo: [] };
  const all = stores(db);
  const color = PALETTE.find((c) => !all.some((s) => s.color === c)) || PALETTE[all.length % PALETTE.length];
  return { slug, undo: commit(db, [[`s:${slug}`, { name, color, pos: Math.max(-1, ...all.map((s) => s.pos ?? 0)) + 1, del: null, zones: db.recs[`s:${slug}`]?.f.zones || [] }]]) };
}
const zoneId = (store, name) => `z:${store}:${norm(name).slice(0, 60)}`;
export function addZone(db, store, name) {
  name = tidy(name, 60);
  if (!norm(name)) return [];
  const id = zoneId(store, name);
  const order = zones(db, store).map((z) => z.id).filter((z) => z !== id);
  return commit(db, [[id, { name, kw: guessKeywords(name, words), del: null }], [`s:${store}`, { zones: [...order, id] }]]);
}
export const orderZones = (db, store, ids) => commit(db, [[`s:${store}`, { zones: ids }]]);

// "Produce -> Deli -> Center aisles (paper towels, soap) -> Dairy"
// Reuses zones whose names match, creates the rest, and keeps anything not mentioned at the end.
export function describeLayout(db, store, text) {
  const inner = [];
  let s = String(text).replace(/\(([^)]*)\)/g, (_, k) => ` \u0001${inner.push(k) - 1}\u0001 `);
  const storeName = db.recs[`s:${store}`].f.name;
  const pre = s.match(/^\s*([^:\n]+):/);
  if (pre && norm(pre[1]) === norm(storeName)) s = s.slice(pre[0].length);
  const strong = /->|=>|→|➔|>|\n|\bthen\b/i;
  const parts = s.split(strong.test(s) ? /->|=>|→|➔|>|\n|\bthen\b/i : /[,;]/).map((p) => {
    let kw = '';
    const name = tidy(p.replace(/\u0001(\d+)\u0001/g, (_, n) => { kw = inner[n]; return ''; }).replace(/^[\s\d.)*•-]*(?=\p{L})/u, '').replace(/[,;:\s]+$/, ''), 60);
    return { name, kw };
  }).filter((p) => norm(p.name));
  if (!parts.length) return null;
  const all = zones(db, store);
  const free = new Set(all.map((z) => z.id));
  const picks = parts.map((p) => { const z = all.find((x) => free.has(x.id) && norm(x.name) === norm(p.name)); if (z) free.delete(z.id); return z?.id; });
  const patches = [];
  let created = 0;
  parts.forEach((p, i) => {
    if (!picks[i]) {
      const want = new Set(words(p.name).filter((w) => w !== 'and' && w !== 'aisle'));
      let best = null;
      let score = 0;
      for (const z of all) {
        if (!free.has(z.id)) continue;
        const have = words(z.name).filter((w) => w !== 'and' && w !== 'aisle');
        const hit = have.filter((w) => want.has(w)).length;
        const sc = hit / want.size + hit / have.length / 10;
        if (hit && hit / want.size >= 0.5 && sc > score) { best = z.id; score = sc; }
      }
      if (best) { picks[i] = best; free.delete(best); }
    }
    if (!picks[i]) {
      picks[i] = zoneId(store, p.name);
      if (!patches.some(([id]) => id === picks[i])) {
        created++;
        patches.push([picks[i], { name: p.name, kw: [p.kw, guessKeywords(p.name, words)].filter(Boolean).join(', '), del: null }]);
      }
    } else if (p.kw) {
      const z = all.find((x) => x.id === picks[i]);
      const have = new Set((z.kw || '').split(/,\s*/).map(norm));
      const extra = p.kw.split(/,\s*/).filter((k) => norm(k) && !have.has(norm(k)));
      if (extra.length) patches.push([z.id, { kw: [z.kw, ...extra].filter(Boolean).join(', ') }]);
    }
  });
  const order = [...new Set([...picks, ...all.map((z) => z.id).filter((id) => free.has(id))])];
  return { created, matched: picks.length - created, leftover: free.size, undo: commit(db, [...patches, [`s:${store}`, { zones: order }]]) };
}

/* ---------- share links and backups ---------- */

const b64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// What a share link carries: the current list, anything taken off it in the last week, and
// your layout edits. Timestamps travel too, so opening the same link twice changes nothing.
export function shareRecords(db, now = Date.now()) {
  const out = {};
  const recent = now - 7 * DAY;
  const oldDay = localDay(recent);
  for (const [id, r] of Object.entries(db.recs)) {
    const item = id.startsWith('i:');
    if (item && !(r.f.on || Math.max(r.t.on || 0, r.t.del || 0) > recent)) continue;
    const keys = Object.keys(r.f).filter((k) => r.t[k] > 1 && !(k.startsWith('b:') && k.slice(2) < oldDay));
    if (item && !keys.includes('name')) keys.push('name');
    if (keys.some((k) => r.t[k] > 1)) out[id] = { f: Object.fromEntries(keys.map((k) => [k, r.f[k]])), t: Object.fromEntries(keys.map((k) => [k, r.t[k]])) };
  }
  return out;
}
export async function encodeShare(recs) {
  const base = Math.min(...Object.values(recs).flatMap((r) => Object.values(r.t).filter((t) => t > 1)), MAX_T);
  const rows = Object.entries(recs).map(([id, r]) => [id, Object.keys(r.f).flatMap((k) => [k, r.f[k], r.t[k] > 1 ? r.t[k] - base + 1 : 0])]);
  const bytes = new TextEncoder().encode(JSON.stringify([base, rows]));
  return typeof CompressionStream === 'undefined' ? `0${b64(bytes)}` : `1${b64(await pipe(bytes, new CompressionStream('deflate-raw')))}`;
}
export async function decodeShare(code) {
  let bytes = unb64(code.slice(1));
  if (code[0] === '1') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  const [base, rows] = JSON.parse(new TextDecoder().decode(bytes));
  const recs = {};
  for (const [id, flat] of rows) {
    const r = { f: {}, t: {} };
    for (let i = 0; i < flat.length; i += 3) { r.f[flat[i]] = flat[i + 1]; r.t[flat[i]] = flat[i + 2] ? flat[i + 2] + base - 1 : 1; }
    recs[id] = r;
  }
  return cleanRecs(recs);
}
export const shareCodeIn = (text) => String(text).match(/#list=([01][\w-]+)/)?.[1] || null;

// What merging `recs` would do to the list, for the confirmation screen.
export function previewMerge(db, recs) {
  const copy = { recs: { ...db.recs }, max: db.max };
  mergeInto(copy, recs);
  const list = (d) => new Map(items(d).filter((i) => i.on).map((i) => [i.id, i]));
  const a = list(db);
  const b = list(copy);
  return {
    added: [...b.values()].filter((i) => !a.has(i.id)),
    removed: [...a.values()].filter((i) => !b.has(i.id)),
    changed: [...b.values()].filter((i) => a.has(i.id) && ['done', 'qty', 'trip', 'note'].some((k) => (a.get(i.id)[k] ?? null) !== (i[k] ?? null))),
  };
}
export const backupJson = (db) => JSON.stringify({ app: 'grocery', version: 1, savedAt: new Date().toISOString(), records: db.recs }, null, 1);
export function parseBackup(text) {
  const o = JSON.parse(text);
  if (o?.app !== 'grocery' || !o.records) throw new Error('not a backup');
  return cleanRecs(o.records);
}
// Put everything back exactly as the backup had it, beating whatever is there now.
export function restore(db, recs) {
  const patches = Object.entries(recs).map(([id, r]) => {
    const f = { ...r.f };
    for (const k of Object.keys(db.recs[id]?.f || {})) if (!(k in f)) f[k] = null;
    return [id, f];
  });
  for (const id of Object.keys(db.recs)) if (!recs[id] && live(db.recs[id])) patches.push([id, { del: 1, on: null }]);
  return commit(db, patches);
}

/* ---------- household codes ---------- */

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function newCode() {
  let s = '';
  while (s.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 8) s += ALPHABET[b % 31];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}
export const cleanCode = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
export async function roomId(code, passcode) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`grocery|${cleanCode(code)}|${String(passcode || '').trim()}`));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
