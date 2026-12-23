import * as core from './core.js';
import { firebase as fixedConfig } from './config.js';
import sprite from './icons.js';
import version from './version.js';
import { lookOf, short } from './look.js';
import { S, STRIPES, play, morph, glide, flip, roll, placeThumbs, sparks, sound, calm } from './motion.js';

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
const ui = { tab: 'home', target: null, shop: false, wake: true, sound: false, tripAt: 0, theme: null, ...load(KEY.ui) };
sound.on = ui.sound;
let room = load(KEY.room);

let warned = false;
function persist() {
  if (!store(KEY.db, { recs: db.recs }) && !warned) { warned = true; toast('This phone is out of storage, so changes may not be kept.'); }
}
const saveUi = () => store(KEY.ui, ui);

// Every change goes through here: save, redraw, send. `fx` says how the redraw should move.
function changed(fx) { persist(); render(fx); refreshSheet(); sync?.push(); }
function undoable(undo, text, fx) {
  changed(fx);
  if (text) toast(text, undo.length ? 'Undo' : null, () => { core.commit(db, undo); changed(); sound.play('uncheck'); });
}

/* ---------- small pieces ---------- */

const icon = (n) => `<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;
const tile = (name, cls = '') => `<i class="tile ${cls}">${icon(name)}</i>`;
const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9.5h14M5 14.5h14"/></svg>';
const RING = '<svg class="ring" viewBox="0 0 28 28" aria-hidden="true"><circle class="o" cx="14" cy="14" r="12.8"/><circle class="f" cx="14" cy="14" r="13.8"/><path class="c" d="M9.2 14.4l3.3 3.2 6.4-6.8"/></svg>';
const BARS = (cls, w = 27) => `<svg class="${cls}" viewBox="0 0 ${w} 22" aria-hidden="true">${STRIPES.map((c, i) => `<path d="M${3 + i * 7.4} 19 L${9.2 + i * 7.4} 3" stroke="${['var(--blue)', 'var(--orange)', 'var(--green)'][i]}"/>`).join('')}</svg>`;
const allStores = () => core.stores(db);
const allLists = () => core.lists(db); // quick lists too
const storeBy = (slug) => allStores().find((s) => s.slug === slug);
const listBy = (slug) => allLists().find((s) => s.slug === slug);
const target = () => listBy(ui.tab)?.slug || storeBy(ui.target)?.slug || allStores()[0]?.slug;
const zoneFor = (zs, it) => zs.find((z) => z.id === core.zoneOf(zs, it));
const listIcon = (s) => (s.tmp ? 'zap' : { wegmans: 'shopping-basket', costco: 'package' }[s.slug] || 'store');
const isDark = () => (ui.theme ? ui.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
const seg = (slug, act, label = 'Store', of = allStores()) => `<div class="seg" role="group" aria-label="${label}"><i class="thumb" data-keep></i>${of.map((s) => `<button type="button" data-act="${act}" data-store="${s.slug}" aria-pressed="${s.slug === slug}">${esc(s.name)}</button>`).join('')}</div>`;

/* ---------- main screen ---------- */

const main = $('#main');
let wasDone = false;

// `flat` = no zone headings, so each row carries a small label instead.
function rowHtml(it, zone, flat) {
  const note = [it.note, it.trip].filter(Boolean).map(esc).join(' · ');
  const id = esc(it.id);
  const sw = `<input class="sw0" type="checkbox" data-on="tick" data-id="${id}" aria-label="Check off ${esc(it.name)}" ${it.done ? 'checked' : ''}>${RING}`;
  const body = `<span class="txt"><span class="nm">${esc(it.name)}</span>${note ? `<small>${note}</small>` : ''}</span>${it.qty > 1 ? `<b class="qty" aria-label="Quantity ${it.qty}">×${it.qty}</b>` : ''}${flat && !it.done ? (zone ? `<span class="tag">${esc(short(zone.name))}</span>` : '<span class="tag ask">Pick a zone</span>') : ''}`;
  return `<li class="row${it.done ? ' off' : ''}" data-k="${id}" data-id="${id}" data-z="${esc(zone?.id || 'lost')}" style="--z:${lookOf(zone?.name).color}"><div class="face"><i class="wash"></i>${ui.shop
    ? `<label class="tick">${sw}<span class="body">${body}</span></label>`
    : `<label class="tick">${sw}</label><button class="body" data-act="edit" data-id="${id}">${body}</button>`}${it.done ? `<button class="gone" data-act="drop" data-id="${id}" aria-label="Clear ${esc(it.name)}">${icon('x')}</button>` : ''}</div></li>`;
}
// One card per list: what's left in walking order, the empty line, then what's been checked off.
function cardHtml(s, g, home) {
  const zs = core.zones(db, s.slug);
  const flat = home || !!s.tmp;
  const n = g.left + g.checked;
  return `<section class="card" data-k="card-${s.slug}" data-c="${esc(s.color)}"><i class="plate"></i>
    ${home ? `<h2><button class="title" data-act="tab" data-tab="${s.slug}"><span>${esc(s.name)}</span><span class="meta">${g.left ? `${g.left} left` : n ? 'All done' : 'Nothing yet'}</span>${icon('chevron-right')}</button></h2>` : ''}
    <ul class="rows">${g.groups.map((z) => `${flat ? '' : `<li class="zone" data-k="${esc(`${s.slug}/${z.zone?.id || 'lost'}`)}" data-z="${esc(z.zone?.id || 'lost')}" style="--z:${lookOf(z.zone?.name).color}">${z.zone ? esc(z.zone.name) : 'Where do these go?'}</li>`}${z.items.map((it) => rowHtml(it, z.zone, flat)).join('')}`).join('')}
    ${slotHtml(s.slug)}
    ${g.done.length ? `<li class="cap" data-k="cap-${s.slug}"><span><span data-roll>${g.done.length}</span> checked off</span><button class="pill push" data-act="clear" data-store="${s.slug}">Clear</button></li>${g.done.map((it) => rowHtml(it, zoneFor(zs, it), flat)).join('')}` : ''}</ul></section>`;
}
// The quiet half of the headline. It only breaks between sentences.
const then = (text, attrs) => {
  const parts = text.split(/(?<=\.) /).map(esc);
  if (attrs) parts.push(`${parts.pop()}${icon('chevron-right')}`);
  const inner = parts.map((t) => `<span>${t}</span>`).join(' ');
  return attrs ? `<button class="then" ${attrs}>${inner}</button>` : `<span class="then">${inner}</span>`;
};
// The middle tile: how far along, with a shortcut to the empty line.
const meter = (done, n, attrs, plus) => `<div data-c="blue"><span class="two">${tile('list-checks')}<button class="plus push" ${attrs} aria-label="${plus}">${icon('plus')}</button></span><span class="what">${n ? `<span data-roll>${done}</span> / ${n} done` : 'No items'}</span><i class="meter" style="transform:scaleX(${n ? done / n : 0})"></i></div>`;

function storeHtml(s, g) {
  const n = g.left + g.checked;
  const next = g.route.find((r) => r.left)?.zone;
  let h = `<header class="hero" data-k="hero"><h1>${esc(s.name)}</h1>${ui.shop ? then(g.left ? `${g.checked} of ${n} in the cart` : 'Everything is in the cart')
    : g.left ? then(`${g.left} to get.${next ? ` ${short(next.name)} first` : ''}`, 'data-act="shop"') : then(n ? 'Everything is checked off.' : 'Nothing to get yet.')}</header>`;
  if (!ui.shop) {
    h += `<div class="tiles" data-k="tiles">${n ? `<button class="dark push" data-act="shop">${tile('shopping-cart')}<span class="what">Shop</span></button>` : `<button class="dark push" data-act="slot" data-store="${s.slug}">${tile('plus')}<span class="what">Add item</span></button>`}
      ${meter(g.checked, n, `data-act="slot" data-store="${s.slug}"`, 'Add an item')}
      ${s.tmp ? `<button class="push" data-act="endquick" data-store="${s.slug}">${tile('flag')}<span class="what">Finish list</span></button>` : `<button class="push" data-act="restock">${tile('star')}<span class="what">Usuals</span></button>`}</div>`;
  }
  if (ui.shop && !g.left && n) {
    const min = Math.round((Date.now() - ui.tripAt) / 60000);
    h += `<section class="card blank" data-k="fin"><i class="plate"></i>${BARS('bars')}<h3>That's everything</h3><p>${plural(n, 'item')}${min > 0 && min < 300 ? ` in ${plural(min, 'minute')}` : ''}. ${s.tmp ? 'Finishing puts this list away.' : 'Finishing saves today as the day you bought them.'}</p><button class="btn main push" data-act="finish">Finish trip</button></section>`;
  }
  return h + cardHtml(s, g);
}

