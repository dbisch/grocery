import * as core from './core.js';
import { firebase as fixedConfig } from './config.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/* ---------- saved state ---------- */

const KEY = { db: 'grocery.db.v1', ui: 'grocery.ui.v1', room: 'grocery.room.v1', fb: 'grocery.firebase.v1' };
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
};

const db = core.newDb();
core.mergeInto(db, core.cleanRecs(load(KEY.db)?.recs));
const ui = { tab: 'all', target: null, shop: false, wake: true, doneOpen: false, ...load(KEY.ui) };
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
  if (text) toast(text, undo.length ? 'Undo' : null, () => { core.commit(db, undo); changed(); });
}

/* ---------- main screen ---------- */

const allStores = () => core.stores(db);
const storeBy = (slug) => allStores().find((s) => s.slug === slug);
const target = () => storeBy(ui.tab)?.slug || storeBy(ui.target)?.slug || allStores()[0]?.slug;
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function rowHtml(it, shop) {
  const note = [it.note, it.trip].filter(Boolean).map(esc).join(' · ');
  const body = `<span class="txt">${esc(it.name)}${note ? `<small>${note}</small>` : ''}</span>${it.qty > 1 ? `<span class="qty">×${it.qty}</span>` : ''}`;
  const label = `${it.done ? 'Uncheck' : 'Check off'} ${esc(it.name)}`;
  if (shop) return `<li><button class="row" style="width:100%" data-act="tick" data-id="${esc(it.id)}" aria-label="${label}${it.qty > 1 ? `, ${it.qty}` : ''}${note ? `, ${note}` : ''}"><span class="tick"><i>${TICK}</i></span><span class="body">${body}</span></button></li>`;
  return `<li class="row"><button class="tick" data-act="tick" data-id="${esc(it.id)}" aria-label="${label}"><i>${TICK}</i></button><button class="body" data-act="sheet" data-sheet="edit" data-id="${esc(it.id)}">${body}</button></li>`;
}
function routeHtml(g, shop) {
  return `<div class="route">${g.groups.map((s) => `<section class="stop${s.zone ? '' : ' lost'}"><h3><i>${s.stop ?? '?'}</i>${s.zone ? esc(s.zone.name) : 'No zone yet. Tap an item to set one'}</h3><ul>${s.items.map((it) => rowHtml(it, shop)).join('')}</ul></section>`).join('')}</div>`;
}
function doneHtml(done, shop, slug) {
  if (!done.length) return '';
  return `<details class="done" ${ui.doneOpen ? 'open' : ''}><summary>${done.length} checked off</summary><ul>${done.map((it) => rowHtml(it, shop)).join('')}</ul>${shop ? '' : `<button class="btn wide" data-act="clear" data-store="${slug || ''}">Clear checked</button>`}</details>`;
}

function render() {
  const all = allStores();
  if (ui.tab !== 'all' && !storeBy(ui.tab)) ui.tab = 'all';
  if (ui.tab === 'all') ui.shop = false;
  const cur = storeBy(ui.tab);
  const lists = new Map(all.map((s) => [s.slug, core.grouped(db, s.slug)]));
  const total = [...lists.values()].reduce((n, g) => n + g.left, 0);

  document.body.dataset.c = cur?.color || '';
  document.body.classList.toggle('shop', ui.shop);
  $('meta[name=theme-color]').content = getComputedStyle(document.body).getPropertyValue('--a').trim();

  const tab = (id, name, n) => `<button data-act="tab" data-tab="${esc(id)}" ${ui.tab === id ? 'aria-current="page"' : ''}>${esc(name)}${n ? `<b>${n}</b>` : ''}</button>`;
  $('#tabs').innerHTML = tab('all', 'All', total) + all.map((s) => tab(s.slug, s.name, lists.get(s.slug).left)).join('');

  const to = storeBy(target());
  $('#add').hidden = ui.shop || !to;
  $('#target').innerHTML = cur || all.length < 2 ? '' : `<span>Add to</span>${all.map((s) => `<button type="button" class="pick" data-c="${esc(s.color)}" data-act="target" data-store="${s.slug}" aria-pressed="${s.slug === to.slug}">${esc(s.name)}</button>`).join('')}`;
  if (to) { $('#q').placeholder = `Add to ${to.name}`; $('#q').setAttribute('aria-label', `Add an item to ${to.name}`); $('#add').dataset.c = to.color; }

  const g = cur && lists.get(cur.slug);
  $('#shopbar').hidden = !ui.shop;
  if (ui.shop) {
    const n = g.left + g.done.length;
    $('#shopbar').innerHTML = `<div class="prog">${g.left ? `${g.left} left` : 'All done'}<div class="track"><i style="width:${n ? (100 * g.done.length) / n : 0}%"></i></div></div>${'wakeLock' in navigator ? `<button class="pick" data-act="wake" aria-pressed="${ui.wake}">Keep screen on</button>` : ''}`;
  }

  let html = '';
  if (cur) {
    if (!ui.shop) html += trayHtml(cur.slug);
    if (!g.left && !g.done.length) html += `<div class="empty"><h2>Nothing on the ${esc(cur.name)} list</h2><p>Tap a usual above, or type an item. You can add several at once with commas.</p></div>`;
    else if (!g.left) html += `<div class="empty"><h2>Everything is checked off</h2><p>Clear checked items to save today as their last-bought date.</p></div>`;
    html += routeHtml(g, ui.shop) + doneHtml(g.done, ui.shop, cur.slug);
  } else {
    for (const s of all) {
      const l = lists.get(s.slug);
      html += `<section class="store" data-c="${esc(s.color)}"><header><h2>${esc(s.name)}</h2><button class="btn small" data-act="tab" data-tab="${s.slug}">Open list</button></header>${l.left ? routeHtml(l) : `<p class="empty small">${l.done.length ? 'Everything is checked off.' : 'Nothing on this list yet.'}</p>`}${doneHtml(l.done, false, s.slug)}</section>`;
    }
  }
  const tray = $('.tray');
  const keep = tray && tray.dataset.store === ui.tab ? tray.scrollLeft : 0;
  $('#main').innerHTML = html;
  if (keep) $('.tray').scrollLeft = keep;

  const done = g ? g.done.length : 0;
  $('#foot').innerHTML = `<div>${ui.shop
    ? `<button class="btn" data-act="clear" data-store="${cur.slug}" ${done ? '' : 'disabled'}>Clear checked${done ? ` (${done})` : ''}</button><button class="btn main" data-act="shop">Exit shopping</button>`
    : `<button class="btn" data-act="sheet" data-sheet="restock">Restock usuals</button>${cur ? '<button class="btn main" data-act="shop">Start shopping</button>' : ''}`}</div>`;
}

