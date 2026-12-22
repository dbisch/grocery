// Moves new items from Alexa's list to the shared list, then checks them off in Alexa.
//
// The order is what keeps it safe: save to the shared list, note that we did, then check off. If anything
// fails on the way, the item is still on Alexa's list, and the note stops the retry from adding it twice.
import { join } from 'node:path';
import * as core from '../public/core.js';
import { readJson, writeJson } from './files.js';
import { addSpoken, watch } from './lists.js';

const DAY = 86400000;
const names = (db) => core.stores(db).map(({ slug, name }) => ({ slug, name }));

export function makeSync({ alexa, room, data, log = () => {}, onAdded = () => {} }) {
  const file = join(data, 'state.json');
  // moved: item id -> version already on the shared list. skip: left alone at setup. mine: checked off by us.
  const state = { moved: {}, skip: {}, mine: {}, stores: null, storesAt: 0, ...readJson(file) };
  const save = () => writeJson(file, state);

  async function watched() {
    if (!state.stores || Date.now() - state.storesAt > DAY) {
      state.stores = names((await room.read()).db);
      state.storesAt = Date.now();
      save();
    }
    return watch(await alexa.lists(), state.stores);
  }

  async function pass() {
    const lists = [];
    for (const list of await watched()) lists.push({ list, items: await alexa.items(list.id) });
    const open = lists.flatMap(({ list, items }) => items.filter((i) => !i.done && !state.skip[i.id]).map((item) => ({ list, item })));

    const fresh = open.filter(({ item }) => state.moved[item.id] !== item.version);
    if (fresh.length) {
      const { db, result } = await room.update((d) => fresh.map(({ list, item }) => addSpoken(d, item.name, { store: list.store, qty: item.qty })));
      for (const { item } of fresh) state.moved[item.id] = item.version;
      state.stores = names(db);
      state.storesAt = Date.now();
      save();
      for (const r of result) if (r) { log(r.status === 'added' ? `${r.name} went to ${r.shop}` : `${r.name} is already on the ${r.shop} list`); onAdded(r); }
    }

    let failed = null;
    for (const { list, item } of open) {
      try { await alexa.check(list.id, item); state.mine[item.id] = Date.now(); } catch (e) { failed = e; }
    }
    // Forget items Alexa no longer has open, and don't let years of checked-off items fill its list.
    const there = new Map(lists.flatMap(({ items }) => items.map((i) => [i.id, i])));
    for (const seen of [state.moved, state.skip]) for (const id of Object.keys(seen)) if (!there.has(id) || there.get(id).done) delete seen[id];
    for (const { list, items } of lists) {
      if (items.length < 80) continue;
      const old = items.filter((i) => i.done && state.mine[i.id]).sort((a, b) => state.mine[a.id] - state.mine[b.id]).slice(0, items.length - 40);
      for (const i of old) { try { await alexa.remove(list.id, i); delete state.mine[i.id]; } catch { break; } }
    }
    for (const [id, at] of Object.entries(state.mine)) if (!there.has(id) && Date.now() - at > 30 * DAY) delete state.mine[id];
    save();
    if (failed) throw new Error(`Alexa wouldn't check something off (${failed.message}). It's on your list, and I'll try again.`);
    return fresh.length;
  }

  return {
    pass,
    watched,
    // Items already on Alexa's list the first time. `leave` keeps them out of the shared list for good.
    async waiting() {
      const out = [];
      for (const l of await watched()) for (const i of await alexa.items(l.id)) if (!i.done && !state.skip[i.id]) out.push(i);
      return out;
    },
    leave(items) { for (const i of items) state.skip[i.id] = 1; save(); },
  };
}

// Keeps going forever: right away when Alexa says something changed, and every few minutes regardless.
export function keepGoing({ pass, live, log, every = 5 * 60000, settle = 1500 }) {
  let timer = null;
  let busy = false;
  let again = false;
  let fails = 0;
  let stopped = false;
  let last = Date.now();
  const at = (ms) => { clearTimeout(timer); if (!stopped) timer = setTimeout(go, ms); };
  async function go() {
    if (busy) { again = true; return; }
    busy = true;
    again = false;
    try { await pass(); if (fails) log('Working again'); fails = 0; } catch (e) { if (!fails++) log(`Trying again soon: ${e.message}`); }
    busy = false;
    at(again ? settle : fails ? Math.min(every, 15000 * 2 ** fails) : live() ? every : Math.min(every, 60000));
  }
  // Timers stop while the computer sleeps, so a big gap means it just woke up.
  const pulse = setInterval(() => { if (Date.now() - last > 90000) at(5000); last = Date.now(); }, 20000);
  at(0);
  return { nudge: () => { if (busy) again = true; else at(settle); }, stop: () => { stopped = true; clearTimeout(timer); clearInterval(pulse); } };
}
