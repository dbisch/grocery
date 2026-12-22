import * as core from './core.js';
import { firebase as fixedConfig } from './config.js';
import sprite from './icons.js';
import version from './version.js';
import { lookOf } from './look.js';
import { S, play, morph, flip, roll, placeThumbs, burst, tap, sound, calm } from './motion.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
$('#sprite').innerHTML = sprite;

/* ---------- saved state ---------- */

const KEY = { db: 'grocery.db.v1', ui: 'grocery.ui.v1', room: 'grocery.room.v1', fb: 'grocery.firebase.v1', seen: 'grocery.seen.v1' };
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
};

const lastVersion = load(KEY.seen) || (load(KEY.db) ? 'before versions' : null); // what this phone ran last time
const db = core.newDb();
core.mergeInto(db, core.cleanRecs(load(KEY.db)?.recs));
const ui = { tab: 'all', target: null, shop: false, wake: true, doneOpen: false, sound: false, tripAt: 0, ...load(KEY.ui) };
sound.on = ui.sound;
let room = load(KEY.room);

let warned = false;
function persist() {
  if (!store(KEY.db, { recs: db.recs }) && !warned) { warned = true; toast('This phone is out of storage, so changes may not be kept.'); }
}
const saveUi = () => store(KEY.ui, ui);

// Every change goes through here: save, redraw, send.
function changed() { persist(); render(); refreshSheet(); sync?.push(); }
function undoable(undo, text) {
  changed();
  if (text) toast(text, undo.length ? 'Undo' : null, () => { hold.clear(); core.commit(db, undo); changed(); sound.play('uncheck'); });
}

/* ---------- small pieces ---------- */

const icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const tile = (look, cls = '') => `<i class="tile ${cls}" style="--z:${look.color}">${icon(look.icon)}</i>`;
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.6l4.3 4.3L18.5 8.2"/></svg>';
const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true" style="font-size:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round"><path d="M5 9.5h14M5 14.5h14"/></svg>';
const allStores = () => core.stores(db);
const storeBy = (slug) => allStores().find((s) => s.slug === slug);
const target = () => storeBy(ui.tab)?.slug || storeBy(ui.target)?.slug || allStores()[0]?.slug;
const lookFor = (zs, it) => lookOf(zs.find((z) => z.id === core.zoneOf(zs, it))?.name);
const storeLook = (s) => ({ icon: 'storefront', color: { green: '#12814a', blue: '#1263cf', red: '#cb2738', purple: '#7440c9', orange: '#c14d05', teal: '#04788a' }[s.color] || '#6d7a88' });
const seg = (slug, act, label = 'Store') => `<div class="seg" role="group" aria-label="${label}"><i class="thumb" data-keep></i>${allStores().map((s) => `<button type="button" data-act="${act}" data-store="${s.slug}" aria-pressed="${s.slug === slug}">${esc(s.name)}</button>`).join('')}</div>`;

/* ---------- main screen ---------- */

const main = $('#main');
const hold = new Set(); // just checked off: stay put for a beat so the list never shifts under a thumb
let settleTimer;
let wasDone = false;

function rowHtml(it, look, { shop, mini, pre = '' }) {
  const note = [it.note, it.trip].filter(Boolean).map(esc).join(' · ');
  const id = esc(it.id);
  const sw = `<input class="sw0" type="checkbox" switch data-on="tick" data-id="${id}" aria-label="Check off ${esc(it.name)}" ${it.done ? 'checked' : ''}><i class="ring">${CHECK}</i>`;
  const body = `<span class="txt"><span>${esc(it.name)}</span>${note ? `<small>${note}</small>` : ''}</span>${it.qty > 1 ? `<b class="qty" aria-label="Quantity ${it.qty}">${it.qty}</b>` : ''}${mini ? `<i class="mini">${icon(look.icon)}</i>` : ''}`;
  return `<li class="row${it.done ? ' off' : ''}" data-k="${pre}${id}" data-id="${id}" style="--z:${look.color}"><div class="face">${shop
    ? `<label class="tick">${sw}<span class="body">${body}</span></label>`
    : `<label class="tick">${sw}</label><button class="body" data-act="edit" data-id="${id}">${body}</button>`}</div></li>`;
}

function doneHtml(g, zs, shop, slug) {
  if (!g.done.length) return '';
  return `<section class="done" data-k="done"><div class="cap"><button data-act="fold" aria-expanded="${ui.doneOpen}">${icon('caret-right-b')}<span><span data-roll>${g.done.length}</span> checked off</span></button><button class="pill push" data-act="clear" data-store="${slug}">Clear checked</button></div>
    <div class="fold${ui.doneOpen ? ' open' : ''}"><ul class="group">${g.done.map((it) => rowHtml(it, lookFor(zs, it), { shop, pre: 'd-' })).join('')}</ul></div></section>`;
}

function storeHtml(s, g) {
  const zs = core.zones(db, s.slug);
  const shop = ui.shop;
  const n = g.left + g.checked;
  const sub = shop ? `${g.checked} of ${n} in the cart` : g.left ? `${plural(g.left, 'item')} in ${plural(g.route.filter((r) => r.left).length, 'zone')}` : n ? 'Everything is checked off' : 'Nothing on the list';
  let h = `<header class="hero" data-k="hero"><h1>${esc(s.name)}</h1><p>${sub}</p></header>`;
  if (!shop) {
    const us = core.usuals(db, s.slug);
    h += `<div class="cta" data-k="cta"><button class="go push" data-act="shop" ${n ? '' : 'hidden'}>${icon('shopping-cart-simple')}Start shopping</button><button class="alt push" data-act="restock">${icon('star')}Usuals</button></div>`;
    if (us.length) h += `<div class="tray" data-k="tray" role="group" aria-label="Usuals">${us.map((it) => chipHtml(it, zs)).join('')}</div>`;
  }
  for (const z of g.groups) {
    const look = lookOf(z.zone?.name);
    h += `<section class="zone" data-k="${esc(z.zone?.id || 'lost')}"><h2>${tile(look)}<span>${z.zone ? esc(z.zone.name) : 'Where does this go?'}</span></h2><ul class="group">${z.items.map((it) => rowHtml(it, look, { shop })).join('')}</ul></section>`;
  }
  if (!n) h += `<section class="blank" data-k="blank">${tile({ icon: 'basket', color: storeLook(s).color }, 'big')}<h2>All stocked up</h2><p>Tap a usual above, or press + to add anything.</p></section>`;
  if (shop && !g.left && n && !hold.size) {
    const min = Math.round((Date.now() - ui.tripAt) / 60000);
    h += `<section class="blank" data-k="fin"><div class="dial finring"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21.5"/><circle cx="24" cy="24" r="21.5" pathLength="100" stroke-dasharray="100 100"/></svg><svg viewBox="0 0 24 24" style="transform:none;inset:26%;width:48%;height:48%;color:var(--at)"><path d="M5.5 12.6l4.3 4.3L18.5 8.2" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="22"/></svg></div><h2>That's everything</h2><p>${plural(n, 'item')}${min > 0 && min < 300 ? ` in ${plural(min, 'minute')}` : ''}. Finish to save today as their last-bought date.</p><button class="btn main push" data-act="finish">Finish trip</button></section>`;
  }
  return h + doneHtml(g, zs, shop, s.slug);
}
const chipHtml = (it, zs) => {
  const look = lookFor(zs, it);
  const on = it.on && !it.done;
  return `<label class="chip push" style="--z:${look.color};--zf:${look.fill}"><input class="sw0" type="checkbox" switch data-on="usual" data-id="${esc(it.id)}" ${on ? 'checked' : ''}>${icon(on ? 'check-b' : look.icon)}<span>${esc(it.name)}</span></label>`;
};

function homeHtml(all, lists) {
  const total = [...lists.values()].reduce((n, g) => n + g.left, 0);
  return `<header class="hero" data-k="hero"><h1>Groceries</h1><p>${total ? `${plural(total, 'item')} across ${plural([...lists.values()].filter((g) => g.left).length, 'store')}` : 'All stocked up'}</p></header>
    <div class="cta" data-k="cta"><button class="alt push" data-act="restock">${icon('star')}Usuals</button><button class="alt push" data-act="paste">${icon('clipboard-text')}Paste a list</button></div>
    ${all.map((s) => {
      const g = lists.get(s.slug);
      const zs = core.zones(db, s.slug);
      const rows = g.groups.flatMap((z) => z.items.map((it) => rowHtml(it, lookOf(z.zone?.name), { mini: true })));
      return `<section class="store" data-k="s-${s.slug}" data-c="${esc(s.color)}"><button class="cover push" data-act="tab" data-tab="${s.slug}"><h2>${esc(s.name)}${icon('caret-right-b')}</h2><p>${g.left ? plural(g.left, 'item') : g.checked ? 'Everything is checked off' : 'Nothing on the list'}</p>${g.route.length ? `<span class="way" aria-hidden="true">${g.route.slice(0, 11).map((r) => icon(r.left ? lookOf(r.zone?.name).icon : 'check-b').replace('<svg', r.left ? '<svg' : '<svg class="fin"')).join('')}</span>` : ''}</button>
        <ul class="group">${rows.join('') || (g.checked ? '' : `<li class="quiet-line" data-k="q-${s.slug}">Tap + to start this list.</li>`)}${g.done.length ? `<li class="cell plain" data-k="c-${s.slug}"><span class="grow" style="color:var(--soft)">${g.done.length} checked off</span><button class="pill push" data-act="clear" data-store="${s.slug}">Clear checked</button></li>` : ''}</ul></section>`;
    }).join('')}`;
}