function homeHtml(lists) {
  const all = [...lists.values()];
  const left = all.reduce((n, l) => n + l.g.left, 0);
  const done = all.reduce((n, l) => n + l.g.checked, 0);
  const busy = busiest(lists);
  const hour = new Date().getHours();
  return `<header class="hero" data-k="hero"><h1>Good ${hour < 4 || hour >= 17 ? 'evening' : hour < 12 ? 'morning' : 'afternoon'}</h1>${left ? then(`${plural(left, 'thing')} to get. ${busy.s.name} first`, `data-act="tab" data-tab="${busy.s.slug}"`) : then(done ? 'Everything is checked off.' : 'You’re all stocked up.')}</header>
    <div class="tiles" data-k="tiles"><button class="dark push" id="plus" data-act="add">${tile('plus')}<span class="what">Add item</span></button>
      ${meter(done, left + done, `data-act="slot" data-store="${busy.s.slug}"`, `Add to ${esc(busy.s.name)}`)}
      <button class="push" data-act="restock">${tile('star')}<span class="what">Usuals</span></button></div>
    ${all.map((l) => cardHtml(l.s, l.g, true)).join('')}
    <button class="make push" data-k="make" data-act="newlist">${tile('zap')}<span>New quick list<small>For one stop. It goes away when you finish.</small></span>${icon('plus')}</button>`;
}
const busiest = (lists) => [...lists.values()].reduce((a, b) => (b.g.left > a.g.left ? b : a));

// Everything the app knows, on the list or not.
const find = { slug: null, q: '' };
const findStore = () => storeBy(find.slug) || storeBy(ui.target) || allStores()[0];
function itemsHtml() {
  const s = findStore();
  const zs = core.zones(db, s.slug);
  const typed = find.q.trim();
  const mine = core.items(db, s.slug);
  const exact = typed && mine.some((it) => it.id === core.itemId(s.slug, typed));
  const list = typed ? core.search(db, s.slug, typed, 200) : mine.sort((a, b) => a.name.localeCompare(b.name));
  return `<header class="hero"><h1>All items</h1>${then(`${mine.length} saved for ${s.name}.`)}</header><div class="items">${allStores().length > 1 ? seg(s.slug, 'look') : ''}
    <div class="field search">${icon('search')}<input type="search" id="catq" value="${esc(find.q)}" placeholder="Search" aria-label="Search items"></div>
    ${exact ? '' : `<div class="group search"><button class="cell act" data-act="fresh">${tile('plus')}<span class="grow">${typed ? `Add “${esc(typed)}”` : 'New item'}</span>${icon('chevron-right')}</button></div>`}
    <div class="group">${list.map((it) => { const z = zoneFor(zs, it); return `<button class="cell" data-act="edit" data-id="${esc(it.id)}">${tile(lookOf(z?.name).icon)}<span class="grow">${esc(it.name)}<small>${esc([z ? short(z.name) : 'No zone yet', core.isUsual(it) && 'usual', it.note].filter(Boolean).join(' · '))}</small></span>${icon('chevron-right')}</button>`; }).join('') || '<p class="cell plain" style="color:var(--soft)">Nothing matches.</p>'}</div></div>`;
}