function trayHtml(slug) {
  const list = core.usuals(db, slug);
  return list.length ? `<div class="tray" data-store="${slug}" role="group" aria-label="Usuals">${list.map((it) => `<button class="chip" data-act="usual" data-id="${esc(it.id)}" aria-pressed="${!!(it.on && !it.done)}">${esc(it.name)}</button>`).join('')}</div>` : '';
}

let toastTimer;
function toast(text, action, fn) {
  const el = $('#toast');
  // A modal sheet covers everything outside it, so show the toast inside while one is open.
  ($('#sheet').open ? $('#sheet') : document.body).append(el);
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
  el.hidden = true; void el.offsetWidth; el.hidden = false;
  if (action) $('button', el).onclick = (e) => { e.stopPropagation(); el.hidden = true; fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, action ? 6000 : 3500);
}

/* ---------- adding ---------- */

function addEntries(slug, entries) {
  const undo = [];
  const results = entries.map((e) => { const r = core.addItem(db, slug, e); undo.unshift(...r.undo); return r; });
  const s = storeBy(slug);
  let text;
  if (results.length > 1) {
    const b = results.filter((r) => r.status === 'bumped').length;
    text = `Added ${results.length - b} to ${s.name}${b ? `, raised the quantity on ${b}` : ''}`;
  } else {
    const [r] = results;
    text = r.status === 'bumped' ? `${r.name} was already on the list. Now ×${r.qty}` : `Added ${r.name}${ui.tab === 'all' ? ` to ${s.name}` : ''}`;
    const other = allStores().find((o) => o.slug !== slug && db.recs[core.itemId(o.slug, r.name)]?.f.on && !db.recs[core.itemId(o.slug, r.name)].f.done);
    if (other) text += `. Also on your ${other.name} list`;
  }
  undoable(undo, text);
}
function showHits() {
  const text = $('#q').value;
  const slug = target();
  const hits = !text.trim() || text.includes(',') ? [] : core.search(db, slug, core.parseEntry(text).name, 5);
  const zs = core.zones(db, slug);
  $('#hits').innerHTML = hits.map((it) => `<button type="button" data-act="hit" data-name="${esc(it.name)}"><span>${esc(it.name)}</span><small>${it.on && !it.done ? 'On the list' : esc(zs.find((z) => z.id === core.zoneOf(zs, it))?.name || '')}</small></button>`).join('');
}
$('#add').addEventListener('submit', (e) => {
  e.preventDefault();
  const entries = core.parseQuick($('#q').value);
  $('#q').value = '';
  showHits();
  if (entries.length) addEntries(target(), entries);
});
$('#q').addEventListener('input', showHits);
$('#q').addEventListener('focus', () => document.body.classList.add('typing'));
$('#q').addEventListener('blur', () => document.body.classList.remove('typing'));

/* ---------- sheets ---------- */

const sheet = $('#sheet');
let open = null; // { name, args }
const head = (title, back) => `<div class="head"><h2>${esc(title)}</h2>${back ? `<button type="button" data-act="sheet" data-sheet="${back}">Back</button>` : ''}<button type="button" data-act="close">Close</button></div>`;
const picks = (slug, act) => `<div class="picks" role="group" aria-label="Store">${allStores().map((s) => `<button type="button" class="pick" data-c="${esc(s.color)}" data-act="${act}" data-store="${s.slug}" aria-pressed="${s.slug === slug}">${esc(s.name)}</button>`).join('')}</div>`;