let first = true;
function render({ swap = 0 } = {}) {
  const all = allStores();
  if (ui.tab !== 'all' && !storeBy(ui.tab)) ui.tab = 'all';
  if (ui.tab === 'all') ui.shop = false;
  const cur = storeBy(ui.tab);
  const lists = new Map(all.map((s) => [s.slug, core.grouped(db, s.slug, hold)]));
  const total = [...lists.values()].reduce((n, g) => n + g.left, 0);
  const g = cur && lists.get(cur.slug);
  const anim = !first && !swap;
  for (const s of [swiped, drag]) if (s) $('.acts', s.row)?.remove();
  swiped = null;
  drag = null;

  document.body.dataset.c = document.documentElement.dataset.c = cur?.color || '';
  document.body.classList.toggle('shop', ui.shop);
  [0, 1].forEach((i) => $('#sky').style.setProperty(`--s${i + 1}`, storeLook(all[i] || all[0] || {}).color));
  $('#barname').textContent = cur?.name || 'Groceries';
  $('#more').innerHTML ||= `${icon('dots-three-b')}<i id="dot"></i>`;
  $('#plus').innerHTML ||= icon('plus-b');

  const tab = (id, name, n) => `<button data-act="tab" data-tab="${esc(id)}" ${ui.tab === id ? 'aria-current="page"' : ''}>${esc(name)}<b data-roll>${n || ''}</b></button>`;
  morph($('#tabs'), `<i class="thumb" data-keep></i>${tab('all', 'All', total)}${all.map((s) => tab(s.slug, s.name, lists.get(s.slug).left)).join('')}`, !first);

  const note = noteText ? `<p class="note" id="note" data-k="note" role="status">${icon('cloud')}${esc(noteText)}</p>` : '';
  morph(main, note + (cur ? storeHtml(cur, g) : homeHtml(all, lists)), anim);
  if (swap && !calm.matches) play(main, [{ transform: `translateX(${swap * 36}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], S.smooth);

  if (ui.shop) tripHtml(g);
  placeThumbs($('#dock'));
  const done = ui.shop && !g.left && g.checked > 0 && !hold.size;
  if (done && !wasDone && !first) celebrate(g);
  wasDone = done;
  first = false;
}

function tripHtml(g) {
  const n = g.left + g.checked;
  const now = g.route.find((r) => r.left);
  morph($('#route'), g.route.map((r) => `<button class="stopbtn push${r.left ? '' : ' fin'}" data-act="goto" data-zone="${esc(r.zone?.id || 'lost')}" ${r === now ? 'aria-current="step"' : ''} aria-label="${esc(r.zone?.name || 'No zone')}, ${r.left ? `${r.left} left` : 'done'}">${tile(r.left ? lookOf(r.zone?.name) : { icon: 'check-b', color: '#0000' })}${r.left ? `<b data-roll>${r.left}</b>` : ''}</button>`).join(''));
  const p = n ? (100 * g.checked) / n : 0;
  morph($('#trip'), `<div class="dial" aria-hidden="true"><svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="20.5"/><circle cx="24" cy="24" r="20.5" pathLength="100" stroke-dasharray="${p} 100" style="opacity:${p ? 1 : 0}"/></svg><b data-roll>${g.left}</b></div>
    <div class="now" role="status" aria-label="${now ? `Next: ${esc(now.zone?.name || 'no zone yet')}, ${plural(now.left, 'item')}. ${g.left} left in all` : 'All done'}"><span>${now ? esc(now.zone?.name || 'No zone yet') : 'All done'}</span>${now ? '' : '<small>Nice work</small>'}</div>
    ${'wakeLock' in navigator ? `<button class="round quiet" data-act="wake" aria-pressed="${ui.wake}" aria-label="Keep screen on">${icon('sun')}</button>` : ''}<button class="btn main push" data-act="finish">Done</button>`);
  const at = $('#route [aria-current]');
  if (at) $('#route').scrollTo({ left: at.offsetLeft - innerWidth / 2 + 20, behavior: calm.matches ? 'auto' : 'smooth' });
}

function celebrate(g) {
  const card = $('[data-k=fin]');
  if (!card) return;
  sound.play('done');
  tap();
  card.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
  const [ring, mark] = [$('circle + circle', card), $('path', card)];
  if (!calm.matches) {
    ring.animate([{ strokeDasharray: '0 100' }, { strokeDasharray: '100 100' }], { duration: 700, easing: 'cubic-bezier(.3,.7,.2,1)' });
    mark.animate([{ strokeDashoffset: 22 }, { strokeDashoffset: 0 }], { duration: 320, delay: 480, fill: 'backwards', easing: 'cubic-bezier(.3,.7,.3,1)' });
    play($('.finring', card), [{ transform: 'scale(.7)' }, { transform: 'none' }], S.bouncy);
  }
  setTimeout(() => { if (card.isConnected) burst($('.finring', card), g.route.map((r) => lookOf(r.zone?.name).color), 22, 70, 8); }, 560);
}

/* ---------- toast and popover ---------- */

const toastEl = $('#toast');
let toastTimer;
function toast(text, action, fn) {
  // A modal sheet makes everything outside it untouchable, so the toast moves inside while one is open.
  const host = nav.length ? sheet : document.body;
  const showing = !toastEl.hidden && toastEl.parentElement === host;
  if (toastEl.parentElement !== host) host.append(toastEl);
  toastEl.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  toastEl.hidden = false;
  toastEl.getAnimations().forEach((a) => a.cancel());
  play(toastEl, showing ? [{ transform: 'scale(.97)' }, { transform: 'none' }] : [{ transform: 'translateY(26px) scale(.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], S.snappy);
  if (action) $('button', toastEl).onclick = (e) => { e.stopPropagation(); hideToast(); tap(); fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6000 : 3200);
}
function hideToast() {
  clearTimeout(toastTimer);
  if (toastEl.hidden) return;
  const a = play(toastEl, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.94)', opacity: 0 }], { duration: 170, easing: 'ease-in' });
  a.finished.then(() => { toastEl.hidden = true; }, () => {});
}

// A small glass menu that grows out of the button you pressed.
function popover(anchor, options) {
  const r = anchor.getBoundingClientRect();
  const el = document.createElement('div');
  el.id = 'pop';
  el.innerHTML = `<div class="glass" role="menu">${options.map((o, i) => `<button role="menuitem" data-i="${i}" class="${o.bad ? 'bad' : ''}">${icon(o.icon)}<span>${esc(o.text)}</span></button>`).join('')}</div>`;
  document.body.append(el);
  const box = el.firstChild;
  box.style.right = `${Math.max(16, innerWidth - r.right)}px`;
  box.style.bottom = `${innerHeight - r.top + 14}px`;
  box.style.transformOrigin = 'calc(100% - 44px) calc(100% + 40px)';
  play(box, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], S.snappy);
  const shut = () => { document.removeEventListener('keydown', key); play(box, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.6)' }], { duration: 150, easing: 'ease-in' }).finished.finally(() => el.remove()); el.inert = true; };
  const key = (e) => { if (e.key === 'Escape') shut(); };
  document.addEventListener('keydown', key);
  el.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('button'); shut(); if (b) { tap(); options[b.dataset.i].do(); } });
  $('button', box).focus({ preventScroll: true });
}

/* ---------- adding ---------- */

function addEntries(slug, entries, quiet) {
  const undo = [];
  const results = entries.map((e) => { const r = core.addItem(db, slug, e); undo.unshift(...r.undo); return r; });
  const s = storeBy(slug);
  let text;
  let plain = false;
  if (results.length > 1) {
    const b = results.filter((r) => r.status === 'bumped').length;
    text = `Added ${results.length - b} to ${s.name}${b ? `, raised the quantity on ${b}` : ''}`;
  } else {
    const [r] = results;
    plain = r.status !== 'bumped';
    text = plain ? `Added ${r.name}` : `${r.name} was already on the list. Now ×${r.qty}`;
    const other = allStores().find((o) => o.slug !== slug && db.recs[core.itemId(o.slug, r.name)]?.f.on && !db.recs[core.itemId(o.slug, r.name)].f.done);
    if (other) { text += `. Also on your ${other.name} list`; plain = false; }
  }
  undoable(undo, quiet && plain ? '' : text);
  sound.play('pop');
  return results;
}

/* ---------- sheets ---------- */

const sheet = $('#sheet');
const panel = $('#panel');
let nav = []; // open pages, deepest last: { name, args }
const page = () => nav.at(-1);

// Top of a page. A pushed page gets a back arrow; a page that edits something gets a tick to confirm.
function head(title, { edits = false, middle = '', ok = '' } = {}) {
  const deep = nav.length > 1;
  const left = deep ? `<button type="button" class="round quiet" data-act="back" aria-label="Back">${icon('caret-left-b')}</button>`
    : edits ? `<button type="button" class="round quiet" data-act="cancel" aria-label="Cancel">${icon('x-b')}</button>` : '<span></span>';
  const right = edits ? `<button type="button" class="round tint" data-act="${ok || (deep ? 'back' : 'close')}" data-ok="1" aria-label="Save">${icon('check-b')}</button>`
    : `<button type="button" class="round quiet" data-act="close" aria-label="Close">${icon('x-b')}</button>`;
  return `<div class="head">${left}${middle || `<h2>${esc(title)}</h2>`}${right}</div>`;
}
const intro = (ic, color, title, text) => `<div class="intro">${tile({ icon: ic, color }, 'big')}<h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}</div>`;

function ago(day) {
  if (!day) return 'Not bought yet';
  const [y, m, d] = day.split('-').map(Number);
  const n = Math.round((new Date(new Date().setHours(0, 0, 0, 0)) - new Date(y, m - 1, d)) / 86400000);
  return n <= 0 ? 'Bought today' : n === 1 ? 'Bought yesterday' : `Bought ${n} days ago`;
}
const STATUS = { off: 'Off. On this phone only', connecting: 'Connecting…', sending: 'Sending changes…', live: 'On. Both phones are up to date', offline: 'Offline. Changes will sync when signal returns', error: 'Not syncing' };
const C = { share: '#1f86f0', paste: '#f08a12', stores: '#26a35a', items: '#8a55e0', sync: '#1a8fd8', backup: '#6b7688', sound: '#e0508a' };
const stepper = (name, v, label) => `<div class="step" role="group" aria-label="${label}"><button type="button" data-act="step" data-by="-1" aria-label="Less">${icon('minus-b')}</button><output data-name="${name}">${v}</output><button type="button" data-act="step" data-by="1" aria-label="More">${icon('plus-b')}</button></div>`;

const inCatalog = () => nav.some((p) => p.name === 'catalog');
const PAGES = {
  menu: () => `${head('Menu')}
    <button class="sync push" data-act="sync">${icon('cloud')}<span class="grow">Live sync<small>${esc(STATUS[status.state])}</small></span>${icon('caret-right-b')}</button>
    <div class="quad">
      <button class="push" style="--z:${C.share}" data-act="share">${icon('link-b')}<span>Share list link</span></button>
      <button class="push" style="--z:${C.paste}" data-act="paste">${icon('clipboard-text')}<span>Paste a list</span></button>
      <button class="push" style="--z:${C.stores}" data-act="stores">${icon('storefront')}<span>Stores and zones</span></button>
      <button class="push" style="--z:${C.items}" data-act="catalog">${icon('stack')}<span>All items</span></button></div>
    <div class="group"><button class="cell" data-act="backup">${tile({ icon: 'archive', color: C.backup })}<span class="grow">Backup and restore</span>${icon('caret-right-b')}</button>
      <label class="cell">${tile({ icon: 'speaker-high', color: C.sound })}<span class="grow">Sounds</span><input class="sw" type="checkbox" switch data-on="sound" ${ui.sound ? 'checked' : ''}></label></div>
    <p class="hint" id="version" style="text-align:center;padding-top:14px">Version ${esc(version.id.slice(0, 6))}, published ${new Date(version.published).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>`,

  add({ slug = target(), q = '', added = [] }) {
    const zs = core.zones(db, slug);
    const s = storeBy(slug);
    const last = core.parseQuick(q).at(-1);
    const known = last && core.items(db, slug).find((i) => i.id === core.itemId(slug, last.name));
    const zone = last && zs.find((z) => z.id === core.zoneOf(zs, known || last));
    const look = zone ? lookOf(zone.name) : { icon: 'basket', color: storeLook(s).color };
    const hits = last && !q.includes(',') ? core.search(db, slug, last.name, 6) : [];
    const us = core.usuals(db, slug);
    return `${head('', { middle: allStores().length > 1 ? seg(slug, 'pick', 'Add to') : `<h2>Add to ${esc(s.name)}</h2>` })}
      <form id="entry" class="entry" autocomplete="off">${tile(look)}<input id="q" type="text" enterkeyhint="done" autocapitalize="sentences" autocorrect="on" maxlength="300" placeholder="Add to ${esc(s.name)}" aria-label="Add an item to ${esc(s.name)}"><button class="round tint" id="go" aria-label="Add" ${last ? '' : 'disabled'}>${icon('arrow-up-b')}</button></form>
      <p class="hint" style="padding:10px 14px 0;min-height:30px" aria-live="polite">${last ? (zone ? `Goes in ${esc(zone.name)}` : hits.length ? 'Tap a match, or keep typing' : "Not sure where this goes. You can set its zone after adding") : 'Separate several with commas'}</p>
      ${hits.length ? `<div class="group" style="margin-top:10px">${hits.map((it) => { const on = it.on && !it.done; return `<button type="button" class="cell" data-act="hit" data-name="${esc(it.name)}">${tile(lookFor(zs, it))}<span class="grow">${esc(it.name)}${it.note || on ? `<small>${on ? `On the list${it.qty > 1 ? `, ×${it.qty}` : ''}` : esc(it.note)}</small>` : ''}</span>${icon('plus-b')}</button>`; }).join('')}</div>` : ''}
      ${added.length && !last ? `<h3 class="label">Just added</h3><div class="chips" id="added">${added.map((n) => { const l = lookFor(zs, db.recs[core.itemId(slug, n)] ? { id: '', ...db.recs[core.itemId(slug, n)].f } : { name: n }); return `<span class="chip still" style="--z:${l.color}">${icon(l.icon)}<span>${esc(n)}</span></span>`; }).join('')}</div>` : ''}
      ${!last && us.length ? `<h3 class="label">Usuals</h3><div class="chips">${us.map((it) => chipHtml(it, zs)).join('')}</div>` : ''}`;
  },

  restock({ slug = target() }) {
    const zs = core.zones(db, slug);
    const us = core.usuals(db, slug);
    return `${head('Restock usuals', { middle: allStores().length > 1 ? seg(slug, 'pick') : '' })}
      <div class="intro" style="padding-bottom:16px"><h3>What are you out of?</h3><p>Your most-bought items come first.</p></div>
      ${us.length ? `<div class="wall">${us.map((it) => {
        const look = lookFor(zs, it);
        const on = it.on && !it.done;
        const q = on ? it.qty : it.dq;
        return `<label class="brick push" style="--z:${look.color};--zf:${look.fill}"><input class="sw0" type="checkbox" switch data-on="usual" data-quiet="1" data-id="${esc(it.id)}" ${on ? 'checked' : ''}>${tile(look)}<span class="nm">${esc(it.name)}${q > 1 ? ` ×${q}` : ''}<small>${it._n ? `${ago(it._last)}, ${it._n}×` : esc(it.note || [zs.find((z) => z.id === core.zoneOf(zs, it))?.name].find((z) => z !== it.name) || 'Not bought yet')}</small></span><i class="mark">${icon('check-b')}</i></label>`;
      }).join('')}</div>` : '<p class="hint" style="text-align:center">No usuals here yet. Open an item and turn on "One of our usuals".</p>'}`;
  },

  edit({ id }) {
    const r = db.recs[id]?.f;
    if (!r?.name) return `${head('')}${intro('question', '#6d7a88', 'Item removed', 'It was deleted on the other phone.')}`;
    const slug = core.storeOf(id);
    const zs = core.zones(db, slug);
    const it = { id, ...r };
    const zone = core.zoneOf(zs, it);
    const look = lookOf(zs.find((z) => z.id === zone)?.name);
    const n = core.buys(it).length;
    return `${head(storeBy(slug)?.name || '', { edits: true })}<form class="stack" id="edit" data-id="${esc(id)}" autocomplete="off">
      <div class="intro" style="padding-bottom:4px">${tile(look, 'big')}<input class="name" type="text" name="name" value="${esc(r.name)}" maxlength="80" aria-label="Name" enterkeyhint="done"><p>${ago(core.lastBought(it))}${n > 1 ? `, ${n} times in all` : ''}</p></div>
      <div class="group">${r.on ? `<div class="cell plain"><span class="grow">Quantity</span>${stepper('qty', r.qty || 1, 'Quantity')}</div>
        <div class="cell plain"><label class="grow"><small>Note for this trip</small><input type="text" name="trip" value="${esc(r.trip)}" maxlength="140" placeholder="e.g. for chowder" enterkeyhint="done"></label></div>` : ''}
        <div class="cell plain"><label class="grow"><small>Always show</small><input type="text" name="note" value="${esc(r.note)}" maxlength="140" placeholder="Brand, size or item number" enterkeyhint="done"></label></div></div>
      <div class="group"><div class="cell">${tile(look)}<span class="grow">Zone</span><span class="val">${esc(zs.find((z) => z.id === zone)?.name || 'Choose')}</span>${icon('caret-up-down-b')}<select name="zone" aria-label="Zone">${`<option value="">No zone yet</option>${zs.map((z, i) => `<option value="${esc(z.id)}" ${z.id === zone ? 'selected' : ''}>${i + 1}. ${esc(z.name)}</option>`).join('')}`}</select></div>
        <label class="cell">${tile({ icon: 'star', color: '#f0a30a' })}<span class="grow">One of our usuals</span><input class="sw" type="checkbox" switch name="usual" ${core.isUsual(it) ? 'checked' : ''}></label>
        <div class="cell plain"><span class="grow">Usual quantity</span>${stepper('dq', r.dq || 1, 'Usual quantity')}</div></div>
      <div class="group">${allStores().filter((s) => s.slug !== slug).map((s) => `<button type="button" class="cell" data-act="move" data-store="${s.slug}">${tile(storeLook(s))}<span class="grow">Move to ${esc(s.name)}</span>${icon('arrow-right-b')}</button>`).join('')}
        ${r.on ? `<button type="button" class="cell" data-act="unlist" data-id="${esc(id)}">${tile({ icon: 'x-b', color: '#6d7a88' })}<span class="grow">Take off the list</span></button>` : `<button type="button" class="cell" data-act="relist" data-id="${esc(id)}">${tile({ icon: 'plus-b', color: '#26a35a' })}<span class="grow">Add to the list</span></button>`}
        <button type="button" class="cell bad" data-act="del" data-id="${esc(id)}">${tile({ icon: 'trash-b', color: '#dd3b40' })}<span class="grow">Delete item</span></button></div></form>`;
  },

  catalog({ slug = target(), q = '' }) {
    const zs = core.zones(db, slug);
    const typed = q.trim();
    const exact = typed && core.items(db, slug).some((it) => it.id === core.itemId(slug, typed));
    const list = q.trim() ? core.search(db, slug, q, 200) : core.items(db, slug).sort((a, b) => a.name.localeCompare(b.name));
    return `${head('', { middle: allStores().length > 1 ? seg(slug, 'pick') : '<h2>All items</h2>' })}
      <div class="field" style="margin-bottom:14px">${icon('magnifying-glass-b')}<input type="search" id="catq" value="${esc(q)}" placeholder="Search ${plural(core.items(db, slug).length, 'item')}" aria-label="Search items"></div>
      ${exact ? '' : `<div class="group" style="margin-bottom:14px"><button class="cell act" data-act="fresh">${tile({ icon: 'plus-b', color: storeLook(storeBy(slug)).color })}<span class="grow">${typed ? `Add “${esc(typed)}”` : 'New item'}</span>${icon('caret-right-b')}</button></div>`}
      <div class="group">${list.map((it) => { const z = zs.find((x) => x.id === core.zoneOf(zs, it)); return `<button class="cell" data-act="edit" data-id="${esc(it.id)}">${tile(lookOf(z?.name))}<span class="grow">${esc(it.name)}<small>${esc([z?.name || 'No zone yet', core.isUsual(it) && 'usual', it.note].filter(Boolean).join(' · '))}</small></span>${icon('caret-right-b')}</button>`; }).join('') || '<p class="quiet-line">No items match.</p>'}</div>`;
  },

  // A new entry for All items. Everything typed lives in the page's arguments, so it can redraw as you go.
  fresh({ slug, name = '', note = '', zone, usual = false, list = false }) {
    const zs = core.zones(db, slug);
    const at = zone !== undefined ? zs.find((z) => z.id === zone) : name.trim() && zs.find((z) => z.id === core.guessZone(zs, name));
    const look = at ? lookOf(at.name) : { icon: 'basket', color: storeLook(storeBy(slug)).color };
    return `${head('New item', { edits: true, ok: 'savefresh', middle: allStores().length > 1 ? seg(slug, 'pick', 'Store') : '' })}<form class="stack" id="fresh" autocomplete="off">
      <div class="intro" style="padding-bottom:4px">${tile(look, 'big')}<input class="name" type="text" name="name" value="${esc(name)}" maxlength="80" placeholder="New item" aria-label="Name" autocapitalize="sentences" enterkeyhint="done"><p>${at ? `Goes in ${esc(at.name)}` : name.trim() ? 'Pick a zone, or leave it for later' : `Adds to your ${esc(storeBy(slug).name)} items`}</p></div>
      <div class="group"><div class="cell plain"><label class="grow"><small>Always show</small><input type="text" name="note" value="${esc(note)}" maxlength="140" placeholder="Brand, size or item number" enterkeyhint="done"></label></div></div>
      <div class="group"><div class="cell">${tile(look)}<span class="grow">Zone</span><span class="val">${esc(at?.name || 'Choose')}</span>${icon('caret-up-down-b')}<select name="zone" aria-label="Zone"><option value="">No zone yet</option>${zs.map((z, i) => `<option value="${esc(z.id)}" ${z.id === at?.id ? 'selected' : ''}>${i + 1}. ${esc(z.name)}</option>`).join('')}</select></div>
        <label class="cell">${tile({ icon: 'star', color: '#f0a30a' })}<span class="grow">One of our usuals</span><input class="sw" type="checkbox" switch name="usual" ${usual ? 'checked' : ''}></label>
        <label class="cell">${tile({ icon: 'list-dashes-b', color: '#26a35a' })}<span class="grow">Put it on the list now</span><input class="sw" type="checkbox" switch name="list" ${list ? 'checked' : ''}></label></div></form>`;
  },

  stores({ slug = target() }) {
    const s = storeBy(slug) || allStores()[0];
    const many = allStores().length > 1;
    const add = '<h3 class="label">Add a store</h3><form class="field" id="addstore"><input type="text" name="name" maxlength="40" placeholder="Store name" aria-label="Store name"><button class="pill push">Add</button></form>';
    if (!s) return `${head('Stores and zones')}${add}`;
    const zs = core.zones(db, s.slug);
    return `${head('Stores and zones', { middle: many ? seg(s.slug, 'pick') : '' })}
      <div class="intro" style="padding-bottom:16px"><h3>Your walk through ${esc(s.name)}</h3><p>Drag zones into the order you reach them. Tap one to rename it.</p></div>
      <ul class="zones group" data-store="${s.slug}">${zs.map((z, i) => `<li data-k="${esc(z.id)}" data-id="${esc(z.id)}"><button class="nm" data-act="zone" data-id="${esc(z.id)}">${tile(lookOf(z.name))}<span>${esc(z.name)}</span></button><button class="mv" data-act="bump" data-id="${esc(z.id)}" data-by="-1" ${i ? '' : 'disabled'} aria-label="Move ${esc(z.name)} up">${icon('caret-up-b')}</button><button class="mv" data-act="bump" data-id="${esc(z.id)}" data-by="1" ${i < zs.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(z.name)} down">${icon('caret-down-b')}</button><span class="grip" aria-hidden="true">${GRIP}</span></li>`).join('')}</ul>
      <form class="field" id="addzone" style="margin-top:12px"><input type="text" name="name" maxlength="60" placeholder="New zone" aria-label="New zone name"><button class="pill push">Add</button></form>
      <h3 class="label">Or just describe it</h3>
      <form class="stack" id="describe"><textarea class="box" name="text" rows="3" aria-label="Walking order" placeholder="Produce → Deli → Center aisles → Dairy → Frozen"></textarea><p class="hint">Use arrows, commas or one per line. Zones you don't mention stay at the end.</p><button class="btn push">Use this order</button></form>
      <h3 class="label">Store</h3>
      <div class="stack"><form class="field" id="renamestore"><input type="text" name="name" maxlength="40" value="${esc(s.name)}" aria-label="Store name"><button class="pill push">Rename</button></form>
      <div class="group swatches" role="group" aria-label="Store colour">${['green', 'blue', 'red', 'purple', 'orange', 'teal'].map((c) => `<button type="button" class="push" data-c="${c}" data-act="color" data-color="${c}" aria-pressed="${c === s.color}" aria-label="${c}">${icon('check-b')}</button>`).join('')}</div>
      ${many ? `<div class="group"><button class="cell bad" data-act="delstore" data-store="${s.slug}">${tile({ icon: 'trash-b', color: '#dd3b40' })}<span class="grow">Delete ${esc(s.name)}</span></button></div>` : ''}</div>${add}`;
  },

  zone({ id }) {
    const z = db.recs[id].f;
    return `${head(storeBy(core.storeOf(id))?.name, { edits: true })}<form class="stack" id="zone" data-id="${esc(id)}"><div class="intro" style="padding-bottom:0">${tile(lookOf(z.name), 'big')}<input class="name" type="text" name="name" value="${esc(z.name)}" maxlength="60" aria-label="Zone name" enterkeyhint="done"></div>
      <h3 class="label">What belongs here</h3><textarea class="box" name="kw" rows="7" aria-label="What belongs here">${esc(z.kw)}</textarea><p class="hint">Separate with commas. The closest match wins, so "peanut butter" beats "butter".</p>
      <div class="group"><button type="button" class="cell bad" data-act="delzone" data-id="${esc(id)}">${tile({ icon: 'trash-b', color: '#dd3b40' })}<span class="grow">Delete zone</span></button></div></form>`;
  },

  paste({ text = '', all = false }) {
    const link = core.shareCodeIn(text);
    const found = link ? [] : core.parseList(text, allStores(), target());
    const ticked = found.filter((e) => e.checked).length;
    const list = found.filter((e) => all || !e.checked);
    return `${head('')}${intro('clipboard-text', C.paste, 'Paste a list', "From Notes, a text, or a list link. Put a store's name on its own line to switch lists.")}
      <form class="stack" id="paste"><textarea class="box" name="text" rows="${text ? 5 : 7}" aria-label="List" placeholder="Wegmans&#10;Potatoes - for chowder&#10;2 avocados&#10;&#10;Costco&#10;Eggs"></textarea>
      ${ticked ? `<div class="group"><label class="cell plain"><span class="grow">Also add ${plural(ticked, 'checked-off line')}</span><input class="sw" type="checkbox" switch data-on="pasteall" ${all ? 'checked' : ''}></label></div>` : ''}
      <button class="btn main wide push" ${list.length || link ? '' : 'disabled'}>${link ? 'Open list link' : list.length ? `Add ${plural(list.length, 'item')}` : 'Add'}</button>
      ${allStores().map((s) => { const l = list.filter((e) => e.store === s.slug); const zs = core.zones(db, s.slug); return l.length ? `<div><h3 class="label" style="margin-bottom:8px">${esc(s.name)}</h3><div class="chips">${l.slice(0, 60).map((e) => { const k = lookFor(zs, { ...(db.recs[core.itemId(s.slug, e.name)]?.f || {}), name: e.name }); return `<span class="chip still" style="--z:${k.color}">${icon(k.icon)}<span>${esc(e.name)}${e.qty ? ` ×${e.qty}` : ''}</span></span>`; }).join('')}</div></div>` : ''; }).join('')}</form>`;
  },

  merge({ recs }) {
    const p = core.previewMerge(db, recs);
    const part = (title, list) => (list.length ? `<h3 class="label">${title}</h3><div class="chips">${list.map((i) => { const slug = core.storeOf(i.id); const l = lookFor(core.zones(db, slug), i); return `<span class="chip still" style="--z:${l.color}">${icon(l.icon)}<span>${esc(i.name)}</span></span>`; }).join('')}</div>` : '');
    const any = p.added.length + p.removed.length + p.changed.length;
    const safari = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    return `${head('')}${intro('link-b', C.share, any ? 'Merge this list?' : 'Already up to date', any ? 'Nothing already on your list is lost.' : 'Your list has everything in this link.')}${part(`Adds ${p.added.length}`, p.added)}${part(`Updates ${p.changed.length}`, p.changed)}${part(`Takes off ${p.removed.length}`, p.removed)}
      <div class="stack" style="margin-top:22px"><button class="btn main wide push" data-act="domerge">${any ? 'Merge' : 'OK'}</button>${safari ? '<button class="btn wide push" data-act="copylink">Copy link</button><p class="hint">Using the Home Screen app? It keeps its own copy of the list. Copy this link, then open the app and use Menu, Paste a list.</p>' : ''}</div>`;
  },

  sync({ err = '', busy = false }) {
    if (!config) {
      return `${head('')}${intro('cloud', C.sync, 'Live sync', "Keeps both phones matched as you shop. It isn't connected yet, so use a list link for now.")}
        <div class="stack"><button class="btn main wide push" data-act="share">${icon('link-b')}Share list link</button><p class="hint">To turn it on, put the app on Firebase Hosting. It's free and takes about 10 minutes, once, on a computer. The steps are in the README, under "Turn on live sync".</p></div>`;
    }
    if (room) {
      return `${head('')}${intro('cloud', C.sync, 'Live sync', `${esc(STATUS[status.state])}${status.detail ? `. ${esc(status.detail)}` : ''}`)}
        <div class="stack"><div class="code" aria-label="Household code ${esc(room.code)}">${[...room.code].map((c) => (c === '-' ? '<i>-</i>' : `<span>${esc(c)}</span>`)).join('')}</div>${room.pass ? `<p class="hint" style="text-align:center">Passcode: ${esc(room.pass)}</p>` : ''}
        <button class="btn main wide push" data-act="invite">${icon('export-b')}Send invite</button><p class="hint">On the other phone, open this same web address, add it to the Home Screen, then enter the code under Menu, Live sync.</p>
        <div class="group"><button class="cell bad plain" data-act="leave">Stop syncing this phone</button></div></div>`;
    }
    return `${head('')}${intro('cloud', C.sync, 'Live sync', 'Keeps both phones matched as you shop.')}
      <form class="stack" id="join"><h3 class="label">Have a code from the other phone?</h3><div class="group"><div class="cell plain"><label class="grow"><small>Household code</small><input type="text" name="code" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABCD-2345" maxlength="20"></label></div><div class="cell plain"><label class="grow"><small>Passcode, if you set one</small><input type="text" name="pass" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"></label></div></div>
      ${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}<button class="btn main wide push" ${busy ? 'disabled' : ''}>${busy ? 'Checking…' : 'Join'}</button></form>
      <form class="stack" id="create"><h3 class="label" style="margin-top:26px">First phone?</h3><div class="group"><div class="cell plain"><label class="grow"><small>Passcode (optional)</small><input type="text" name="pass" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"></label></div></div><button class="btn wide push">Start a household</button></form>`;
  },

  backup: () => `${head('')}${intro('archive', C.backup, 'Backup and restore', 'Your lists, stores, zones, usuals and purchase dates in one file.')}
    <div class="stack"><button class="btn main wide push" data-act="export">${icon('export-b')}Save a backup</button><label class="btn wide push">Open a backup<input class="sw0" type="file" id="file" accept="application/json,.json"></label></div>`,

  imported: ({ recs }) => `${head('')}${intro('archive', C.backup, 'Use this backup?', `It has ${plural(Object.keys(recs).filter((k) => k.startsWith('i:')).length, 'item')}.`)}
    <div class="stack"><button class="btn main wide push" data-act="domerge">Merge with what's here</button><p class="hint">Keeps the newest version of everything.</p>
    <div class="group"><button class="cell bad plain" data-act="restore">Replace everything</button></div><p class="hint">Goes back to exactly what the backup had${room ? ', on both phones' : ''}.</p></div>`,
};
const TALL = new Set(['add', 'restock', 'catalog', 'stores']);
const OWN_COLOR = { paste: 'orange', menu: '', sync: 'blue', backup: '', merge: 'blue', imported: '' };

// Some pages save as you leave them, however you leave. Cancel is the one way out that doesn't.
const SAVE = {
  edit() {
    const form = $('#edit');
    if (!form) return null;
    const { id } = form.dataset;
    const was = db.recs[id]?.f;
    if (!was?.name) return null;
    const zs = core.zones(db, core.storeOf(id));
    const val = (n) => form.elements[n]?.value.trim();
    const num = (n) => { const o = $(`output[data-name=${n}]`, form); return o ? +o.textContent : undefined; };
    const f = { name: val('name') };
    if (num('qty') !== undefined && num('qty') !== (was.qty || 1)) f.qty = num('qty');
    if (num('dq') !== (was.dq || 1)) f.dq = num('dq');
    if (form.elements.trip && val('trip') !== (was.trip || '')) f.trip = val('trip') || null;
    if (val('note') !== (was.note || '')) f.note = val('note') || null;
    if (val('zone') !== (core.zoneOf(zs, { id, ...was }) || '')) f.zone = val('zone') || null;
    if (form.elements.usual.checked !== core.isUsual({ id, ...was })) f.usual = form.elements.usual.checked ? 1 : 0;
    const r = core.editItem(db, id, f);
    return { ...r, text: r.merged ? `Merged with ${db.recs[r.id].f.name}` : `Saved ${db.recs[r.id].f.name}` };
  },
  zone() {
    const form = $('#zone');
    if (!form) return null;
    const { id } = form.dataset;
    const name = form.elements.name.value.trim() || db.recs[id].f.name;
    return { id, undo: core.commit(db, [[id, { name, kw: form.elements.kw.value.trim() }]]), text: `Saved ${name}` };
  },
};
const savePage = () => SAVE[page()?.name]?.();
function finishSave(r) { if (r?.undo.length) undoable(r.undo, r.text); }

function drawPage() {
  const { name, args } = page();
  const slug = args.id ? core.storeOf(args.id) : args.slug || target();
  sheet.dataset.c = name in OWN_COLOR ? OWN_COLOR[name] : storeBy(slug)?.color || '';
  panel.classList.toggle('tall', TALL.has(name));
  return `<div class="page" data-page="${name}">${PAGES[name](args)}</div>`;
}
function show(name, args = {}, dir = 1) {
  if (dir > 0) { if (nav.length) page().top = panel.scrollTop; nav.push({ name, args }); }
  const was = sheet.open && !closing ? panel.offsetHeight : 0;
  const settle = () => { panel.scrollTop = dir < 0 ? page().top || 0 : 0; placeThumbs(panel); };
  if (was) {
    document.activeElement?.blur?.();
    panel.innerHTML = drawPage();
    settle();
    const now = panel.offsetHeight;
    if (now !== was && !calm.matches) play(panel, [{ height: `${was}px` }, { height: `${now}px` }], S.smooth);
    play(panel.firstChild, [{ transform: `translateX(${dir * 60}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], S.smooth);
    return;
  }
  closing = false;
  panel.getAnimations().forEach((a) => a.cancel());
  panel.innerHTML = drawPage();
  hideToast();
  if (!sheet.open) sheet.showModal();
  sheet.classList.add('up');
  settle();
  if (name === 'add') {
    // Opens out of the + button. The field must take focus inside the tap for the keyboard to appear.
    grown = true;
    play(panel, [fromPlus(29), fromPlus(1000)], S.smooth);
    $('#q').focus({ preventScroll: true });
  } else {
    grown = false;
    play(panel, [{ transform: 'translateY(calc(100% + 40px))' }, { transform: 'none' }], S.smooth);
    panel.focus?.();
    if (document.activeElement && sheet.contains(document.activeElement)) document.activeElement.blur();
  }
}
let grown = false;
function fromPlus(radius) {
  const r = $('#plus').getBoundingClientRect();
  const p = panel.getBoundingClientRect();
  return { clipPath: `circle(${radius}px at ${r.left + r.width / 2 - p.left}px ${r.top + r.height / 2 - p.top}px)` };
}
const redraw = (args) => { Object.assign(page().args, args); refreshSheet(true); };
function back(save = true) {
  const r = save ? savePage() : null;
  nav.pop();
  if (!nav.length) { shut(); } else show(page().name, page().args, -1);
  finishSave(r);
}
let closing = false;
function shut(from = 0) {
  if (closing || !sheet.open) return;
  closing = true;
  nav = [];
  document.activeElement?.blur?.();
  if (toastEl.parentElement === sheet) { toastEl.hidden = true; document.body.append(toastEl); }
  sheet.classList.remove('up');
  const into = grown && !from && !calm.matches;
  const a = play(panel, into ? [fromPlus(900), fromPlus(0)] : [{ transform: `translateY(${from}px)` }, { transform: 'translateY(calc(100% + 40px))' }], { duration: calm.matches ? 1 : into ? 260 : 300, easing: into ? 'cubic-bezier(.3,.6,.4,1)' : 'cubic-bezier(.32,.1,.6,1)', fill: 'forwards' });
  a.finished.catch(() => {}).then(() => {
    if (!closing) return;
    closing = false;
    sheet.close();
    a.cancel();
    panel.innerHTML = '';
    panel.style.transform = '';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  });
}
function close(save = true, from = 0) {
  const r = save ? savePage() : null;
  shut(from);
  finishSave(r);
}
sheet.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });

// Pages draw themselves from their arguments, so a change underneath just redraws in place;
// typed text and the cursor are left alone. Forms with unsaved edits are skipped.
let dragging = false;
function refreshSheet(force) {
  if (!nav.length || dragging || closing || (!force && ['edit', 'zone', 'merge', 'imported'].includes(page().name))) return;
  const live = '.entry .tile, #fresh .intro .tile';
  const face = () => $('use', $(live, panel) || document.createElement('i'))?.getAttribute('href');
  const was = face();
  morph(panel, drawPage());
  placeThumbs(panel);
  if (was && face() !== was) play($(live, panel), [{ transform: 'scale(.6) rotate(-12deg)' }, { transform: 'none' }], S.bouncy);
}

// Pull a sheet down by its top to dismiss it.
panel.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, input, textarea, .seg') || !e.target.closest('.head, .intro') || panel.scrollTop > 0 || e.button) return;
  const y0 = e.clientY;
  let y = 0;
  let last = [e.timeStamp, y0];
  let speed = 0;
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    const d = ev.clientY - y0;
    y = d > 0 ? d : -Math.sqrt(-d) * 1.6;
    const dt = ev.timeStamp - last[0];
    if (dt > 0) speed = 0.7 * ((ev.clientY - last[1]) / dt) + 0.3 * speed;
    last = [ev.timeStamp, ev.clientY];
    panel.style.transform = `translateY(${y}px)`;
    sheet.style.setProperty('--dim', Math.max(0.05, 0.42 * (1 - Math.max(0, y) / panel.offsetHeight)));
  };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    for (const t of ['pointermove', 'pointerup', 'pointercancel']) document.removeEventListener(t, t === 'pointermove' ? move : end);
    sheet.style.removeProperty('--dim');
    panel.style.transform = '';
    if (ev.type === 'pointerup' && (y > 130 || (speed > 0.6 && y > 24))) { tap(); close(true, y); } 
    else if (y) play(panel, [{ transform: `translateY(${y}px)` }, { transform: 'none' }], S.snappy);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
});

/* ---------- taps ---------- */

function leaveTrip(clear) {
  const slug = ui.tab;
  ui.shop = false;
  ui.doneOpen = false;
  saveUi();
  keepAwake();
  const r = clear ? core.clearChecked(db, slug) : { count: 0 };
  if (r.count) undoable(r.undo, `${plural(r.count, 'item')} saved to your history`); else render();
  scrollTo({ top: 0, behavior: 'smooth' });
}

const ACT = {
  tab(d) {
    if (d.tab === ui.tab) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const order = ['all', ...allStores().map((s) => s.slug)];
    const dir = Math.sign(order.indexOf(d.tab) - order.indexOf(ui.tab));
    ui.tab = d.tab;
    if (ui.tab !== 'all') ui.target = ui.tab;
    ui.doneOpen = false;
    hold.clear();
    saveUi();
    scrollTo(0, 0);
    render({ swap: dir });
  },
  shop() {
    ui.shop = true;
    ui.doneOpen = false;
    ui.tripAt = Date.now();
    saveUi();
    keepAwake(true);
    render();
    scrollTo({ top: 0, behavior: 'smooth' });
  },
  finish(d, el) {
    const g = core.grouped(db, ui.tab);
    if (!g.checked) { leaveTrip(false); return; }
    if (!g.left) { leaveTrip(true); return; }
    popover(el, [
      { icon: 'check-b', text: `Clear ${g.checked} and finish`, do: () => leaveTrip(true) },
      { icon: 'list-dashes-b', text: 'Keep on the list', do: () => leaveTrip(false) },
    ]);
  },
  goto(d) {
    const el = main.querySelector(`[data-k="${CSS.escape(d.zone)}"]`);
    if (!el) return;
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - $('#bar').offsetHeight, behavior: calm.matches ? 'auto' : 'smooth' });
    play($('.tile', el), [{ transform: 'scale(1.35)' }, { transform: 'none' }], S.bouncy, { delay: 220 });
  },
  wake() { ui.wake = !ui.wake; saveUi(); keepAwake(true); render(); toast(ui.wake ? 'Screen stays on while you shop' : 'Screen can sleep again'); },
  fold() { ui.doneOpen = !ui.doneOpen; render(); },
  clear(d) {
    const { count, undo } = core.clearChecked(db, d.store || null);
    if (count) undoable(undo, `Cleared ${count} and saved the date`);
  },
  hit(d) {
    const e = core.parseEntry($('#q').value);
    const typedQty = e.qty;
    pushEntries([{ name: d.name, qty: typedQty, note: e.note }]);
  },
  pick(d) {
    if (page().args.slug === d.store) return;
    ui.target = d.store;
    saveUi();
    const { name } = page();
    if (name === 'add') { redraw({ slug: d.store, added: [] }); return; }
    page().args.slug = d.store;
    delete page().args.zone; // zones belong to one store
    refreshSheet(true);
    play(panel.firstChild, [{ opacity: 0.35 }, { opacity: 1 }], S.smooth);
  },
  edit: (d) => show('edit', { id: d.id }),
  zone: (d) => show('zone', { id: d.id }),
  fresh() {
    const { slug = target(), q = '' } = page().args;
    show('fresh', { slug, name: q.trim() && q.trim()[0].toUpperCase() + q.trim().slice(1) });
    if (!q.trim()) $('#fresh [name=name]').focus({ preventScroll: true }); // inside the tap, so the keyboard opens
  },
  savefresh() {
    const { slug, name = '', note, zone, usual, list } = page().args;
    const r = core.addToCatalog(db, slug, { name, note, zone, usual });
    if (!r) {
      const box = $('#fresh [name=name]');
      play(box, [{ transform: 'translateX(-8px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
      box.focus({ preventScroll: true });
      return;
    }
    const undo = list ? [...core.addItem(db, slug, { name: r.name }).undo, ...r.undo] : r.undo;
    const s = storeBy(slug).name;
    Object.assign(nav.at(-2).args, { slug, q: '' });
    back(false);
    sound.play('pop');
    undoable(undo, r.existed ? `${r.name} was already in your ${s} items${list ? ". It's on the list now" : ''}` : `Added ${r.name} to your ${s} items${list ? ' and the list' : ''}`);
    const row = panel.querySelector(`.cell[data-id="${CSS.escape(r.id)}"]`);
    row?.scrollIntoView({ block: 'center' });
    if (row) play($('.tile', row), [{ transform: 'scale(.3)' }, { transform: 'none' }], S.bouncy, { delay: 220, fill: 'backwards' });
  },
  back: () => back(),
  cancel: () => close(false),
  close: () => close(),
  step(d, el) {
    const o = $('output', el.parentElement);
    const n = Math.max(1, Math.min(99, +o.textContent + +d.by));
    if (n !== +o.textContent) roll(o, String(n)); else play(o, [{ transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 220, easing: 'ease-out' });
  },
  move(d) {
    const saved = SAVE.edit();
    const { name } = db.recs[saved.id].f;
    // From the list it's for this trip. From All items the item itself changes store.
    const m = inCatalog() || !db.recs[saved.id].f.on ? core.relocateItem(db, saved.id, d.store) : core.moveItem(db, saved.id, d.store);
    if (nav.length > 1) back(false); else close(false);
    undoable([...m.undo, ...saved.undo], `Moved ${name} to ${storeBy(d.store).name}`);
  },
  send(d) { const { name } = db.recs[d.id].f; undoable(core.moveItem(db, d.id, d.store).undo, `Moved ${name} to ${storeBy(d.store).name}`); },
  unlist(d) { const { name } = db.recs[d.id].f; if (nav.length) close(false); undoable(core.removeFromList(db, [d.id]), `Took ${name} off the list`); },
  relist(d) { const saved = SAVE.edit(); const id = saved?.id || d.id; const { name } = db.recs[id].f; if (nav.length > 1) back(false); else close(false); addEntries(core.storeOf(id), [{ name }]); },
  del(d) { const { name } = db.recs[d.id].f; const undo = core.deleteRecord(db, d.id); if (nav.length > 1) back(false); else close(false); undoable(undo, `Deleted ${name}`); },
  bump(d) {
    const slug = core.storeOf(d.id);
    const ids = core.zones(db, slug).map((z) => z.id);
    const i = ids.indexOf(d.id);
    ids.splice(i + +d.by, 0, ids.splice(i, 1)[0]);
    core.orderZones(db, slug, ids);
    flip($('.zones', panel), changed);
    $(`.mv[data-id="${CSS.escape(d.id)}"][data-by="${d.by}"]`, panel)?.focus({ preventScroll: true });
  },
  delzone(d) { const { name } = db.recs[d.id].f; const undo = core.deleteRecord(db, d.id); back(false); undoable(undo, `Deleted ${name}`); },
  color(d) { const slug = $('.zones').dataset.store; core.commit(db, [[`s:${slug}`, { color: d.color }]]); changed(); },
  delstore(d) { const { name } = storeBy(d.store); const undo = core.deleteRecord(db, `s:${d.store}`); page().args.slug = undefined; undoable(undo, `Deleted ${name} and its list`); panel.scrollTop = 0; },
  async share() {
    const url = `${location.origin}${location.pathname}#list=${await core.encodeShare(core.shareRecords(db))}`;
    send({ title: 'Grocery list', url }, 'List link copied');
  },
  invite: () => send({ title: 'Grocery list', text: `Join our grocery list. Household code: ${room.code}`, url: `${location.origin}${location.pathname}?room=${room.code}` }, 'Invite copied'),
  async copylink() { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copying is blocked. Copy the address from the address bar.'); } },
  domerge() { const ids = core.mergeInto(db, page().args.recs); close(false); changed(); toast(ids.length ? 'Merged' : 'Already up to date'); },
  restore() { const undo = core.restore(db, page().args.recs); close(false); undoable(undo, 'Backup restored'); },
  async export() {
    const file = new File([core.backupJson(db)], `groceries-${core.localDay(Date.now())}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('Backup saved');
  },
  leave() { room = null; store(KEY.room, null); ui.skipRoom = new URLSearchParams(location.search).get('room'); saveUi(); restartSync(); refreshSheet(true); toast('This phone keeps its copy but no longer syncs'); },
};
for (const name of ['menu', 'add', 'restock', 'catalog', 'stores', 'paste', 'sync', 'backup']) ACT[name] = () => show(name, {});

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  if (el.dataset.act !== 'add') tap();
  ACT[el.dataset.act]({ ...el.dataset }, el);
});
// iOS only shows :active styles on pages that listen for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

// Things that toggle. Each is a real switch, so the tap itself gives the haptic tick.
const ON = {
  tick({ id }, el) {
    const r = db.recs[id].f;
    const done = el.checked;
    if (!r.done === !done) return;
    const undo = core.setDone(db, id, done);
    const ring = el.nextElementSibling;
    if (done) { hold.add(id); burst(ring, getComputedStyle(ring).getPropertyValue('--z')); } else hold.delete(id);
    sound.play(done ? 'check' : 'uncheck');
    undoable(undo, `${r.name} ${done ? 'checked off' : 'is back on the list'}`);
    settle();
  },
  usual({ id, quiet }, el) {
    const r = db.recs[id].f;
    if (!el.checked) { sound.play('uncheck'); undoable(core.removeFromList(db, [id]), quiet || nav.length ? '' : `Took ${r.name} off the list`); } 
    else addEntries(core.storeOf(id), [{ name: r.name }], true);
  },
  sound(d, el) { ui.sound = el.checked; sound.on = ui.sound; saveUi(); sound.play('check'); },
  pasteall(d, el) { redraw({ all: el.checked }); },
};
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.on) { ON[el.dataset.on]({ ...el.dataset }, el); return; }
  if (el.form?.id === 'fresh' && el.type !== 'text') { redraw({ [el.name]: el.type === 'checkbox' ? el.checked : el.value }); return; }
  if (el.name === 'zone' && el.form?.id === 'edit') {
    const look = lookOf(db.recs[el.value]?.f.name);
    $('.val', el.parentElement).textContent = db.recs[el.value]?.f.name || 'Choose';
    for (const t of [$('.intro .tile', panel), $('.tile', el.parentElement)]) { t.style.setProperty('--z', look.color); $('use', t).setAttribute('href', `#i-${look.icon}`); play(t, [{ transform: 'scale(.7)' }, { transform: 'none' }], S.bouncy); }
    return;
  }
  if (el.id === 'file' && el.files[0]) {
    try { show('imported', { recs: core.parseBackup(await el.files[0].text()) }); } catch { toast("That file isn't a grocery backup"); el.value = ''; }
  }
});
// Checked rows wait a moment, then fold away together. Another tap restarts the wait.
function settle() {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => { hold.clear(); render(); }, 750);
}

async function send(data, copied) {
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText([data.text, data.url].filter(Boolean).join('\n')); toast(copied); } catch { toast('Could not share from this browser'); }
}

function pushEntries(entries) {
  const slug = page().args.slug || target();
  const results = addEntries(slug, entries, true);
  const names = results.map((r) => r.name);
  $('#q').value = '';
  redraw({ slug, q: '', added: [...new Set([...names.reverse(), ...(page().args.added || [])])].slice(0, 14) });
  const c = $('#added .chip', panel);
  if (c) play(c, [{ transform: 'translateY(-26px) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], S.bouncy);
  $('#q').focus({ preventScroll: true });
}

const SUBMIT = {
  entry() { const entries = core.parseQuick($('#q').value); if (entries.length) pushEntries(entries); },
  edit: () => document.activeElement.blur(),
  fresh: () => document.activeElement.blur(),
  zone: () => document.activeElement.blur(),
  addzone(form) { const slug = $('.zones').dataset.store; const undo = core.addZone(db, slug, form.elements.name.value); if (undo.length) { form.reset(); undoable(undo, 'Zone added at the end'); } },
  addstore(form) { const r = core.addStore(db, form.elements.name.value); if (r) { form.reset(); document.activeElement.blur(); page().args.slug = r.slug; undoable(r.undo, r.undo.length ? 'Store added. Now describe the walk' : 'You already have that store'); panel.scrollTo({ top: 0, behavior: 'smooth' }); } },
  renamestore(form) { const slug = $('.zones').dataset.store; const name = form.elements.name.value.trim(); if (name) { document.activeElement.blur(); undoable(core.commit(db, [[`s:${slug}`, { name }]]), 'Renamed'); } },
  describe(form) {
    const slug = $('.zones').dataset.store;
    const r = core.describeLayout(db, slug, form.elements.text.value);
    if (!r) return;
    form.reset();
    document.activeElement.blur();
    flip($('.zones', panel), () => undoable(r.undo, `Order updated${r.created ? `, ${plural(r.created, 'new zone')}` : ''}${r.leftover ? `, ${r.leftover} left at the end` : ''}`));
    panel.scrollTo({ top: 0, behavior: 'smooth' });
  },
  paste() {
    const { text = '', all } = page().args;
    const code = core.shareCodeIn(text);
    if (code) { openShared(code); return; }
    const list = core.parseList(text, allStores(), target()).filter((e) => all || !e.checked);
    const undo = [];
    for (const e of list) undo.unshift(...core.addItem(db, e.store, e).undo);
    close(false);
    sound.play('done');
    undoable(undo, `Added ${plural(list.length, 'item')}`);
  },
  create: (form) => joinRoom({ code: core.newCode(), pass: form.elements.pass.value.trim() }),
  async join(form) {
    const code = core.cleanCode(form.elements.code.value);
    const pass = form.elements.pass.value.trim();
    if (code.length < 6) { redraw({ err: 'Enter the 8-character code from the other phone.' }); return; }
    const nice = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
    const here = page();
    redraw({ err: '', busy: true });
    let err = '';
    try {
      const { roomExists } = await import('./sync.js');
      if (await roomExists(config, await core.roomId(code, pass))) { joinRoom({ code: nice, pass }); return; }
      err = 'No household found. Check the code and passcode, and that the first phone shows "On".';
    } catch { err = 'Could not reach the server. Check your signal and try again.'; }
    if (page() === here) { redraw({ err, busy: false }); play($('.err', panel), [{ transform: 'translateX(-8px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 260, easing: 'ease-out' }); }
  },
};
document.addEventListener('submit', (e) => { e.preventDefault(); SUBMIT[e.target.id]?.(e.target); });
panel.addEventListener('input', (e) => {
  if (e.target.id === 'q' || e.target.id === 'catq') redraw({ q: e.target.value });
  else if (e.target.form?.id === 'paste' && e.target.name === 'text') redraw({ text: e.target.value });
  else if (e.target.form?.id === 'fresh' && e.target.type === 'text') redraw({ [e.target.name]: e.target.value });
});

/* ---------- swipe a row for quick actions ---------- */

let swiped = null; // { row, w }
let drag = null;
let swallow = false;
function closeSwipe() {
  if (!swiped) return;
  const { row, w } = swiped;
  swiped = null;
  slide(row, -w, 0, S.smooth).finished.catch(() => {}).then(() => { if (swiped?.row !== row) $('.acts', row)?.remove(); });
}
// x runs from 0 (closed) to minus the width of the actions (open). The row leans a little; the actions travel.
function place(row, x) {
  const acts = $('.acts', row);
  const at = [`translateX(${x * 0.12}px)`, `translateX(${Math.max(0, acts.offsetWidth + x)}px)`];
  $('.face', row).style.transform = at[0];
  acts.style.transform = at[1];
  return at;
}
function slide(row, from, to, s) {
  const a = place(row, from);
  const b = place(row, to);
  play($('.face', row), [{ transform: a[0] }, { transform: b[0] }], s);
  return play($('.acts', row), [{ transform: a[1] }, { transform: b[1] }], s);
}
main.addEventListener('pointerdown', (e) => {
  swallow = false;
  if (ui.shop || e.button || e.target.closest('.acts')) return;
  const row = e.target.closest('.row:not(.off)');
  if (swiped && swiped.row !== row) { closeSwipe(); swallow = true; return; }
  if (row) drag = { row, x0: e.clientX, y0: e.clientY, base: swiped ? -swiped.w : 0, id: e.pointerId, on: false, x: 0, w: 0 };
});
main.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;
  if (!drag.on) {
    if (Math.abs(dy) > 9 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
    if (Math.abs(dx) < 9) return;
    if (dx > 0 && !drag.base) { drag = null; return; }
    drag.on = true;
    drag.row.setPointerCapture(e.pointerId);
    if (!$('.acts', drag.row)) {
      const id = esc(drag.row.dataset.id);
      const others = allStores().filter((s) => s.slug !== core.storeOf(drag.row.dataset.id)).slice(0, 2);
      drag.row.insertAdjacentHTML('beforeend', `<div class="acts">${others.map((s) => `<button class="push" data-c="${esc(s.color)}" data-act="send" data-store="${s.slug}" data-id="${id}">${icon('arrow-right-b')}${esc(s.name)}</button>`).join('')}<button class="push" style="--b:#d9363e" data-act="unlist" data-id="${id}" aria-label="Take off the list">${icon('x-b')}</button></div>`);
    }
    drag.w = $('.acts', drag.row).offsetWidth;
  }
  const raw = drag.base + dx;
  drag.x = raw > 0 ? Math.sqrt(raw) : raw < -drag.w ? -drag.w - Math.sqrt(-drag.w - raw) * 2 : raw;
  place(drag.row, drag.x);
});
function endSwipe(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (!d.on) { if (d.base) { closeSwipe(); swallow = true; } return; }
  swallow = true;
  if (d.x < (d.base ? -d.w * 0.75 : -44)) {
    slide(d.row, d.x, -d.w, S.snappy);
    if (!d.base) tap();
    swiped = { row: d.row, w: d.w };
  } else { swiped = { row: d.row, w: -d.x }; closeSwipe(); }
}
main.addEventListener('pointerup', endSwipe);
main.addEventListener('pointercancel', endSwipe);
main.addEventListener('click', (e) => { if (swallow && e.isTrusted) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);

/* ---------- drag zones ---------- */

panel.addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.grip');
  if (!grip || e.button) return;
  e.preventDefault();
  const li = grip.closest('li');
  const list = li.parentElement;
  const all = [...list.children];
  const from = all.indexOf(li);
  const box = all.map((x) => ({ top: x.offsetTop, h: x.offsetHeight }));
  const y0 = e.clientY + panel.scrollTop;
  let y = e.clientY;
  let to = from;
  dragging = true;
  document.activeElement?.blur?.();
  li.classList.add('drag');
  list.style.overflow = 'visible';
  tap();
  grip.setPointerCapture(e.pointerId);
  const shift = () => Math.max(-box[from].top, Math.min(list.offsetHeight - box[from].h - box[from].top, y + panel.scrollTop - y0));
  const loop = () => {
    if (!dragging) return;
    const r = panel.getBoundingClientRect();
    if (y < r.top + 120) panel.scrollTop -= 7; else if (y > r.bottom - 80) panel.scrollTop += 7;
    const d = shift();
    li.style.transform = `translateY(${d}px) scale(1.025)`;
    // Neighbours make way as soon as the leading edge crosses their middle.
    const top = box[from].top + d;
    let n = from;
    all.forEach((x, i) => { const mid = box[i].top + box[i].h / 2; if (i > from && top + box[from].h > mid) n = i; else if (i < from && top < mid && i < n) n = i; });
    if (n !== to) {
      to = n;
      tap();
      all.forEach((x, i) => {
        if (x === li) return;
        const by = i > from && i <= to ? -box[from].h : i < from && i >= to ? box[from].h : 0;
        x.style.transition = 'transform var(--smooth-t) var(--smooth)';
        x.style.transform = by ? `translateY(${by}px)` : '';
      });
    }
    requestAnimationFrame(loop);
  };
  const move = (ev) => { if (ev.pointerId === e.pointerId) y = ev.clientY; };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    if (ev.type === 'pointerup') y = ev.clientY;
    dragging = false;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    const drop = li.getBoundingClientRect().top;
    for (const x of all) { x.style.transition = 'none'; x.style.transform = ''; }
    li.classList.remove('drag');
    list.style.overflow = '';
    const ids = all.map((x) => x.dataset.id);
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    if (to !== from && ev.type === 'pointerup') undoable(core.orderZones(db, list.dataset.store, ids), 'Order updated'); else refreshSheet();
    for (const x of all) x.style.transition = '';
    play(li, [{ transform: `translateY(${drop - li.getBoundingClientRect().top}px) scale(1.025)`, zIndex: 2 }, { transform: 'none', zIndex: 2 }], S.snappy);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  requestAnimationFrame(loop);
});

/* ---------- scrolling, keyboard ---------- */

const onScroll = () => {
  document.body.classList.toggle('scrolled', scrollY > 40);
  // Colour behind the bounce at the top, but not behind the one at the bottom of a short list.
  document.documentElement.classList.toggle('top', scrollY < 160 && scrollY <= document.documentElement.scrollHeight - innerHeight);
};
addEventListener('scroll', onScroll, { passive: true });
visualViewport?.addEventListener('resize', () => document.documentElement.style.setProperty('--kb', `${Math.max(0, innerHeight - visualViewport.height)}px`));
addEventListener('resize', () => { placeThumbs(document); });

/* ---------- keep the screen on while shopping ---------- */

let lock = null;
async function keepAwake(tell) {
  const want = ui.shop && ui.wake && 'wakeLock' in navigator && document.visibilityState === 'visible';
  if (!want) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock && !lock.released) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch { if (tell) toast("This phone won't let the app keep the screen on right now"); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

/* ---------- live sync ---------- */

let sync = null;
let config = fixedConfig || load(KEY.fb);
let status = { state: 'off', detail: '' };
let noteTimer;
let noteText = '';
function setStatus(state, detail = '') {
  if (status.state === state && status.detail === detail) return;
  status = { state, detail };
  $('#dot').className = { live: 'live', sending: 'live', connecting: 'wait', offline: 'wait', error: 'error' }[state] || '';
  clearTimeout(noteTimer);
  const text = state === 'offline' ? 'Offline. Changes will sync later' : state === 'error' ? `Not syncing. ${detail}` : '';
  const put = () => { if (noteText !== text) { noteText = text; render(); } };
  if (text) noteTimer = setTimeout(put, 1500); else put();
  refreshSheet();
}
let syncRun = 0;
async function restartSync() {
  const run = ++syncRun;
  sync?.stop();
  sync = null;
  if (!room || !config) { setStatus('off'); return; }
  setStatus(navigator.onLine ? 'connecting' : 'offline');
  const [{ startSync }, id] = await Promise.all([import('./sync.js'), core.roomId(room.code, room.pass)]);
  if (run !== syncRun) return;
  sync = startSync({
    config, room: id, onStatus: (s, d) => { if (run === syncRun) setStatus(s, d); }, getRecs: () => db.recs,
    apply: (recs) => { if (run === syncRun && core.mergeInto(db, recs).length) { persist(); render(); refreshSheet(); } },
  });
}
function joinRoom(r) {
  room = r;
  store(KEY.room, room);
  restartSync();
  page().args = {};
  show('sync', {}, 0);
}
async function findConfig() {
  if (config) return;
  try {
    const res = await fetch('/__/firebase/init.json');
    const found = res.ok && await res.json();
    if (found?.projectId) { config = found; store(KEY.fb, found); }
  } catch { /* not on Firebase Hosting, or offline on first run */ }
}

/* ---------- new versions ---------- */

// Looks for a new version at every launch and every return to the app, then switches to it as soon as
// that can't interrupt anything: with no menu open and nothing touched for a moment, or once you look away.
function keepCurrent() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const updating = !!sw.controller; // the very first visit has nothing to update from
  let ready = false;
  let touched = 0;
  const swap = () => { if (ready && !nav.length && !dragging && !drag) { ready = false; location.reload(); } };
  const whenIdle = () => { if (Date.now() - touched > 2500) swap(); if (ready) setTimeout(whenIdle, 1000); };
  for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, () => { touched = Date.now(); }, { passive: true, capture: true });
  const found = () => { if (!ready) { ready = true; whenIdle(); } };
  sw.addEventListener('controllerchange', () => { if (updating) found(); });
  // It may have arrived while this page was still loading. Once per version, so this can't go round in circles.
  if (updating) caches.keys().then((keys) => {
    const now = keys.find((k) => k.startsWith('grocery-'))?.slice(8);
    if (!now || now === version.id || sessionStorage.getItem('tried') === now) return;
    sessionStorage.setItem('tried', now);
    found();
  }).catch(() => {});
  sw.register('sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); else swap(); });
  }, () => {});
}

/* ---------- start ---------- */

async function openShared(code) {
  try { show('merge', { recs: await core.decodeShare(code) }); } catch { toast('That list link is damaged or incomplete. Ask for it again.'); }
}
async function openLink() {
  const code = core.shareCodeIn(location.hash);
  if (code) await openShared(code);
}
addEventListener('hashchange', openLink);
addEventListener('storage', (e) => {
  if (e.key === KEY.db && e.newValue && core.mergeInto(db, core.cleanRecs(load(KEY.db)?.recs)).length) { render(); refreshSheet(); }
});

render();
onScroll();
persist();
keepAwake();
keepCurrent();
if (lastVersion && lastVersion !== version.id) toast('Updated to the newest version');
store(KEY.seen, version.id);
navigator.storage?.persist?.().catch(() => {});
openLink();
await findConfig();
restartSync();
const invited = new URLSearchParams(location.search).get('room');
if (config && invited && !room && !nav.length && ui.skipRoom !== invited) { show('sync', {}); $('#join [name=code]').value = invited; }