let first = true;
function render({ swap = 0, ...fx } = {}) {
  const all = allLists();
  if (ui.tab !== 'items' && !listBy(ui.tab)) ui.tab = 'home';
  const cur = listBy(ui.tab);
  if (!cur) ui.shop = false;
  if (quick && !listBy(quick.slug)) quick = null;
  const lists = new Map(all.map((s) => [s.slug, { s, g: core.grouped(db, s.slug) }]));
  const g = cur && lists.get(cur.slug).g;
  for (const s of [swiped, drag]) if (s) $('.acts', s.row)?.remove();
  swiped = null;
  drag = null;

  document.body.classList.toggle('shop', ui.shop);
  morph($('#top'), ui.shop ? routeHtml(g) : `<div class="bar">${BARS('logo')}<span class="date">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span><i class="dot ${DOT[status.state] || ''}" id="dot" role="img" aria-label="${esc(STATUS[status.state])}"></i><button class="round" data-act="theme" aria-label="${isDark() ? 'Light' : 'Dark'} mode">${icon(isDark() ? 'sun' : 'moon')}</button><button class="round" id="more" data-act="menu" aria-label="Menu">${icon('ellipsis')}</button></div>`, !first);

  const tab = (id, name, ic, n) => `<button data-act="tab" data-tab="${esc(id)}" data-k="t-${esc(id)}" ${ui.tab === id ? 'aria-current="page"' : ''}><i class="ic">${icon(ic)}</i><b data-roll>${n || ''}</b><span>${esc(name)}</span></button>`;
  morph($('#tabs'), `<i class="thumb" data-keep></i>${tab('home', 'Home', 'house')}${all.map((s) => tab(s.slug, s.name, listIcon(s), lists.get(s.slug).g.left)).join('')}${tab('items', 'Items', 'layers')}`, !first);

  const html = (noteText ? `<p class="note" id="note" data-k="note" role="status">${icon('cloud')}${esc(noteText)}</p>` : '') + (cur ? storeHtml(cur, g) : ui.tab === 'items' ? itemsHtml() : homeHtml(lists));
  const put = () => { morph(main, html, !first); if (quick) keepSlotInView(); };
  if (first || swap || ui.tab === 'items') put(); else glide(main, put, { enter: (e) => { if (e.matches('.row')) wash(e, 90); }, ...fx });
  if (swap && !calm.matches) play(main, [{ transform: `translateX(${swap * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], S.smooth);
  if (ui.shop) tripHtml(g, cur);
  placeThumbs(document);
  const at = ui.shop && $('.route [aria-current]');
  if (at) $('.route').scrollTo({ left: at.offsetLeft - 16, behavior: calm.matches ? 'auto' : 'smooth' });

  const done = ui.shop && !g.left && g.checked > 0;
  if (done && !wasDone && !first) celebrate();
  wasDone = done;
  first = false;
}

function routeHtml(g) {
  const now = g.route.find((r) => r.left);
  return `<div class="route" role="group" aria-label="Zones on this trip">${g.route.map((r) => `<button class="stopbtn push${r.left ? '' : ' fin'}" data-act="goto" data-zone="${esc(r.zone?.id || 'lost')}" ${r === now ? 'aria-current="step"' : ''} aria-label="${esc(r.zone?.name || 'No zone')}, ${r.left ? `${r.left} left` : 'done'}">${icon(r.left ? lookOf(r.zone?.name).icon : 'check')}${r === now ? `<span>${esc(r.zone ? short(r.zone.name) : 'No zone')}</span>` : ''}${r.left ? `<b data-roll>${r.left}</b>` : ''}</button>`).join('')}</div>`;
}
function tripHtml(g, s) {
  const n = g.left + g.checked;
  const now = g.route.find((r) => r.left);
  const p = n ? (100 * g.checked) / n : 0;
  morph($('#trip'), `<div class="dial" aria-hidden="true"><svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="22"/><circle cx="25" cy="25" r="22" pathLength="100" stroke-dasharray="${p} 100" style="opacity:${p ? 1 : 0}"/></svg><b data-roll>${g.left}</b></div>
    <div class="now" role="status" aria-label="${now ? `Next: ${esc(now.zone?.name || 'no zone yet')}. ${g.left} left in all` : 'All done'}"><small>${now ? 'Next' : esc(s.name)}</small><span>${now ? esc(now.zone ? short(now.zone.name) : 'No zone yet') : 'All done'}</span></div>
    ${'wakeLock' in navigator ? `<button class="round" data-act="wake" aria-pressed="${ui.wake}" aria-label="Keep screen on">${icon('sun')}</button>` : ''}<button class="btn main push" data-act="finish">Done</button>`);
}

/* ---------- effects: how a change looks. None of them hold anything up ---------- */

// A band of the zone's colour sweeps across the row.
function wash(row, delay = 0) {
  $('.wash', row)?.animate([{ opacity: 0, backgroundPosition: '-150% 0' }, { opacity: 0.26, offset: 0.35 }, { opacity: 0, backgroundPosition: '250% 0' }], { duration: 680, delay, easing: 'ease-out' });
}
const out = 'cubic-bezier(.3,.7,.2,1)';
// The ring fills, the tick draws itself and the name is crossed out, or all of that in reverse.
function mark(row, done) {
  const [o, f, c, nm] = ['.ring .o', '.ring .f', '.ring .c', '.nm'].map((s) => $(s, row));
  if (done) {
    f.animate([{ transform: 'scale(0)' }, { transform: 'scale(1)' }], S.bouncy);
    c.animate([{ strokeDashoffset: 15 }, { strokeDashoffset: 0 }], { duration: 240, delay: 80, easing: out, fill: 'backwards' });
    nm.animate([{ backgroundSize: '0% 1.3px', color: 'var(--ink)' }, { backgroundSize: '100% 1.3px', color: 'var(--soft)' }], { duration: 340, easing: out });
    wash(row);
    sparks($('.ring', row), [getComputedStyle(row).getPropertyValue('--z'), ...STRIPES]);
  } else {
    o.animate([{ opacity: 0 }, { opacity: 1 }], 160);
    f.animate([{ transform: 'scale(1)' }, { transform: 'scale(0)' }], { duration: 180, easing: 'ease-in' });
    nm.animate([{ backgroundSize: '100% 1.3px', backgroundPosition: '100% 58%' }, { backgroundSize: '0% 1.3px', backgroundPosition: '100% 58%' }], { duration: 240, easing: out });
  }
}
// ...while the row lifts off and glides to its new place, over the others as they close up.
const travel = (done) => (row, d) => {
  if (Math.abs(d) < 1) { mark(row, done); return; }
  row.classList.add('fly');
  const wait = done ? 160 : 60;
  const shadow = '0 16px 34px rgb(0 0 0 / .16)';
  const flat = { transform: 'none', boxShadow: '0 0 0 rgb(0 0 0 / 0)' };
  $('.face', row).animate([flat, { transform: 'scale(1.025)', boxShadow: shadow, offset: 0.3 }, { transform: 'scale(1.025)', boxShadow: shadow, offset: 0.55 }, flat], { duration: S.travel.duration + wait, easing: 'ease-in-out' });
  row.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { ...S.travel, delay: wait, fill: 'backwards', id: 'glide' })
    .finished.then(() => row.classList.remove('fly'), () => {});
  mark(row, done); // last, so the sparks start where the row still appears to be
};
// What was typed flies from the field to its place; its ring draws itself on arrival.
const arrive = (from) => (row) => {
  const txt = $('.txt', row);
  const t = txt.getBoundingClientRect();
  row.classList.add('lift');
  txt.animate([{ transform: `translate(${from.left + 16 - t.left}px, ${from.top + (from.height - t.height) / 2 - t.top}px)` }, { transform: 'none' }], S.smooth)
    .finished.then(() => row.classList.remove('lift'), () => {});
  $('.ring .o', row).animate([{ strokeDasharray: '0 82' }, { strokeDasharray: '82 82' }], { duration: 460, delay: 130, easing: out, fill: 'backwards' });
  for (const e of row.querySelectorAll('.qty, .tag')) e.animate([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { ...S.snappy, delay: 260, fill: 'backwards' });
  wash(row, 220);
  setTimeout(() => { if (row.isConnected) sparks($('.ring', row), [getComputedStyle(row).getPropertyValue('--z'), ...STRIPES], 5, 11, 7); }, 380);
};
// "It's right here": for something that was on the list already.
const nudge = (row, d) => {
  if (Math.abs(d) > 1) row.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { ...S.smooth, id: 'glide' });
  $('.face', row).animate([{ transform: 'none' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-5px)' }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
  wash(row);
};
function celebrate() {
  const card = $('[data-k=fin]');
  if (!card) return;
  sound.play('done');
  scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
  if (calm.matches) return;
  card.querySelectorAll('.bars path').forEach((p, i) => p.animate([{ strokeDasharray: '0 24', opacity: 0 }, { strokeDasharray: '24 24', opacity: 1 }], { duration: 420, delay: 260 + i * 110, easing: out, fill: 'backwards' }));
  setTimeout(() => { if (card.isConnected) sparks($('.bars', card), STRIPES, 24, 78, 13); }, 620);
}

/* ---------- the empty line: tap it and type ---------- */

let quick = null; // the open line: { slug, text, said }

function slotHtml(slug) {
  if (quick?.slug !== slug) return `<li class="slot" data-k="slot-${slug}"><button type="button" class="new" data-act="slot" data-store="${slug}"><i>${icon('plus')}</i>Add an item</button></li>`;
  return `<li class="slot open" data-k="slot-${slug}">${slotInner()}</li>`;
}
function slotInner() {
  const { slug, text, said } = quick;
  const last = core.parseQuick(text).at(-1);
  const u = last && core.understand(db, slug, last);
  const chip = (it, act, small = '') => `<button type="button" class="chip push" data-act="${act}" data-id="${esc(it.id)}" data-name="${esc(it.name)}">${icon('plus')}<span>${esc(it.name)}${small ? ` <small>${esc(small)}</small>` : ''}</span></button>`;
  let chips;
  if (u) chips = core.suggest(db, slug, last.name).filter((it) => core.norm(it.name) !== core.norm(u.name)).map((it) => chip(it, 'take'));
  else if (core.isQuick(db, slug)) chips = allStores().flatMap((s) => core.items(db, s.slug).filter((it) => it.on && !it.done).map((it) => chip(it, 'bring', s.name)));
  else chips = core.usuals(db, slug).filter((it) => !it.on).slice(0, 10).map((it) => chip(it, 'take'));
  return `<form id="quick" autocomplete="off"><span class="in"><input id="qq" type="text" enterkeyhint="done" autocapitalize="sentences" autocorrect="on" maxlength="300" placeholder="Add an item" aria-label="Add an item to ${esc(listBy(slug).name)}"></span><button class="btn main push" ${last ? '' : 'disabled'}>Add</button></form>
    <p class="say" aria-live="polite" style="--z:${u?.zone ? lookOf(u.zone.name).color : said ? 'var(--green)' : 'var(--soft)'}">${u ? readBack(u, chips.length) : said || 'Add several at once with commas'}</p>
    <div class="chips">${chips.join('')}</div>`;
}
// What will happen if you press Add, in a few words.
function readBack(u, more) {
  const where = u.zone ? esc(short(u.zone.name)) : '';
  const ic = icon(u.zone ? lookOf(u.zone.name).icon : 'circle-help');
  const name = `<b>${esc(u.name)}</b>`;
  if (u.on) return `${ic}<span>${name} is on the list already</span>`;
  if (u.kind === 'known') return `${ic}<span>${name}${where ? `, ${where}` : ''}</span>`;
  if (u.kind !== 'new') return `${ic}<span>Looks like ${name}${where ? `, ${where}` : ''}</span>`;
  return where ? `${ic}<span>New. Belongs in <b>${where}</b></span>` : more ? 'Tap one below, or keep typing' : `${ic}<span>New. You can pick its zone after</span>`;
}
const drawSlot = () => { const li = $('.slot.open'); if (li) morph(li, slotInner()); };
function openSlot(slug) {
  quick = { slug, text: '', said: '' };
  render();
  $('#qq').focus({ preventScroll: true }); // inside the tap, so the keyboard opens
  const li = $('.slot.open');
  const r = li.getBoundingClientRect();
  if (r.top < 80 || r.bottom > innerHeight - 110) li.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' });
}
function closeSlot() { if (quick) { quick = null; render(); } }
// The line moves down as the list grows. Keep it above the keyboard (or the tab bar).
function keepSlotInView() {
  const li = $('.slot.open');
  if (!li) return;
  const v = visualViewport;
  const typing = v && innerHeight - v.height > 120;
  const over = li.getBoundingClientRect().bottom - (typing ? v.offsetTop + v.height - 8 : innerHeight - 104);
  if (over > 0) scrollBy(0, over);
}
function quickAdd(entries) {
  const { slug } = quick;
  const from = $('#qq').getBoundingClientRect();
  $('#qq').value = '';
  quick.text = '';
  const done = addEntries(slug, entries, { quiet: true, from });
  const r = done.at(-1);
  const z = zoneFor(core.zones(db, slug), { id: r.id, ...db.recs[r.id].f });
  quick.said = `${icon('check')}<span>${r.status === 'bumped' ? `<b>${esc(r.name)}</b> is now ×${r.qty}` : `Added <b>${esc(r.name)}</b>${done.length > 1 ? ` and ${done.length - 1} more` : z ? ` to ${esc(short(z.name))}` : '. Tap it to pick a zone'}`}</span>`;
  drawSlot();
  $('#qq').focus({ preventScroll: true });
}
// Tapping a suggestion mustn't close the keyboard.
main.addEventListener('pointerdown', (e) => { if (e.target.closest('.slot.open button')) e.preventDefault(); });
main.addEventListener('focusout', (e) => {
  if (e.target.id !== 'qq') return;
  setTimeout(() => { if (quick && !quick.text.trim() && document.activeElement?.id !== 'qq' && document.hasFocus()) closeSlot(); }, 150);
});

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
  if (action) $('button', toastEl).onclick = (e) => { e.stopPropagation(); hideToast(); fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6000 : 3200);
}
function hideToast() {
  clearTimeout(toastTimer);
  if (toastEl.hidden) return;
  const a = play(toastEl, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px) scale(.94)', opacity: 0 }], { duration: 170, easing: 'ease-in' });
  a.finished.then(() => { toastEl.hidden = true; }, () => {});
}

// A small menu that grows out of the button you pressed.
function popover(anchor, options) {
  const r = anchor.getBoundingClientRect();
  const el = document.createElement('div');
  el.id = 'pop';
  el.innerHTML = `<div role="menu">${options.map((o, i) => `<button role="menuitem" data-i="${i}">${tile(o.icon)}<span>${esc(o.text)}</span></button>`).join('')}</div>`;
  document.body.append(el);
  const box = el.firstChild;
  const low = r.top > innerHeight / 2;
  box.style.right = `${Math.max(16, innerWidth - r.right)}px`;
  if (low) box.style.bottom = `${innerHeight - r.top + 12}px`; else box.style.top = `${r.bottom + 10}px`;
  box.style.transformOrigin = low ? 'calc(100% - 44px) calc(100% + 36px)' : 'calc(100% - 44px) -36px';
  play(box, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], S.snappy);
  const shut = () => { document.removeEventListener('keydown', key); play(box, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.6)' }], { duration: 150, easing: 'ease-in' }).finished.finally(() => el.remove()); el.inert = true; };
  const key = (e) => { if (e.key === 'Escape') shut(); };
  document.addEventListener('keydown', key);
  el.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('button'); shut(); if (b) options[b.dataset.i].do(); });
  $('button', box).focus({ preventScroll: true });
}

/* ---------- adding ---------- */

// Entries are what was typed; each is matched to something you have, or placed as best we can.
function addEntries(slug, entries, { quiet, from, asTyped } = {}) {
  const undo = [];
  const results = entries.map((e) => {
    const u = !asTyped && core.understand(db, slug, e);
    const r = core.addItem(db, slug, u ? { ...e, name: u.name } : e);
    undo.unshift(...r.undo);
    return { ...r, u };
  });
  const s = listBy(slug);
  const one = results.length === 1 && results[0];
  const guess = one && ['close', 'fixed'].includes(one.u?.kind) && one;
  let text = '';
  if (!one) {
    const b = results.filter((r) => r.status === 'bumped').length;
    text = `Added ${results.length - b} to ${s.name}${b ? `, raised the quantity on ${b}` : ''}`;
  } else if (one.status === 'bumped') text = `${one.name} was already on the list. Now ×${one.qty}`;
  else if (!quiet && !guess) text = `Added ${one.name}`;
  const other = one && allLists().find((o) => o.slug !== slug && core.items(db, o.slug).some((i) => i.id === core.itemId(o.slug, one.name) && i.on && !i.done));
  if (other) text = `${text || `Added ${one.name}`}. Also on your ${other.name} list`;
  const last = results.at(-1);
  const fx = { hero: last.id, lead: last.status === 'bumped' ? nudge : from ? arrive(from) : (row) => { wash(row); row.animate([{ opacity: 0 }, { opacity: 1 }], 200); } };
  sound.play('pop');
  if (guess && !text) {
    changed(fx);
    toast(`Took “${guess.u.typed}” as ${guess.name}`, 'Keep mine', () => { core.commit(db, undo); addEntries(slug, entries, { asTyped: true }); });
  } else undoable(undo, text, fx);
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
  const left = deep ? `<button type="button" class="round quiet" data-act="back" aria-label="Back">${icon('chevron-left')}</button>`
    : edits ? `<button type="button" class="round quiet" data-act="cancel" aria-label="Cancel">${icon('x')}</button>` : '<span></span>';
  const right = edits ? `<button type="button" class="round tint" data-act="${ok || (deep ? 'back' : 'close')}" data-ok="1" aria-label="Save">${icon('check')}</button>`
    : `<button type="button" class="round quiet" data-act="close" aria-label="Close">${icon('x')}</button>`;
  return `<div class="head">${left}${middle || `<h2>${esc(title)}</h2>`}${right}</div>`;
}
const intro = (ic, title, text, mid) => `<div class="intro${mid ? ' mid' : ''}">${tile(ic, 'big')}<h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}</div>`;

function ago(day) {
  if (!day) return 'Not bought yet';
  const [y, m, d] = day.split('-').map(Number);
  const n = Math.round((new Date(new Date().setHours(0, 0, 0, 0)) - new Date(y, m - 1, d)) / 86400000);
  return n <= 0 ? 'Bought today' : n === 1 ? 'Bought yesterday' : `Bought ${n} days ago`;
}
const DOT = { live: 'live', sending: 'live', connecting: 'wait', offline: 'wait', error: 'error' };
const STATUS = { off: 'Off. On this phone only', connecting: 'Connecting…', sending: 'Sending changes…', live: 'On. Both phones are up to date', offline: 'Offline. Changes will sync when signal returns', error: 'Not syncing' };
const stepper = (name, v, label) => `<div class="step" role="group" aria-label="${label}"><button type="button" data-act="step" data-by="-1" aria-label="Less">${icon('minus')}</button><output data-name="${name}">${v}</output><button type="button" data-act="step" data-by="1" aria-label="More">${icon('plus')}</button></div>`;

const inCatalog = () => ui.tab === 'items';
const PAGES = {
  menu: () => `${head('Menu')}
    <div class="group"><button class="cell" data-act="sync">${tile('cloud')}<span class="grow">Live sync<small>${esc(STATUS[status.state])}</small></span>${icon('chevron-right')}</button></div>
    <div class="quad">
      <button class="dark push" data-act="newlist">${tile('zap')}<span>New quick list</span></button>
      <button class="push" data-act="paste">${tile('clipboard-list')}<span>Paste a list</span></button>
      <button class="push" data-act="share">${tile('link')}<span>Share list link</span></button>
      <button class="push" data-act="stores">${tile('store')}<span>Stores and zones</span></button></div>
    <div class="group"><button class="cell" data-act="backup">${tile('archive')}<span class="grow">Backup and restore</span>${icon('chevron-right')}</button>
      <label class="cell">${tile('volume-2')}<span class="grow">Sounds</span><input class="sw" type="checkbox" data-on="sound" ${ui.sound ? 'checked' : ''}></label></div>
    <p class="hint" id="version" style="text-align:center;padding-top:14px">Version ${esc(version.id.slice(0, 6))}, published ${new Date(version.published).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>`,

  // A list for one stop. It can take along whatever is still unchecked elsewhere.
  newlist({ from = [] }) {
    const open = allStores().map((s) => ({ s, left: core.items(db, s.slug).filter((i) => i.on && !i.done) })).filter((x) => x.left.length);
    const n = open.filter((x) => from.includes(x.s.slug)).reduce((k, x) => k + x.left.length, 0);
    return `${head('')}${intro('zap', 'Quick list', 'For one stop, like the local store for what you missed. When you finish, it goes away and anything you didn’t get goes back where it came from.')}
      <form class="stack" id="newlist" autocomplete="off"><div class="field"><input type="text" name="name" maxlength="40" placeholder="Local store" aria-label="Name of the list" autocapitalize="words" enterkeyhint="done"></div>
      ${open.length ? `<h3 class="label">Take along what’s left?</h3><div class="group">${open.map(({ s, left }) => `<label class="cell">${tile(listIcon(s))}<span class="grow">${plural(left.length, 'item')} from ${esc(s.name)}<small>${esc(left.slice(0, 4).map((i) => i.name).join(', '))}${left.length > 4 ? '…' : ''}</small></span><input class="sw" type="checkbox" data-on="along" data-store="${s.slug}" ${from.includes(s.slug) ? 'checked' : ''}></label>`).join('')}</div>` : ''}
      <button class="btn main wide push">${n ? `Start with ${plural(n, 'item')}` : 'Start list'}</button></form>`;
  },

  add({ slug = target(), q = '', added = [] }) {
    const s = listBy(slug);
    const last = core.parseQuick(q).at(-1);
    const u = last && core.understand(db, slug, last);
    const hits = last && !q.includes(',') ? core.suggest(db, slug, last.name) : [];
    const us = s.tmp ? [] : core.usuals(db, slug);
    const zs = core.zones(db, slug);
    return `${head('', { middle: allLists().length > 1 ? seg(slug, 'pick', 'Add to', allLists()) : `<h2>Add to ${esc(s.name)}</h2>` })}
      <form id="entry" class="entry" autocomplete="off">${tile(u?.zone ? lookOf(u.zone.name).icon : listIcon(s))}<input id="q" type="text" enterkeyhint="done" autocapitalize="sentences" autocorrect="on" maxlength="300" placeholder="Add to ${esc(s.name)}" aria-label="Add an item to ${esc(s.name)}"><button class="round tint" id="go" aria-label="Add" ${last ? '' : 'disabled'}>${icon('arrow-up')}</button></form>
      <p class="say" style="padding:10px 14px 4px;min-height:40px" aria-live="polite">${u ? readBack(u, hits.length) : 'Add several at once with commas'}</p>
      ${hits.length ? `<div class="group">${hits.map((it) => { const mine = core.items(db, slug).find((i) => i.name === it.name); const on = mine?.on && !mine.done; return `<button type="button" class="cell" data-act="hit" data-name="${esc(it.name)}">${tile(lookOf(zoneFor(zs, it)?.name).icon)}<span class="grow">${esc(it.name)}${it.note || on ? `<small>${on ? `On the list${mine.qty > 1 ? `, ×${mine.qty}` : ''}` : esc(it.note)}</small>` : ''}</span>${icon('plus')}</button>`; }).join('')}</div>` : ''}
      ${added.length && !last ? `<h3 class="label">Just added</h3><div class="chips" id="added">${added.map((n) => `<span class="chip still">${icon('check')}<span>${esc(n)}</span></span>`).join('')}</div>` : ''}
      ${!last && us.length ? `<h3 class="label">Usuals</h3><div class="chips">${us.map((it) => { const on = it.on && !it.done; return `<label class="chip push"><input class="sw0" type="checkbox" data-on="usual" data-id="${esc(it.id)}" ${on ? 'checked' : ''}>${icon(on ? 'check' : 'plus')}<span>${esc(it.name)}</span></label>`; }).join('')}</div>` : ''}`;
  },

  restock({ slug = storeBy(ui.tab)?.slug || storeBy(ui.target)?.slug || allStores()[0].slug }) {
    const zs = core.zones(db, slug);
    const us = core.usuals(db, slug);
    return `${head('Usuals', { middle: allStores().length > 1 ? seg(slug, 'pick') : '' })}
      <div class="intro" style="padding-top:8px"><h3>What are you out of?</h3><p>Your most-bought items come first.</p></div>
      ${us.length ? `<div class="wall">${us.map((it) => {
        const z = zoneFor(zs, it);
        const on = it.on && !it.done;
        const q = on ? it.qty : it.dq;
        return `<label class="brick push"><input class="sw0" type="checkbox" data-on="usual" data-id="${esc(it.id)}" ${on ? 'checked' : ''}>${RING}${tile(lookOf(z?.name).icon)}<span class="nm2">${esc(it.name)}${q > 1 ? ` ×${q}` : ''}<small>${it._n ? `${ago(it._last)}, ${it._n}×` : esc(it.note || (z && short(z.name) !== it.name ? short(z.name) : 'Not bought yet'))}</small></span></label>`;
      }).join('')}</div>` : '<p class="hint">No usuals here yet. Open an item and turn on "One of our usuals".</p>'}`;
  },

  edit({ id }) {
    const r = db.recs[id]?.f;
    if (!r?.name) return `${head('')}${intro('circle-help', 'Item removed', 'It was deleted on the other phone.')}`;
    const slug = core.storeOf(id);
    const zs = core.zones(db, slug);
    const it = { id, ...r };
    const zone = core.zoneOf(zs, it);
    const look = lookOf(zs.find((z) => z.id === zone)?.name);
    const n = core.buys(it).length;
    const own = !core.isQuick(db, slug); // a quick list only borrows things
    return `${head(listBy(slug)?.name || '', { edits: true })}<form class="stack" id="edit" data-id="${esc(id)}" autocomplete="off">
      <div class="intro mid">${tile(look.icon, 'big')}<input class="name" type="text" name="name" value="${esc(r.name)}" maxlength="80" aria-label="Name" enterkeyhint="done">${own ? `<p>${ago(core.lastBought(it))}${n > 1 ? `, ${n} times in all` : ''}</p>` : ''}</div>
      <div class="group">${r.on ? `<div class="cell plain"><span class="grow">Quantity</span>${stepper('qty', r.qty || 1, 'Quantity')}</div>
        <div class="cell plain"><label class="grow"><small>Note for this trip</small><input type="text" name="trip" value="${esc(r.trip)}" maxlength="140" placeholder="e.g. for chowder" enterkeyhint="done"></label></div>` : ''}
        <div class="cell plain"><label class="grow"><small>Always show</small><input type="text" name="note" value="${esc(r.note)}" maxlength="140" placeholder="Brand, size or item number" enterkeyhint="done"></label></div></div>
      <div class="group"><div class="cell">${tile(look.icon)}<span class="grow">Zone</span><span class="val">${esc(zs.find((z) => z.id === zone)?.name || 'Choose')}</span>${icon('chevrons-up-down')}<select name="zone" aria-label="Zone">${`<option value="">No zone yet</option>${zs.map((z, i) => `<option value="${esc(z.id)}" ${z.id === zone ? 'selected' : ''}>${i + 1}. ${esc(z.name)}</option>`).join('')}`}</select></div>
        ${own ? `<label class="cell">${tile('star')}<span class="grow">One of our usuals</span><input class="sw" type="checkbox" name="usual" ${core.isUsual(it) ? 'checked' : ''}></label>
        <div class="cell plain"><span class="grow">Usual quantity</span>${stepper('dq', r.dq || 1, 'Usual quantity')}</div>` : ''}</div>
      <div class="group">${(r.on ? allLists() : allStores()).filter((s) => s.slug !== slug).map((s) => `<button type="button" class="cell" data-act="move" data-store="${s.slug}">${tile(listIcon(s))}<span class="grow">Move to ${esc(s.name)}</span>${icon('arrow-right')}</button>`).join('')}
        ${r.on ? `<button type="button" class="cell" data-act="unlist" data-id="${esc(id)}">${tile('x')}<span class="grow">Take off the list</span></button>` : `<button type="button" class="cell" data-act="relist" data-id="${esc(id)}">${tile('plus')}<span class="grow">Add to the list</span></button>`}
        ${own ? `<button type="button" class="cell bad" data-act="del" data-id="${esc(id)}">${tile('trash-2')}<span class="grow">Delete item</span></button>` : ''}</div></form>`;
  },

  // A new entry for All items. Everything typed lives in the page's arguments, so it can redraw as you go.
  fresh({ slug, name = '', note = '', zone, usual = false, list = false }) {
    const zs = core.zones(db, slug);
    const at = zone !== undefined ? zs.find((z) => z.id === zone) : name.trim() && zs.find((z) => z.id === core.guessZone(zs, name));
    const look = at ? lookOf(at.name) : { icon: listIcon(storeBy(slug)) };
    return `${head('New item', { edits: true, ok: 'savefresh', middle: allStores().length > 1 ? seg(slug, 'pick', 'Store') : '' })}<form class="stack" id="fresh" autocomplete="off">
      <div class="intro mid">${tile(look.icon, 'big')}<input class="name" type="text" name="name" value="${esc(name)}" maxlength="80" placeholder="New item" aria-label="Name" autocapitalize="sentences" enterkeyhint="done"><p>${at ? `Belongs in ${esc(at.name)}` : name.trim() ? 'Pick a zone, or leave it for later' : `Adds to your ${esc(storeBy(slug).name)} items`}</p></div>
      <div class="group"><div class="cell plain"><label class="grow"><small>Always show</small><input type="text" name="note" value="${esc(note)}" maxlength="140" placeholder="Brand, size or item number" enterkeyhint="done"></label></div></div>
      <div class="group"><div class="cell">${tile(look.icon)}<span class="grow">Zone</span><span class="val">${esc(at?.name || 'Choose')}</span>${icon('chevrons-up-down')}<select name="zone" aria-label="Zone"><option value="">No zone yet</option>${zs.map((z, i) => `<option value="${esc(z.id)}" ${z.id === at?.id ? 'selected' : ''}>${i + 1}. ${esc(z.name)}</option>`).join('')}</select></div>
        <label class="cell">${tile('star')}<span class="grow">One of our usuals</span><input class="sw" type="checkbox" name="usual" ${usual ? 'checked' : ''}></label>
        <label class="cell">${tile('list-checks')}<span class="grow">Put it on the list now</span><input class="sw" type="checkbox" name="list" ${list ? 'checked' : ''}></label></div></form>`;
  },

  stores({ slug = target() }) {
    const s = storeBy(slug) || allStores()[0];
    const many = allStores().length > 1;
    const add = '<h3 class="label">Add a store</h3><form class="field" id="addstore"><input type="text" name="name" maxlength="40" placeholder="Store name" aria-label="Store name"><button class="pill push">Add</button></form>';
    if (!s) return `${head('Stores and zones')}${add}`;
    const zs = core.zones(db, s.slug);
    return `${head('Stores and zones', { middle: many ? seg(s.slug, 'pick') : '' })}
      <div class="intro" style="padding-top:8px"><h3>Your walk through ${esc(s.name)}</h3><p>Drag zones into the order you reach them. Tap one to rename it.</p></div>
      <ul class="zones group" data-store="${s.slug}">${zs.map((z, i) => `<li data-k="${esc(z.id)}" data-id="${esc(z.id)}"><button class="go" data-act="zone" data-id="${esc(z.id)}">${tile(lookOf(z.name).icon)}<span>${esc(z.name)}</span></button><button class="mv" data-act="bump" data-id="${esc(z.id)}" data-by="-1" ${i ? '' : 'disabled'} aria-label="Move ${esc(z.name)} up">${icon('chevron-up')}</button><button class="mv" data-act="bump" data-id="${esc(z.id)}" data-by="1" ${i < zs.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(z.name)} down">${icon('chevron-down')}</button><span class="grip" aria-hidden="true">${GRIP}</span></li>`).join('')}</ul>
      <form class="field" id="addzone" style="margin-top:12px"><input type="text" name="name" maxlength="60" placeholder="New zone" aria-label="New zone name"><button class="pill push">Add</button></form>
      <h3 class="label">Or just describe it</h3>
      <form class="stack" id="describe"><textarea class="box" name="text" rows="3" aria-label="Walking order" placeholder="Produce, Deli, Center aisles, Dairy, Frozen"></textarea><p class="hint">Use arrows, commas or one per line. Zones you don't mention stay at the end.</p><button class="btn push">Use this order</button></form>
      <h3 class="label">Store</h3>
      <div class="stack"><form class="field" id="renamestore"><input type="text" name="name" maxlength="40" value="${esc(s.name)}" aria-label="Store name"><button class="pill push">Rename</button></form>
      <div class="group swatches" role="group" aria-label="Store colour">${['green', 'blue', 'red', 'purple', 'orange', 'teal'].map((c) => `<button type="button" class="push" data-c="${c}" data-act="color" data-color="${c}" aria-pressed="${c === s.color}" aria-label="${c}">${icon('check')}</button>`).join('')}</div>
      ${many ? `<div class="group"><button class="cell bad" data-act="delstore" data-store="${s.slug}">${tile('trash-2')}<span class="grow">Delete ${esc(s.name)}</span></button></div>` : ''}</div>${add}`;
  },

  zone({ id }) {
    const z = db.recs[id].f;
    return `${head(storeBy(core.storeOf(id))?.name, { edits: true })}<form class="stack" id="zone" data-id="${esc(id)}"><div class="intro mid">${tile(lookOf(z.name).icon, 'big')}<input class="name" type="text" name="name" value="${esc(z.name)}" maxlength="60" aria-label="Zone name" enterkeyhint="done"></div>
      <h3 class="label">What belongs here</h3><textarea class="box" name="kw" rows="7" aria-label="What belongs here">${esc(z.kw)}</textarea><p class="hint">Separate with commas. The closest match wins, so "peanut butter" beats "butter".</p>
      <div class="group"><button type="button" class="cell bad" data-act="delzone" data-id="${esc(id)}">${tile('trash-2')}<span class="grow">Delete zone</span></button></div></form>`;
  },

  paste({ text = '', all = false }) {
    const link = core.shareCodeIn(text);
    const found = link ? [] : core.parseList(text, allStores(), target());
    const ticked = found.filter((e) => e.checked).length;
    const list = found.filter((e) => all || !e.checked);
    return `${head('')}${intro('clipboard-list', 'Paste a list', "From Notes, a text, or a list link. Put a store's name on its own line to switch lists.")}
      <form class="stack" id="paste"><textarea class="box" name="text" rows="${text ? 5 : 7}" aria-label="List" placeholder="Wegmans&#10;Potatoes - for chowder&#10;2 avocados&#10;&#10;Costco&#10;Eggs"></textarea>
      ${ticked ? `<div class="group"><label class="cell plain"><span class="grow">Also add ${plural(ticked, 'checked-off line')}</span><input class="sw" type="checkbox" data-on="pasteall" ${all ? 'checked' : ''}></label></div>` : ''}
      <button class="btn main wide push" ${list.length || link ? '' : 'disabled'}>${link ? 'Open list link' : list.length ? `Add ${plural(list.length, 'item')}` : 'Add'}</button>
      ${allStores().map((s) => { const l = list.filter((e) => e.store === s.slug); const zs = core.zones(db, s.slug); return l.length ? `<div><h3 class="label" style="margin-bottom:9px">${esc(s.name)}</h3><div class="chips">${l.slice(0, 60).map((e) => { const k = lookOf(zoneFor(zs, { ...(db.recs[core.itemId(s.slug, e.name)]?.f || {}), name: e.name })?.name); return `<span class="chip still">${icon(k.icon)}<span>${esc(e.name)}${e.qty ? ` ×${e.qty}` : ''}</span></span>`; }).join('')}</div></div>` : ''; }).join('')}</form>`;
  },

  merge({ recs }) {
    const p = core.previewMerge(db, recs);
    const part = (title, list) => (list.length ? `<h3 class="label">${title}</h3><div class="chips">${list.map((i) => { const slug = core.storeOf(i.id); const l = lookOf(zoneFor(core.zones(db, slug), i)?.name); return `<span class="chip still">${icon(l.icon)}<span>${esc(i.name)}</span></span>`; }).join('')}</div>` : '');
    const any = p.added.length + p.removed.length + p.changed.length;
    const safari = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    return `${head('')}${intro('link', any ? 'Merge this list?' : 'Already up to date', any ? 'Nothing already on your list is lost.' : 'Your list has everything in this link.')}${part(`Adds ${p.added.length}`, p.added)}${part(`Updates ${p.changed.length}`, p.changed)}${part(`Takes off ${p.removed.length}`, p.removed)}
      <div class="stack" style="margin-top:22px"><button class="btn main wide push" data-act="domerge">${any ? 'Merge' : 'OK'}</button>${safari ? '<button class="btn wide push" data-act="copylink">Copy link</button><p class="hint">Using the Home Screen app? It keeps its own copy of the list. Copy this link, then open the app and use Menu, Paste a list.</p>' : ''}</div>`;
  },

  sync({ err = '', busy = false }) {
    if (!config) {
      return `${head('')}${intro('cloud', 'Live sync', "Keeps both phones matched as you shop. It isn't connected yet, so use a list link for now.")}
        <div class="stack"><button class="btn main wide push" data-act="share">${icon('link')}Share list link</button><p class="hint">To turn it on, put the app on Firebase Hosting. It's free and takes about 10 minutes, once, on a computer. The steps are in the README, under "Turn on live sync".</p></div>`;
    }
    if (room) {
      return `${head('')}${intro('cloud', 'Live sync', `${esc(STATUS[status.state])}${status.detail ? `. ${esc(status.detail)}` : ''}`)}
        <div class="stack"><div class="code" aria-label="Household code ${esc(room.code)}">${[...room.code].map((c) => (c === '-' ? '<i>-</i>' : `<span>${esc(c)}</span>`)).join('')}</div>${room.pass ? `<p class="hint" style="text-align:center">Passcode: ${esc(room.pass)}</p>` : ''}
        <button class="btn main wide push" data-act="invite">${icon('share')}Send invite</button><p class="hint">On the other phone, open this same web address, add it to the Home Screen, then enter the code under Menu, Live sync.</p>
        <div class="group"><button class="cell bad plain" data-act="leave">Stop syncing this phone</button></div></div>`;
    }
    return `${head('')}${intro('cloud', 'Live sync', 'Keeps both phones matched as you shop.')}
      <form class="stack" id="join"><h3 class="label">Have a code from the other phone?</h3><div class="group"><div class="cell plain"><label class="grow"><small>Household code</small><input type="text" name="code" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABCD-2345" maxlength="20"></label></div><div class="cell plain"><label class="grow"><small>Passcode, if you set one</small><input type="text" name="pass" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"></label></div></div>
      ${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}<button class="btn main wide push" ${busy ? 'disabled' : ''}>${busy ? 'Checking…' : 'Join'}</button></form>
      <form class="stack" id="create"><h3 class="label" style="margin-top:26px">First phone?</h3><div class="group"><div class="cell plain"><label class="grow"><small>Passcode (optional)</small><input type="text" name="pass" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"></label></div></div><button class="btn wide push">Start a household</button></form>`;
  },

  backup: () => `${head('')}${intro('archive', 'Backup and restore', 'Your lists, stores, zones, usuals and purchase dates in one file.')}
    <div class="stack"><button class="btn main wide push" data-act="export">${icon('share')}Save a backup</button><label class="btn wide push">Open a backup<input class="sw0" type="file" id="file" accept="application/json,.json"></label></div>`,

  imported: ({ recs }) => `${head('')}${intro('archive', 'Use this backup?', `It has ${plural(Object.keys(recs).filter((k) => k.startsWith('i:')).length, 'item')}.`)}
    <div class="stack"><button class="btn main wide push" data-act="domerge">Merge with what's here</button><p class="hint">Keeps the newest version of everything.</p>
    <div class="group"><button class="cell bad plain" data-act="restore">Replace everything</button></div><p class="hint">Goes back to exactly what the backup had${room ? ', on both phones' : ''}.</p></div>`,
};
const TALL = new Set(['add', 'restock', 'stores']);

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
    if (num('dq') !== undefined && num('dq') !== (was.dq || 1)) f.dq = num('dq');
    if (form.elements.trip && val('trip') !== (was.trip || '')) f.trip = val('trip') || null;
    if (val('note') !== (was.note || '')) f.note = val('note') || null;
    if (val('zone') !== (core.zoneOf(zs, { id, ...was }) || '')) f.zone = val('zone') || null;
    if (form.elements.usual && form.elements.usual.checked !== core.isUsual({ id, ...was })) f.usual = form.elements.usual.checked ? 1 : 0;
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
  const from = name === 'add' && $('#plus');
  grown = !!from;
  play(panel, from ? [fromPlus(30), fromPlus(1100)] : [{ transform: 'translateY(calc(100% + 40px))' }, { transform: 'none' }], S.smooth);
  // The field must take focus inside the tap for the keyboard to appear.
  if (name === 'add') $('#q').focus({ preventScroll: true });
  else if (document.activeElement && sheet.contains(document.activeElement)) document.activeElement.blur();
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
  const into = grown && $('#plus') && !from && !calm.matches;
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
  if (was && face() !== was) play($(live, panel), [{ transform: 'scale(.7)' }, { transform: 'none' }], S.bouncy);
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
    sheet.style.setProperty('--dim', Math.max(0.05, 0.45 * (1 - Math.max(0, y) / panel.offsetHeight)));
  };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    for (const t of ['pointermove', 'pointerup', 'pointercancel']) document.removeEventListener(t, t === 'pointermove' ? move : end);
    sheet.style.removeProperty('--dim');
    panel.style.transform = '';
    if (ev.type === 'pointerup' && (y > 130 || (speed > 0.6 && y > 24))) close(true, y);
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
  saveUi();
  keepAwake();
  const r = clear ? core.clearChecked(db, slug) : { count: 0 };
  if (r.count) undoable(r.undo, `${plural(r.count, 'item')} saved to your history`, { leave: 'sweep' }); else render();
  scrollTo({ top: 0, behavior: 'smooth' });
}