function ago(day) {
  if (!day) return 'Not bought yet';
  const [y, m, d] = day.split('-').map(Number);
  const n = Math.round((new Date(new Date().setHours(0, 0, 0, 0)) - new Date(y, m - 1, d)) / 86400000);
  return n <= 0 ? 'Bought today' : n === 1 ? 'Bought yesterday' : `Bought ${n} days ago`;
}
const times = (n) => (n ? `, ${n} time${n > 1 ? 's' : ''} in all` : '');
const STATUS = { off: 'Off. The list is saved on this phone only', connecting: 'Connecting…', sending: 'Sending changes…', live: 'On. Both phones are up to date', offline: 'Offline. Changes will sync when signal returns', error: 'Not syncing' };

const SHEETS = {
  menu: () => `${head('Menu')}<div class="nav">
    <button data-act="share"><span>Share or merge list link<small>Send your list as a link. No setup needed</small></span></button>
    <button data-act="sheet" data-sheet="paste"><span>Paste a list<small>From Notes, a text, or a list link</small></span></button>
    <button data-act="sheet" data-sheet="stores"><span>Stores and zones<small>Change the walking order, add a store</small></span></button>
    <button data-act="sheet" data-sheet="catalog"><span>All items<small>Edit names, zones, usuals and notes</small></span></button>
    <button data-act="sheet" data-sheet="sync"><span>Live sync<small>${esc(STATUS[status.state])}</small></span></button>
    <button data-act="sheet" data-sheet="backup"><span>Backup and restore<small>Save everything to a file</small></span></button></div>`,

  restock() {
    const list = storeBy(ui.tab) ? [storeBy(ui.tab)] : allStores();
    return `${head('Restock usuals')}<p class="hint">Tap what you're out of. Most-bought items are first.</p>${list.map((s) => {
      const us = core.usuals(db, s.slug);
      return `<div data-c="${esc(s.color)}">${list.length > 1 ? `<h3 class="sect" style="color:var(--at)">${esc(s.name)}</h3>` : ''}<div class="cat">${us.map((it) => `<button data-act="usual" data-quiet="1" data-id="${esc(it.id)}" aria-pressed="${!!(it.on && !it.done)}"><i class="box">${it.on && !it.done ? '✓' : ''}</i><span>${esc(it.name)}<small>${[it.note && esc(it.note), ago(it._last) + times(it._n)].filter(Boolean).join(' · ')}</small></span>${(it.on ? it.qty : it.dq) > 1 ? `<b class="qty">×${it.on ? it.qty : it.dq}</b>` : ''}</button>`).join('') || '<p class="hint">No usuals yet. Open an item and turn on "One of our usuals".</p>'}</div></div>`;
    }).join('')}`;
  },

  edit({ id, back }) {
    const r = db.recs[id]?.f;
    if (!r?.name) return head('Item removed');
    const slug = core.storeOf(id);
    const zs = core.zones(db, slug);
    const it = { id, ...r };
    const zone = core.zoneOf(zs, it);
    const others = allStores().filter((s) => s.slug !== slug);
    const usual = core.isUsual(it);
    return `${head(r.name, back)}<form class="form" id="edit" data-id="${esc(id)}" autocomplete="off">
      <label>Name<input type="text" name="name" value="${esc(r.name)}" maxlength="80" required></label>
      ${r.on ? `<div class="pair"><div class="lab">Quantity${stepper('qty', r.qty || 1)}</div><div class="lab">Usual quantity${stepper('dq', r.dq || 1)}</div></div>
      <label>Note for this trip<input type="text" name="trip" value="${esc(r.trip)}" maxlength="140" placeholder="e.g. for chowder"></label>` : `<div class="lab">Usual quantity${stepper('dq', r.dq || 1)}</div>`}
      <label>Always show<input type="text" name="note" value="${esc(r.note)}" maxlength="140" placeholder="Brand, size or Costco item number"></label>
      <label>Zone at ${esc(storeBy(slug)?.name)}<select name="zone"><option value="">No zone yet</option>${zs.map((z, i) => `<option value="${esc(z.id)}" ${z.id === zone ? 'selected' : ''}>${i + 1}. ${esc(z.name)}</option>`).join('')}</select></label>
      <label class="switch">One of our usuals<input type="checkbox" name="usual" ${usual ? 'checked' : ''}></label>
      <p class="hint">${ago(core.lastBought(it))}${times(core.buys(it).length)}.</p>
      ${r.on && others.length ? `<div class="lab">Move to another list<div class="acts">${others.map((s) => `<button type="button" class="btn" data-c="${esc(s.color)}" data-act="move" data-store="${s.slug}">Move to ${esc(s.name)}</button>`).join('')}</div></div>` : ''}
      <div class="acts">${r.on ? `<button type="button" class="btn bad" data-act="unlist" data-id="${esc(id)}">Take off list</button>` : `<button type="button" class="btn" data-act="usual" data-id="${esc(id)}">Add to list</button>`}<button type="button" class="btn bad" data-act="del" data-id="${esc(id)}">Delete item</button></div>
      <div class="save"><button class="btn main wide" type="submit">Save</button></div></form>`;
  },

  catalog({ slug = target(), q = '' }) {
    return `${head('All items', 'menu')}${picks(slug, 'catstore')}<input type="search" id="catq" value="${esc(q)}" placeholder="Search" aria-label="Search items"><div class="cat" id="catlist">${catalogRows(slug, q)}</div>`;
  },

  stores({ slug = target() }) {
    const s = storeBy(slug) || allStores()[0];
    const add = `<h3 class="sect">Add a store</h3><form class="field" id="addstore"><input type="text" name="name" maxlength="40" placeholder="Store name" aria-label="Store name"><button class="btn">Add</button></form>`;
    if (!s) return `${head('Stores and zones', 'menu')}${add}`;
    const zs = core.zones(db, s.slug);
    return `${head('Stores and zones', 'menu')}${picks(s.slug, 'zstore')}<div data-c="${esc(s.color)}">
      <p class="hint">Drag or use the arrows to match your walk. Tap a zone to rename it or change what belongs there.</p>
      <ul class="zones" data-store="${s.slug}">${zs.map((z, i) => `<li data-id="${esc(z.id)}"><span class="grip" aria-hidden="true"></span><button class="name" data-act="sheet" data-sheet="zone" data-id="${esc(z.id)}"><b>${i + 1}</b><span>${esc(z.name)}</span></button><button class="mv" data-act="bump" data-id="${esc(z.id)}" data-by="-1" ${i ? '' : 'disabled'} aria-label="Move ${esc(z.name)} up">▲</button><button class="mv" data-act="bump" data-id="${esc(z.id)}" data-by="1" ${i < zs.length - 1 ? '' : 'disabled'} aria-label="Move ${esc(z.name)} down">▼</button></li>`).join('')}</ul>
      <form class="field" id="addzone" style="margin-top:12px"><input type="text" name="name" maxlength="60" placeholder="New zone" aria-label="New zone name"><button class="btn">Add</button></form>
      <h3 class="sect">Or describe the walk</h3>
      <form class="form" id="describe"><textarea name="text" rows="3" aria-label="Walking order" placeholder="Produce → Deli → Center aisles → Dairy → Frozen"></textarea>
      <p class="hint">Use arrows, commas or one per line. Zones you don't mention stay at the end.</p><button class="btn wide">Apply this order</button></form>
      <h3 class="sect">${esc(s.name)}</h3>
      <form class="field" id="renamestore"><input type="text" name="name" maxlength="40" value="${esc(s.name)}" aria-label="Store name"><button class="btn">Rename</button></form>
      <div class="picks" style="margin-top:12px" role="group" aria-label="Store colour">${['green', 'blue', 'red', 'purple', 'orange', 'teal'].map((c) => `<button type="button" class="pick" data-c="${c}" data-act="color" data-color="${c}" aria-pressed="${c === s.color}">${c[0].toUpperCase() + c.slice(1)}</button>`).join('')}</div>
      ${allStores().length > 1 ? `<button class="btn bad" data-act="delstore" data-store="${s.slug}">Delete ${esc(s.name)}</button>` : ''}</div>${add}`;
  },

  zone({ id }) {
    const z = db.recs[id].f;
    return `${head(z.name, 'stores')}<form class="form" id="zone" data-id="${esc(id)}"><label>Name<input type="text" name="name" value="${esc(z.name)}" maxlength="60" required></label>
      <label>What belongs here<textarea name="kw" rows="7">${esc(z.kw)}</textarea></label><p class="hint">Separate with commas. An item goes to the zone with the closest match, so "peanut butter" beats "butter".</p>
      <div class="acts"><button type="button" class="btn bad" data-act="delzone" data-id="${esc(id)}">Delete zone</button><button class="btn main">Save</button></div></form>`;
  },

  paste: () => `${head('Paste a list', 'menu')}<form class="form" id="paste"><p class="hint">One item per line. Put a store's name on its own line to switch lists. You can also paste a list link here.</p>
    <textarea name="text" rows="9" aria-label="List" placeholder="Wegmans&#10;Potatoes - for chowder&#10;2 avocados&#10;&#10;Costco&#10;Eggs"></textarea>
    <div id="pasteinfo"></div><button class="btn main wide" disabled>Add</button></form>`,

  merge({ recs }) {
    const p = core.previewMerge(db, recs);
    const names = (list) => list.map((i) => `<li class="hint">${esc(i.name)} <b>${esc(storeBy(core.storeOf(i.id))?.name || core.storeOf(i.id))}</b></li>`).join('');
    const part = (title, list) => (list.length ? `<h3 class="sect">${title}</h3><ul>${names(list)}</ul>` : '');
    const any = p.added.length + p.removed.length + p.changed.length;
    const safari = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
    return `${head('Merge this list?')}${any ? '' : '<p>Your list already has everything in this link.</p>'}${part(`Adds ${p.added.length}`, p.added)}${part(`Updates ${p.changed.length}`, p.changed)}${part(`Takes off ${p.removed.length}`, p.removed)}
      ${safari ? '<p class="hint" style="margin-top:14px">Using the Home Screen app? It keeps its own copy of the list. Copy this link, then open the app and use Menu, Paste a list.</p>' : ''}
      <div class="acts" style="margin-top:18px">${safari ? '<button class="btn" data-act="copylink">Copy link</button>' : ''}<button class="btn main" data-act="domerge">${any ? 'Merge' : 'OK'}</button></div>`;
  },

  sync({ err = '', code = '', busy = false }) {
    if (!config) {
      return `${head('Live sync', 'menu')}<div class="form"><p>Live sync isn't connected yet. Until it is, use the list link to keep both phones matched.</p>
        <p class="hint">To turn it on, put the app on Firebase Hosting. It's free and takes about 10 minutes, once. The steps are in the README, under "Turn on live sync".</p><button class="btn main" data-act="share">Share list link</button></div>`;
    }
    if (room) {
      return `${head('Live sync', 'menu')}<div class="form"><p role="status">${esc(STATUS[status.state])}${status.detail ? `. ${esc(status.detail)}` : ''}</p>
        <div class="lab">Household code<div class="code">${esc(room.code)}</div></div>${room.pass ? `<p class="hint">Passcode: ${esc(room.pass)}</p>` : ''}
        <button class="btn main" data-act="invite">Send invite</button><p class="hint">On the other phone, open this same web address, add it to the Home Screen, then enter the code under Menu, Live sync.</p>
        <button class="btn bad" data-act="leave">Stop syncing this phone</button></div>`;
    }
    return `${head('Live sync', 'menu')}<form class="form" id="join"><p>Got a code from the other phone? Enter it here.</p>
      <label>Household code<input type="text" name="code" value="${esc(code)}" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABCD-2345" maxlength="20"></label>
      <label>Passcode, if you set one<input type="text" name="pass" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"></label>
      ${err ? `<p class="err" role="alert">${esc(err)}</p>` : ''}<button class="btn main" ${busy ? 'disabled' : ''}>${busy ? 'Checking…' : 'Join'}</button></form>
      <h3 class="sect">First phone?</h3><form class="form" id="create"><label>Passcode (optional)<input type="text" name="pass" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40"></label><button class="btn">Start a household</button></form>`;
  },

  backup: () => `${head('Backup and restore', 'menu')}<div class="form"><p>A backup holds your lists, stores, zones, usuals and purchase dates.</p><button class="btn main" data-act="export">Save a backup</button>
    <label>Open a backup<input type="file" id="file" accept="application/json,.json"></label></div>`,

  imported: ({ recs }) => `${head('Use this backup?', 'backup')}<div class="form"><p>It has ${Object.keys(recs).filter((k) => k.startsWith('i:')).length} items.</p>
    <button class="btn main" data-act="domerge">Merge with what's here</button><p class="hint">Keeps the newest version of everything.</p>
    <button class="btn bad" data-act="restore">Replace everything</button><p class="hint">Goes back to exactly what the backup had${room ? ', on both phones' : ''}.</p></div>`,
};

