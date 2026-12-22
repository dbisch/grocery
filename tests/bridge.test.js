// The Alexa bridge's decisions, with a pretend Alexa and a pretend shared list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as core from '../public/core.js';
import { addSpoken, hear, pickStore, watch } from '../bridge/lists.js';
import { keepGoing, makeSync } from '../bridge/sync.js';

const STORES = core.stores(core.newDb());
const short = (text) => { const e = hear(text, STORES); return [e.name, e.qty, e.note, e.store]; };
const onList = (db, store) => core.items(db, store).filter((i) => i.on && !i.done).map((i) => (i.qty > 1 ? `${i.name} x${i.qty}` : i.name)).sort();

test('spoken words become a name, an amount and sometimes a store', () => {
  assert.deepEqual(short('milk'), ['Milk', null, null, null]);
  assert.deepEqual(short('two avocados'), ['Avocados', 2, null, null]);
  assert.deepEqual(short('a couple of lemons'), ['Lemons', 2, null, null]);
  assert.deepEqual(short('a gallon of milk'), ['Milk', null, '1 gallon', null]);
  assert.deepEqual(short('dozen eggs'), ['Eggs', null, '1 dozen', null]);
  assert.deepEqual(short('eggs from costco'), ['Eggs', null, null, 'costco']);
  assert.deepEqual(short('two chickens from Costco'), ['Chickens', 2, null, 'costco']);
  assert.deepEqual(short('some bread'), ['Bread', null, null, null]);
  assert.deepEqual(short('an onion'), ['Onion', null, null, null]);
});
test('things that only look like amounts are left alone', () => {
  for (const [said, name] of [['seven up', 'Seven up'], ['three musketeers', 'Three musketeers'], ['two percent milk', '2% milk'], ['2 percent milk', '2% milk'], ['cream of mushroom soup', 'Cream of mushroom soup'], ['three bean salad', 'Three bean salad'], ['half and half', 'Half and half'], ['a1 sauce', 'A1 sauce']]) {
    assert.deepEqual(short(said), [name, null, null, null], said);
  }
});
test('each item goes to the store that makes sense', () => {
  const db = core.newDb();
  assert.equal(pickStore(db, 'dragon fruit'), 'wegmans', 'new things go to the first store');
  core.addItem(db, 'costco', { name: 'Dog beds' });
  core.removeFromList(db, ['i:costco:dog-bed']);
  assert.equal(pickStore(db, 'dog bed'), 'costco', 'only Costco knows it');
  for (const s of ['wegmans', 'costco']) core.addItem(db, s, { name: 'Salsa' });
  core.setDone(db, 'i:costco:salsa', true); core.clearChecked(db, 'costco');
  assert.equal(pickStore(db, 'salsa'), 'wegmans', 'already waiting on that list');
  core.removeFromList(db, ['i:wegmans:salsa']);
  assert.equal(pickStore(db, 'salsa'), 'costco', 'only ever bought there');
});
test('asking twice does not double it, but saying an amount counts', () => {
  const db = core.newDb();
  assert.equal(addSpoken(db, 'milk').status, 'added');
  assert.equal(addSpoken(db, 'Milk').status, 'already');
  assert.deepEqual(onList(db, 'wegmans'), ['Milk']);
  addSpoken(db, 'two milks');
  assert.deepEqual(onList(db, 'wegmans'), ['Milk x2']);
  addSpoken(db, 'milk');
  assert.deepEqual(onList(db, 'wegmans'), ['Milk x2']);
  core.setDone(db, 'i:wegmans:milk', true);
  assert.equal(addSpoken(db, 'milk').status, 'added', 'already in the cart, so this is a new request');
  assert.equal(addSpoken(db, '  '), null);
  assert.equal(addSpoken(db, 'grapes', { store: 'costco', qty: 3 }).shop, 'Costco');
  assert.ok(onList(db, 'costco').includes('Grapes x3'));
});
test('watches the shopping list and lists named after a store, nothing else', () => {
  const lists = [{ id: 1, type: 'SHOP', name: '' }, { id: 2, type: 'TODO', name: '' }, { id: 3, type: 'CUSTOM', name: 'Costco' }, { id: 4, type: 'CUSTOM', name: 'wegmans shopping list' },
    { id: 5, type: 'CUSTOM', name: 'Party ideas' }, { id: 6, type: 'SHOP', name: 'Christmas' }, { id: 7, type: 'TODO', name: 'Costco' }];
  assert.deepEqual(watch(lists, STORES).map((l) => [l.id, l.store]), [[1, null], [3, 'costco'], [4, 'wegmans']]);
  assert.equal(watch([{ id: 1, type: 'SHOP', name: 'Shopping List' }], STORES).length, 1);
});