const over = (id, slug) => (core.isQuick(db, slug) ? core.bring : core.moveItem)(db, id, slug);
const ACT = {
  tab(d) {
    if (d.tab === ui.tab) { scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const order = ['home', ...allLists().map((s) => s.slug), 'items'];
    const dir = Math.sign(order.indexOf(d.tab) - order.indexOf(ui.tab));
    ui.tab = d.tab;
    if (storeBy(ui.tab)) ui.target = ui.tab;
    ui.shop = false;
    quick = null;
    saveUi();
    keepAwake();
    scrollTo(0, 0);
    render({ swap: dir });
  },
  shop() {
    ui.shop = true;
    quick = null;
    ui.tripAt = Date.now();
    saveUi();
    keepAwake(true);
    render();
    scrollTo({ top: 0, behavior: 'smooth' });
  },
  finish(d, el) {
    const s = listBy(ui.tab);
    const g = core.grouped(db, s.slug);
    if (s.tmp) { ACT.endquick({ store: s.slug }, el); return; }
    if (!g.checked) { leaveTrip(false); return; }
    if (!g.left) { leaveTrip(true); return; }
    popover(el, [
      { icon: 'check', text: `Clear ${g.checked}, keep ${g.left} for next time`, do: () => leaveTrip(true) },
      { icon: 'zap', text: `Get the ${g.left === 1 ? 'last one' : `other ${g.left}`} at another store`, do: () => { leaveTrip(true); show('newlist', { from: [s.slug] }); } },
      { icon: 'list-checks', text: 'Leave everything as it is', do: () => leaveTrip(false) },
    ]);
  },
  // Put a quick list away. Nothing unchecked is lost: it goes back to its own store.
  endquick(d, el) {
    const s = listBy(d.store);
    const left = core.grouped(db, s.slug).left;
    const end = () => {
      const r = core.endQuickList(db, s.slug);
      ui.tab = 'home';
      ui.shop = false;
      saveUi();
      keepAwake();
      scrollTo(0, 0);
      persist();
      render({ swap: -1 });
      sync?.push();
      toast(`${s.name} is done${r.back ? `. ${plural(r.back, 'item')} went back to ${r.to.map((x) => storeBy(x).name).join(' and ')}` : ''}`, 'Undo', () => { core.commit(db, r.undo); changed(); });
    };
    if (!left) { end(); return; }
    popover(el, [
      { icon: 'flag', text: `Finish, and put ${left === 1 ? 'the last one' : `the other ${left}`} back`, do: end },
      { icon: 'shopping-cart', text: 'Not done yet', do() {} },
    ]);
  },
  goto(d) {
    const el = main.querySelector(`[data-z="${CSS.escape(d.zone)}"]:not(.off)`);
    if (!el) return;
    scrollTo({ top: el.getBoundingClientRect().top + scrollY - $('#top').offsetHeight - 14, behavior: calm.matches ? 'auto' : 'smooth' });
    for (let e = el, i = 0; e?.dataset.z === d.zone; e = e.nextElementSibling, i++) if (e.matches('.row')) wash(e, 260 + i * 60);
  },
  theme(d, el) {
    const r = el.getBoundingClientRect();
    ui.theme = isDark() ? 'light' : 'dark';
    saveUi();
    const set = () => { document.documentElement.dataset.theme = ui.theme; render(); };
    if (!document.startViewTransition || calm.matches) { set(); return; }
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    const circle = (n) => `circle(${n}px at ${x}px ${y}px)`;
    document.startViewTransition(set).ready.then(() => document.documentElement.animate({ clipPath: [circle(20), circle(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))] }, { duration: 460, easing: 'cubic-bezier(.4,.1,.2,1)', pseudoElement: '::view-transition-new(root)' }), () => {});
  },
  slot: (d) => openSlot(d.store),
  take(d) { const e = core.parseQuick(quick.text).at(-1) || {}; quickAdd([{ name: d.name, qty: e.qty || null, note: e.note || null }]); },
  // On a quick list: something still waiting at another store comes over.
  bring(d) {
    const from = $('#qq').getBoundingClientRect();
    const m = core.bring(db, d.id, quick.slug);
    quick.said = `${icon('check')}<span>Brought <b>${esc(d.name)}</b> over</span>`;
    changed({ hero: m.id, lead: arrive(from) });
    drawSlot();
    sound.play('pop');
    $('#qq').focus({ preventScroll: true });
  },
  wake() { ui.wake = !ui.wake; saveUi(); keepAwake(true); render(); toast(ui.wake ? 'Screen stays on while you shop' : 'Screen can sleep again'); },
  clear(d) {
    const { count, undo } = core.clearChecked(db, d.store || null);
    if (count) undoable(undo, `Cleared ${count} and saved the date`, { leave: 'sweep' });
  },
  drop(d) {
    const { name } = db.recs[d.id].f;
    undoable(core.clearChecked(db, core.storeOf(d.id), [d.id]).undo, `Cleared ${name}`, { leave: 'sweep' });
  },
  hit(d) {
    const e = core.parseEntry($('#q').value);
    const typedQty = e.qty;
    pushEntries([{ name: d.name, qty: typedQty, note: e.note }]);
  },
  pick(d) {
    if (page().args.slug === d.store) return;
    if (storeBy(d.store)) ui.target = d.store;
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
  look(d) { find.slug = d.store; ui.target = d.store; saveUi(); render(); },
  fresh() {
    const q = find.q.trim();
    show('fresh', { slug: findStore().slug, name: q && q[0].toUpperCase() + q.slice(1) });
    if (!q) $('#fresh [name=name]').focus({ preventScroll: true }); // inside the tap, so the keyboard opens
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
    find.slug = slug;
    find.q = '';
    if ($('#catq')) $('#catq').value = '';
    close(false);
    sound.play('pop');
    undoable(undo, r.existed ? `${r.name} was already in your ${s} items${list ? ". It's on the list now" : ''}` : `Added ${r.name} to your ${s} items${list ? ' and the list' : ''}`);
    const row = main.querySelector(`.cell[data-id="${CSS.escape(r.id)}"]`);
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
    const m = inCatalog() || !db.recs[saved.id].f.on ? core.relocateItem(db, saved.id, d.store) : over(saved.id, d.store);
    if (nav.length > 1) back(false); else close(false);
    undoable([...m.undo, ...saved.undo], `Moved ${name} to ${listBy(d.store).name}`);
  },
  send(d) { const { name } = db.recs[d.id].f; undoable(over(d.id, d.store).undo, `Moved ${name} to ${listBy(d.store).name}`); },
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
for (const name of ['menu', 'add', 'restock', 'newlist', 'stores', 'paste', 'sync', 'backup']) ACT[name] = () => show(name, {});

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  ACT[el.dataset.act]({ ...el.dataset }, el);
});
// iOS only shows :active styles on pages that listen for touches.
document.addEventListener('touchstart', () => {}, { passive: true });