const stepper = (name, v) => `<div class="step"><button type="button" data-act="step" data-by="-1" aria-label="Less">−</button><output data-name="${name}">${v}</output><button type="button" data-act="step" data-by="1" aria-label="More">+</button></div>`;
function catalogRows(slug, q) {
  const zs = core.zones(db, slug);
  const list = q.trim() ? core.search(db, slug, q, 200) : core.items(db, slug).sort((a, b) => a.name.localeCompare(b.name));
  return list.map((it) => `<button data-act="sheet" data-sheet="edit" data-back="catalog" data-id="${esc(it.id)}"><span>${esc(it.name)}<small>${esc([zs.find((z) => z.id === core.zoneOf(zs, it))?.name || 'No zone yet', core.isUsual(it) && 'usual', it.note].filter(Boolean).join(' · '))}</small></span></button>`).join('') || '<p class="hint" style="padding:14px 0">No items match.</p>';
}

function show(name, args = {}) {
  open = { name, args };
  const slug = args.id ? core.storeOf(args.id) : name === 'restock' ? ui.tab : null;
  sheet.dataset.c = storeBy(slug)?.color || '';
  if ($('#toast').parentElement === sheet) document.body.append($('#toast'));
  sheet.innerHTML = SHEETS[name](args);
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  if (document.activeElement !== document.body && sheet.contains(document.activeElement)) document.activeElement.blur();
}
const close = () => sheet.close();
sheet.addEventListener('close', () => {
  open = null;
  document.body.append($('#toast'));
  sheet.innerHTML = '';
});
sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });

// Lists redraw when data changes underneath; forms are left alone so typing is never lost.
let dragging = false;
function refreshSheet() {
  if (!open || dragging) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && sheet.contains(document.activeElement);
  if (typing) return;
  if (open.name === 'stores' && $('#describe textarea')?.value) return;
  if (!['restock', 'stores', 'catalog', 'menu'].includes(open.name) && !(open.name === 'sync' && room)) return;
  if (open.name === 'catalog') open.args.q = $('#catq').value;
  const el = $('#toast');
  const inside = el.parentElement === sheet;
  if (inside) document.body.append(el);
  const top = sheet.scrollTop;
  const side = $('.picks', sheet)?.scrollLeft;
  sheet.innerHTML = SHEETS[open.name](open.args);
  if (inside) sheet.append(el);
  sheet.scrollTop = top;
  if (side) $('.picks', sheet).scrollLeft = side;
}

function saveEdit() {
  const form = $('#edit');
  const { id } = form.dataset;
  const was = db.recs[id].f;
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
  return core.editItem(db, id, f);
}

/* ---------- taps ---------- */

const ACT = {
  tab: (d) => { ui.tab = d.tab; if (ui.tab !== 'all') ui.target = ui.tab; ui.doneOpen = false; saveUi(); keepAwake(); render(); showHits(); scrollTo(0, 0); },
  target: (d) => { ui.target = d.store; saveUi(); render(); showHits(); },
  shop: () => {
    ui.shop = !ui.shop; ui.doneOpen = false; saveUi(); keepAwake(true); render(); scrollTo(0, 0);
    const slug = ui.tab;
    const done = core.grouped(db, slug).done.length;
    if (!ui.shop && done) toast(`${done} checked item${done > 1 ? 's' : ''} still on the list`, 'Clear', () => ACT.clear({ store: slug }));
  },
  wake: () => { ui.wake = !ui.wake; saveUi(); keepAwake(true); render(); },
  tick: (d) => {
    const r = db.recs[d.id].f;
    const undo = core.setDone(db, d.id, !r.done);
    undoable(undo, `${r.name} ${r.done ? 'is back on the list' : 'checked off'}`);
  },
  clear: (d) => {
    const { count, undo } = core.clearChecked(db, d.store || null);
    if (count) undoable(undo, `Cleared ${count} and saved the date`);
  },
  usual: (d) => {
    const r = db.recs[d.id].f;
    const quiet = d.quiet;
    if (open?.name === 'edit') close();
    if (r.on && !r.done) undoable(core.removeFromList(db, [d.id]), quiet ? '' : `Took ${r.name} off the list`);
    else if (quiet) { core.addItem(db, core.storeOf(d.id), { name: r.name }); changed(); }
    else addEntries(core.storeOf(d.id), [{ name: r.name }]);
  },
  hit: (d) => {
    const e = core.parseEntry($('#q').value);
    $('#q').value = '';
    showHits();
    addEntries(target(), [{ name: d.name, qty: e.qty, note: e.note }]);
    $('#q').focus();
  },
  sheet: (d) => show(d.sheet, { ...(d.id && { id: d.id }), ...(d.back && { back: d.back }), ...(d.sheet === 'stores' && open?.name === 'zone' && { slug: core.storeOf(open.args.id) }), ...(d.sheet === 'catalog' && open?.name === 'edit' && { slug: core.storeOf(open.args.id) }) }),
  close,
  step: (d, el) => { const o = $('output', el.parentElement); o.textContent = Math.max(1, Math.min(99, +o.textContent + +d.by)); },
  move: (d) => {
    const saved = saveEdit();
    const { name } = db.recs[saved.id].f;
    const m = core.moveItem(db, saved.id, d.store);
    close();
    undoable([...m.undo, ...saved.undo], `Moved ${name} to ${storeBy(d.store).name}`);
  },
  unlist: (d) => { const { name } = db.recs[d.id].f; close(); undoable(core.removeFromList(db, [d.id]), `Took ${name} off the list`); },
  del: (d) => { const { name } = db.recs[d.id].f; const { back } = open.args; const undo = core.deleteRecord(db, d.id); if (back) show(back, { slug: core.storeOf(d.id) }); else close(); undoable(undo, `Deleted ${name}`); },
  catstore: (d) => show('catalog', { slug: d.store, q: $('#catq').value }),
  zstore: (d) => show('stores', { slug: d.store }),
  bump: (d) => {
    const slug = core.storeOf(d.id);
    const ids = core.zones(db, slug).map((z) => z.id);
    const i = ids.indexOf(d.id);
    ids.splice(i + +d.by, 0, ids.splice(i, 1)[0]);
    core.orderZones(db, slug, ids);
    changed();
    $(`.mv[data-id="${CSS.escape(d.id)}"][data-by="${d.by}"]`, sheet)?.focus({ preventScroll: true });
  },
  delzone: (d) => { const { name } = db.recs[d.id].f; const undo = core.deleteRecord(db, d.id); show('stores', { slug: core.storeOf(d.id) }); undoable(undo, `Deleted ${name}`); },
  color: (d) => { const slug = $('.zones').dataset.store; core.commit(db, [[`s:${slug}`, { color: d.color }]]); changed(); },
  delstore: (d) => { const { name } = storeBy(d.store); const undo = core.deleteRecord(db, `s:${d.store}`); show('stores'); undoable(undo, `Deleted ${name} and its list`); },
  share: async () => {
    const url = `${location.origin}${location.pathname}#list=${await core.encodeShare(core.shareRecords(db))}`;
    send({ title: 'Grocery list', url }, 'List link copied');
  },
  invite: () => send({ title: 'Grocery list', text: `Join our grocery list. Household code: ${room.code}`, url: `${location.origin}${location.pathname}?room=${room.code}` }, 'Invite copied'),
  copylink: async () => { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copying is blocked. Copy the address from the address bar.'); } },
  domerge: () => { const ids = core.mergeInto(db, open.args.recs); close(); changed(); toast(ids.length ? 'Merged' : 'Already up to date'); },
  restore: () => { const undo = core.restore(db, open.args.recs); close(); undoable(undo, 'Backup restored'); },
  export: async () => {
    const file = new File([core.backupJson(db)], `groceries-${core.localDay(Date.now())}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('Backup saved');
  },
  leave: () => { room = null; store(KEY.room, null); ui.skipRoom = new URLSearchParams(location.search).get('room'); saveUi(); restartSync(); show('sync'); toast('This phone keeps its copy but no longer syncs'); },
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) ACT[el.dataset.act]({ ...el.dataset }, el);
});
document.addEventListener('toggle', (e) => { if (e.target.matches?.('.done')) ui.doneOpen = e.target.open; }, true);

async function send(data, copied) {
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText([data.text, data.url].filter(Boolean).join('\n')); toast(copied); } catch { toast('Could not share from this browser'); }
}

const SUBMIT = {
  edit: () => {
    const { back } = open.args;
    const r = saveEdit();
    if (back) show(back, { slug: core.storeOf(r.id) }); else close();
    undoable(r.undo, r.undo.length ? (r.merged ? `Merged with ${db.recs[r.id].f.name}` : 'Saved') : '');
  },
  zone: (form) => {
    const { id } = form.dataset;
    const undo = core.commit(db, [[id, { name: form.elements.name.value.trim(), kw: form.elements.kw.value.trim() }]]);
    show('stores', { slug: core.storeOf(id) });
    undoable(undo, undo.length ? 'Saved' : '');
  },
  addzone: (form) => { const slug = $('.zones').dataset.store; const undo = core.addZone(db, slug, form.elements.name.value); if (undo.length) { show('stores', { slug }); undoable(undo, 'Zone added at the end'); } },
  addstore: (form) => { const r = core.addStore(db, form.elements.name.value); if (r) { show('stores', { slug: r.slug }); undoable(r.undo, r.undo.length ? 'Store added. Now describe the walk' : 'You already have that store'); } },
  renamestore: (form) => { const slug = $('.zones').dataset.store; const name = form.elements.name.value.trim(); if (name) { document.activeElement.blur(); undoable(core.commit(db, [[`s:${slug}`, { name }]]), 'Renamed'); } },
  describe: (form) => {
    const slug = $('.zones').dataset.store;
    const r = core.describeLayout(db, slug, form.elements.text.value);
    if (!r) return;
    show('stores', { slug });
    undoable(r.undo, `Order updated${r.created ? `, ${r.created} new zone${r.created > 1 ? 's' : ''}` : ''}${r.leftover ? `, ${r.leftover} left at the end` : ''}`);
  },
  paste: async (form) => {
    const text = form.elements.text.value;
    const code = core.shareCodeIn(text);
    if (code) { openShared(code); return; }
    const list = pasted(text, form.elements.checked?.checked);
    const undo = [];
    for (const e of list) undo.unshift(...core.addItem(db, e.store, e).undo);
    close();
    undoable(undo, `Added ${list.length} item${list.length === 1 ? '' : 's'}`);
  },
  create: async (form) => {
    const r = { code: core.newCode(), pass: form.elements.pass.value.trim() };
    joinRoom(r);
  },
  join: async (form) => {
    const code = core.cleanCode(form.elements.code.value);
    const pass = form.elements.pass.value.trim();
    if (code.length < 6) { show('sync', { code, err: 'Enter the 8-character code from the other phone.' }); return; }
    const nice = code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
    show('sync', { code: nice, busy: true });
    let err = '';
    try {
      const { roomExists } = await import('./sync.js');
      if (await roomExists(config, await core.roomId(code, pass))) { joinRoom({ code: nice, pass }); return; }
      err = 'No household found. Check the code and passcode, and that the first phone shows "On".';
    } catch { err = 'Could not reach the server. Check your signal and try again.'; }
    if (open?.name === 'sync') show('sync', { code: nice, err });
  },
};
document.addEventListener('submit', (e) => {
  if (e.target.id === 'add') return;
  e.preventDefault();
  SUBMIT[e.target.id]?.(e.target);
});

const pasted = (text, withChecked) => core.parseList(text, allStores(), target()).filter((e) => withChecked || !e.checked);
function pasteInfo() {
  const form = $('#paste');
  const text = form.elements.text.value;
  const btn = $('.btn', form);
  const was = form.elements.checked?.checked;
  if (core.shareCodeIn(text)) { $('#pasteinfo').innerHTML = ''; btn.disabled = false; btn.textContent = 'Open list link'; return; }
  const all = core.parseList(text, allStores(), target());
  const ticked = all.filter((e) => e.checked).length;
  const list = pasted(text, was);
  $('#pasteinfo').innerHTML = `${ticked ? `<label class="switch lab">Also add ${ticked} checked-off line${ticked > 1 ? 's' : ''}<input type="checkbox" name="checked" ${was ? 'checked' : ''}></label>` : ''}${allStores().map((s) => { const l = list.filter((e) => e.store === s.slug); return l.length ? `<p class="hint"><b>${esc(s.name)} (${l.length}):</b> ${esc(l.map((e) => e.name).join(', '))}</p>` : ''; }).join('')}`;
  btn.disabled = !list.length;
  btn.textContent = list.length ? `Add ${list.length} item${list.length > 1 ? 's' : ''}` : 'Add';
}
sheet.addEventListener('input', (e) => {
  if (e.target.id === 'catq') $('#catlist').innerHTML = catalogRows(open.args.slug || target(), e.target.value);
  else if (e.target.form?.id === 'paste') pasteInfo();
});
sheet.addEventListener('change', async (e) => {
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try { show('imported', { recs: core.parseBackup(await e.target.files[0].text()) }); } catch { toast("That file isn't a grocery backup"); e.target.value = ''; }
});

/* ---------- drag zones ---------- */

sheet.addEventListener('pointerdown', (e) => {
  if (!e.target.matches('.grip')) return;
  e.preventDefault();
  const grip = e.target;
  const li = grip.parentElement;
  const list = li.parentElement;
  const before = [...list.children].map((x) => x.dataset.id).join();
  let y = e.clientY;
  dragging = true;
  li.classList.add('drag');
  grip.setPointerCapture(e.pointerId);
  const place = () => {
    const over = [...list.children].find((x) => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (over !== li && over !== li.nextElementSibling) { list.insertBefore(li, over || null); if (!grip.hasPointerCapture(e.pointerId)) grip.setPointerCapture(e.pointerId); }
  };
  const loop = () => {
    if (!dragging) return;
    const box = sheet.getBoundingClientRect();
    if (y < box.top + 110) sheet.scrollTop -= 7; else if (y > Math.min(box.bottom, innerHeight) - 70) sheet.scrollTop += 7;
    place();
    requestAnimationFrame(loop);
  };
  const move = (ev) => { if (ev.pointerId === e.pointerId) y = ev.clientY; };
  const end = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    if (ev.type === 'pointerup') { y = ev.clientY; place(); }
    dragging = false;
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    document.removeEventListener('pointercancel', end);
    li.classList.remove('drag');
    const ids = [...list.children].map((x) => x.dataset.id);
    if (ids.join() !== before) undoable(core.orderZones(db, list.dataset.store, ids), 'Order updated');
    else refreshSheet();
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  requestAnimationFrame(loop);
});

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
function setStatus(state, detail = '') {
  if (status.state === state && status.detail === detail) return;
  status = { state, detail };
  $('#dot').className = { live: 'live', sending: 'live', connecting: 'wait', offline: 'wait', error: 'error' }[state] || '';
  clearTimeout(noteTimer);
  const text = state === 'offline' ? 'Offline. Changes are saved and will sync later' : state === 'error' ? `Not syncing. ${detail}` : '';
  if (text) noteTimer = setTimeout(() => { $('#note').textContent = text; $('#note').hidden = false; }, 1500);
  else $('#note').hidden = true;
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
  show('sync');
}
async function findConfig() {
  if (config) return;
  try {
    const res = await fetch('/__/firebase/init.json');
    const found = res.ok && await res.json();
    if (found?.projectId) { config = found; store(KEY.fb, found); }
  } catch { /* not on Firebase Hosting, or offline on first run */ }
}

/* ---------- start ---------- */

async function openShared(code) {
  try { show('merge', { recs: await core.decodeShare(code) }); } catch { toast("That list link is damaged or incomplete. Ask for it again."); }
}
async function openLink() {
  const code = core.shareCodeIn(location.hash);
  if (code) { await openShared(code); }
}
sheet.addEventListener('close', () => { if (location.hash) history.replaceState(null, '', location.pathname + location.search); });
addEventListener('hashchange', openLink);
addEventListener('storage', (e) => {
  if (e.key === KEY.db && e.newValue && core.mergeInto(db, core.cleanRecs(load(KEY.db)?.recs)).length) { render(); refreshSheet(); }
});

render();
persist();
keepAwake();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
openLink();
await findConfig();
restartSync();
const invited = new URLSearchParams(location.search).get('room');
if (config && invited && !room && !open && ui.skipRoom !== invited) show('sync', { code: invited });