// A pretend Alexa list and a pretend shared list that can be told to fail.
function world() {
  const w = { db: core.newDb(), list: [], calls: [], fail: {}, data: mkdtempSync(join(tmpdir(), 'bridge-')), added: [] };
  const boom = (k) => { if (w.fail[k] > 0) { w.fail[k]--; throw new Error(`${k} failed`); } };
  w.alexa = {
    lists: async () => { boom('lists'); return [{ id: 'L', type: 'SHOP', name: '' }]; },
    items: async () => w.list.map((i) => ({ ...i })),
    check: async (l, i) => { boom('check'); const it = w.list.find((x) => x.id === i.id); assert.equal(it.version, i.version); it.done = true; it.version++; },
    remove: async (l, i) => { w.list = w.list.filter((x) => x.id !== i.id); },
  };
  w.room = { read: async () => ({ db: w.db }), update: async (fn) => { boom('update'); const result = fn(w.db); return { db: w.db, result }; } };
  w.say = (name, id = `n${w.list.length}`) => w.list.push({ id, name, version: 1, done: false, qty: null });
  w.sync = () => makeSync({ alexa: w.alexa, room: w.room, data: w.data, onAdded: (r) => w.added.push(r.name) });
  return w;
}
test('moves items across and checks them off', async () => {
  const w = world();
  const s = w.sync();
  w.say('milk'); w.say('two avocados');
  await s.pass();
  assert.deepEqual(onList(w.db, 'wegmans'), ['Avocados x2', 'Milk']);
  assert.ok(w.list.every((i) => i.done));
  await s.pass();
  assert.deepEqual(w.added, ['Milk', 'Avocados']);
});
test('a failed check-off is retried without adding the item again, even after a restart', async () => {
  const w = world();
  w.say('two avocados');
  w.fail.check = 2;
  await assert.rejects(w.sync().pass(), /try again/);
  core.removeFromList(w.db, ['i:wegmans:avocado']); // someone takes it off on their phone meanwhile
  await assert.rejects(w.sync().pass());
  await w.sync().pass();
  assert.deepEqual(onList(w.db, 'wegmans'), []);
  assert.deepEqual(w.added, ['Avocados']);
  assert.ok(w.list[0].done);
});
test('if the shared list is down, nothing is checked off and nothing is lost', async () => {
  const w = world();
  const s = w.sync();
  w.say('milk');
  w.fail.update = 1;
  await assert.rejects(s.pass());
  assert.equal(w.list[0].done, false);
  await s.pass();
  assert.deepEqual(onList(w.db, 'wegmans'), ['Milk']);
});
test('asking again next week adds it again, whether or not Alexa reuses the entry', async () => {
  const w = world();
  const s = w.sync();
  w.say('milk');
  await s.pass(); await s.pass();
  core.setDone(w.db, 'i:wegmans:milk', true); core.clearChecked(w.db);
  w.list[0].done = false; w.list[0].version++;
  await s.pass();
  assert.deepEqual(onList(w.db, 'wegmans'), ['Milk']);
  assert.ok(w.list[0].done);
});
test('a Costco list made in Alexa later on is picked up by itself', async () => {
  const w = world();
  const s = w.sync();
  w.say('milk');
  await s.pass();
  const shop = w.alexa.lists;
  w.alexa.lists = async () => [...await shop(), { id: 'C', type: 'CUSTOM', name: 'Costco' }];
  const items = w.alexa.items;
  w.alexa.items = async (id) => (id === 'C' ? w.list.filter((i) => i.costco) : (await items()).filter((i) => !i.costco));
  w.say('milk'); w.list.at(-1).costco = true; // known at Wegmans, but said for the Costco list
  w.say('rotisserie chicken'); w.list.at(-1).costco = true;
  await s.pass();
  assert.deepEqual(onList(w.db, 'costco'), ['Milk', 'Rotisserie chicken']);
  assert.deepEqual(onList(w.db, 'wegmans'), ['Milk']);
});
test('items left alone at setup stay alone', async () => {
  const w = world();
  w.say('old thing');
  const s = w.sync();
  s.leave(await s.waiting());
  w.say('milk');
  await w.sync().pass();
  assert.deepEqual(onList(w.db, 'wegmans'), ['Milk']);
  assert.equal(w.list[0].done, false);
});
test("clears out old check-offs before they crowd Alexa's list, but only its own", async () => {
  const w = world();
  const s = w.sync();
  w.say('mine to keep', 'keep'); w.list[0].done = true;
  for (let i = 0; i < 90; i++) w.say(`thing number ${i}`, `t${i}`);
  await s.pass(); await s.pass();
  assert.ok(w.list.length <= 41 && w.list.length >= 30, String(w.list.length));
  assert.ok(w.list.some((i) => i.id === 'keep'));
});
test('the loop reacts to a change, survives failures and says so once', async () => {
  let runs = 0;
  let broken = true;
  const said = [];
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const loop = keepGoing({ pass: async () => { runs++; if (broken) throw new Error('no network'); }, live: () => true, log: (t) => said.push(t), every: 40, settle: 5 });
  await wait(130);
  broken = false;
  await wait(100);
  loop.nudge(); loop.nudge();
  await wait(30);
  loop.stop();
  const at = runs;
  await wait(100);
  assert.equal(runs, at, 'stopped');
  assert.ok(at >= 4);
  assert.deepEqual(said, ['Trying again soon: no network', 'Working again']);
});