// Things that toggle.
const ON = {
  tick({ id }, el) {
    const done = el.checked;
    if (!db.recs[id].f.done === !done) return;
    core.setDone(db, id, done);
    sound.play(done ? 'check' : 'uncheck');
    changed({ hero: id, lead: travel(done), wait: done ? 130 : 40 });
  },
  usual({ id }, el) {
    if (!el.checked) { sound.play('uncheck'); undoable(core.removeFromList(db, [id])); } else addEntries(core.storeOf(id), [{ name: db.recs[id].f.name }], { quiet: true });
  },
  along({ store: slug }, el) { const { from = [] } = page().args; redraw({ from: el.checked ? [...from, slug] : from.filter((s) => s !== slug) }); },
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
    for (const t of [$('.intro .tile', panel), $('.tile', el.parentElement)]) { $('use', t).setAttribute('href', `#i-${look.icon}`); play(t, [{ transform: 'scale(.7)' }, { transform: 'none' }], S.bouncy); }
    return;
  }
  if (el.id === 'file' && el.files[0]) {
    try { show('imported', { recs: core.parseBackup(await el.files[0].text()) }); } catch { toast("That file isn't a grocery backup"); el.value = ''; }
  }
});
async function send(data, copied) {
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText([data.text, data.url].filter(Boolean).join('\n')); toast(copied); } catch { toast('Could not share from this browser'); }
}

function pushEntries(entries) {
  const slug = page().args.slug || target();
  const results = addEntries(slug, entries, { quiet: true });
  const names = results.map((r) => r.name);
  $('#q').value = '';
  redraw({ slug, q: '', added: [...new Set([...names.reverse(), ...(page().args.added || [])])].slice(0, 14) });
  const c = $('#added .chip', panel);
  if (c) play(c, [{ transform: 'translateY(-26px) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], S.bouncy);
  $('#q').focus({ preventScroll: true });
}

const SUBMIT = {
  quick() { const entries = core.parseQuick($('#qq').value); if (entries.length) quickAdd(entries); else { $('#qq').blur(); closeSlot(); } },
  newlist(form) {
    const { from = [] } = page().args;
    const r = core.addQuickList(db, form.elements.name.value.trim() || 'Local store', from);
    ui.tab = r.slug;
    ui.shop = false;
    saveUi();
    close(false);
    scrollTo(0, 0);
    persist();
    render({ swap: 1 });
    sync?.push();
    sound.play('pop');
    if (r.moved) toast(`${plural(r.moved, 'item')} came along`, 'Undo', () => { core.commit(db, r.undo); changed(); });
  },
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
  if (e.target.id === 'q') redraw({ q: e.target.value });
  else if (e.target.form?.id === 'paste' && e.target.name === 'text') redraw({ text: e.target.value });
  else if (e.target.form?.id === 'fresh' && e.target.type === 'text') redraw({ [e.target.name]: e.target.value });
});

main.addEventListener('input', (e) => {
  if (e.target.id === 'catq') { find.q = e.target.value; render(); }
  if (e.target.id === 'qq') { quick.text = e.target.value; quick.said = ''; drawSlot(); }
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
  if (ui.shop || e.button || e.target.closest('.acts, .slot')) return;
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
      const others = allLists().filter((s) => s.slug !== core.storeOf(drag.row.dataset.id)).slice(0, 2);
      drag.row.insertAdjacentHTML('beforeend', `<div class="acts">${others.map((s) => `<button class="push" data-act="send" data-store="${s.slug}" data-id="${id}">${icon('arrow-right')}${esc(s.name)}</button>`).join('')}<button class="push" data-act="unlist" data-id="${id}" aria-label="Take off the list">${icon('x')}</button></div>`);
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

visualViewport?.addEventListener('resize', () => { document.documentElement.style.setProperty('--kb', `${Math.max(0, innerHeight - visualViewport.height)}px`); keepSlotInView(); });
addEventListener('resize', () => placeThumbs(document));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());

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
  const dot = $('#dot');
  if (dot) { dot.className = `dot ${DOT[state] || ''}`; dot.setAttribute('aria-label', STATUS[state]); }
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
  const swap = () => { if (ready && !nav.length && !dragging && !drag && !quick) { ready = false; location.reload(); } };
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

for (const s of core.staleQuickLists(db)) core.endQuickList(db, s.slug); // put away what was forgotten
render();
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
