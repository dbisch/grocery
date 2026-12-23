import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as c from '../public/core.js';

const f = (db, store, name) => db.recs[c.itemId(store, name)]?.f;
const zoneName = (db, store, name) => {
  const zs = c.zones(db, store);
  const it = c.items(db, store).find((i) => i.id === c.itemId(store, name)) || { name };
  return zs.find((z) => z.id === c.zoneOf(zs, it))?.name ?? null;
};
const clone = (db) => structuredClone(db);

test('seeded routes are in the exact walking order', () => {
  const db = c.newDb();
  assert.deepEqual(c.zones(db, 'wegmans').map((z) => z.name), ['Bakery & Breads', 'Deli', 'Raw Meat', 'Produce',
    'Refrigerated Dips & Cultured Dairy', 'Frozen', 'International / Mexican & Rice', 'Refrigerated Drinks & Fruit Bars',
    'Crackers & Cookies', 'Dressings, Condiments & Broth', 'Milk & Eggs', 'Pasta', 'Chips & Pretzels', 'Coffee & Cereal',
    'Peanut Butter, Baking & Seasonings', 'Paper Goods & Cleaning']);
  assert.deepEqual(c.zones(db, 'costco').map((z) => z.name), ['Electronics', 'Center Aisles & Kitchen', 'Chips', 'Cheese',
    'Produce', 'Water & Beverages', 'Frozen & Fridge', 'General Pantry & Dry Food', 'Snacks']);
});

test('every usual lands in the requested zone', () => {
  const db = c.newDb();
  const want = {
    wegmans: { Bread: 'Bakery & Breads', 'Deli meat': 'Deli', 'Ground turkey': 'Raw Meat', Vegetables: 'Produce', Fruit: 'Produce',
      Hummus: 'Refrigerated Dips & Cultured Dairy', 'Cream cheese': 'Refrigerated Dips & Cultured Dairy', 'Sour cream': 'Refrigerated Dips & Cultured Dairy', Yogurt: 'Refrigerated Dips & Cultured Dairy',
      'Fancy smoothies': 'Refrigerated Drinks & Fruit Bars', 'Solely bars': 'Refrigerated Drinks & Fruit Bars', Crackers: 'Crackers & Cookies', Cookies: 'Crackers & Cookies',
      'Salad dressing': 'Dressings, Condiments & Broth', Condiments: 'Dressings, Condiments & Broth', Broth: 'Dressings, Condiments & Broth',
      Milk: 'Milk & Eggs', Eggs: 'Milk & Eggs', Pasta: 'Pasta', Chips: 'Chips & Pretzels', Pretzels: 'Chips & Pretzels', Cereal: 'Coffee & Cereal',
      'Peanut butter': 'Peanut Butter, Baking & Seasonings', 'Baking staples': 'Peanut Butter, Baking & Seasonings', Seasonings: 'Peanut Butter, Baking & Seasonings',
      'Toilet paper': 'Paper Goods & Cleaning', 'Paper towels': 'Paper Goods & Cleaning', 'Cleaning supplies': 'Paper Goods & Cleaning' },
    costco: { Chips: 'Chips', Cheese: 'Cheese', Vegetables: 'Produce', Water: 'Water & Beverages', 'Whole bean coffee': 'General Pantry & Dry Food',
      Butter: 'Frozen & Fridge', Walnuts: 'Snacks', Snacks: 'Snacks' },
  };
  for (const [s, m] of Object.entries(want)) {
    assert.equal(c.usuals(db, s).length, Object.keys(m).length);
    for (const [n, z] of Object.entries(m)) assert.equal(zoneName(db, s, n), z, `${s}: ${n}`);
  }
});

test('everyday items sort themselves', () => {
  const db = c.newDb();
  const w = { 'Ham and cheese': 'Deli', Beef: 'Raw Meat', Bacon: 'Raw Meat', Turkey: 'Raw Meat', Potatoes: 'Produce', Bananas: 'Produce', Salad: 'Produce', Pepper: 'Produce',
    'Chocolate cereal': 'Coffee & Cereal', Rice: 'International / Mexican & Rice', 'Taco shells': 'International / Mexican & Rice', Beans: 'International / Mexican & Rice',
    'Fancy chicken fingers': 'Frozen', 'Pretzel sticks': 'Chips & Pretzels', 'Pumpkin for dogs': 'Peanut Butter, Baking & Seasonings', 'Firehook crackers big': 'Crackers & Cookies',
    'Kids yogurt': 'Refrigerated Dips & Cultured Dairy', 'Ricotta cheese': 'Refrigerated Dips & Cultured Dairy', 'Ziti noodles': 'Pasta', "Sam's bread": 'Bakery & Breads',
    'Frozen vegetables': 'Frozen', 'Chicken broth': 'Dressings, Condiments & Broth', 'Potato chips': 'Chips & Pretzels', 'Black pepper': 'Peanut Butter, Baking & Seasonings' };
  for (const [n, z] of Object.entries(w)) assert.equal(zoneName(db, 'wegmans', n), z, n);
  const k = { Eggs: 'Frozen & Fridge', 'Apple sauce': 'General Pantry & Dry Food', 'Pretzel crisps': 'Chips', 'Solely bars': 'Snacks', Bananas: 'Produce',
    'Greek yogurt': 'Frozen & Fridge', 'Cheese sticks': 'Cheese', Milk: 'Frozen & Fridge', 'Paper towels': 'Center Aisles & Kitchen' };
  for (const [n, z] of Object.entries(k)) assert.equal(zoneName(db, 'costco', n), z, n);
  assert.equal(zoneName(db, 'wegmans', 'Zorbnax'), null);
});

test('parseEntry understands quantities, notes and checkbox junk', () => {
  const p = (s) => { const { name, qty, note } = c.parseEntry(s); return [name, qty, note]; };
  assert.deepEqual(p('milk x2'), ['Milk', 2, null]);
  assert.deepEqual(p('2 avocados'), ['Avocados', 2, null]);
  assert.deepEqual(p('3x eggs'), ['Eggs', 3, null]);
  assert.deepEqual(p('2% milk'), ['2% milk', null, null]);
  assert.deepEqual(p('7 up'), ['7 up', null, null]);
  assert.deepEqual(p('5 lb potatoes'), ['Potatoes', null, '5 lb']);
  assert.deepEqual(p('1/2 lb of ham'), ['Ham', null, '1/2 lb']);
  assert.deepEqual(p('- [ ] Potatoes - for chowder this week'), ['Potatoes', null, 'for chowder this week']);
  assert.deepEqual(p('- [  rice'), ['Rice', null, null]);
  assert.deepEqual(p('- [ ] Taco shells (Sam’s) '), ['Taco shells', null, 'Sam’s']);
  assert.deepEqual(p('Milk?'), ['Milk', null, 'maybe']);
  assert.deepEqual(p('-Butter'), ['Butter', null, null]);
  assert.deepEqual(p('Half-and-half'), ['Half-and-half', null, null]);
  assert.equal(c.parseEntry('- [x] Beans').checked, true);
  assert.equal(c.parseEntry('- [ ] Beans').checked, false);
});

test('parseList switches store on a heading line', () => {
  const list = c.parseList('Wegmans\n- [ ] Beef\n- [x] Beans\n\nCostco\n- Eggs\n-\n- [ ] Milk?\nWegmans: soap, sponges (blue, big)', c.stores(c.newDb()), 'costco');
  assert.deepEqual(list.map((i) => [i.store, i.name, i.checked]), [['wegmans', 'Beef', false], ['wegmans', 'Beans', true], ['costco', 'Eggs', false],
    ['costco', 'Milk', false], ['wegmans', 'Soap', false], ['wegmans', 'Sponges', false]]);
});

test('duplicates bump quantity, per store', () => {
  const db = c.newDb();
  c.addItem(db, 'wegmans', { name: 'milk' });
  const r = c.addItem(db, 'wegmans', { name: 'Milk ' });
  assert.equal(r.status, 'bumped');
  assert.equal(r.qty, 2);
  c.addItem(db, 'costco', { name: 'Milk' });
  assert.equal(f(db, 'costco', 'milk').qty, 1);
  assert.equal(c.itemId('w', 'Cookies'), c.itemId('w', 'cookie'));
  assert.equal(c.itemId('w', 'Strawberries'), c.itemId('w', 'strawberry'));
  assert.equal(c.itemId('w', 'tomatoes'), c.itemId('w', 'Tomato'));
  c.commit(db, r.undo);
  assert.equal(f(db, 'wegmans', 'milk').qty, 1);
});

test('re-adding a checked item puts it back on the list', () => {
  const db = c.newDb();
  const { id } = c.addItem(db, 'wegmans', { name: 'Milk', qty: 3 });
  c.setDone(db, id, true);
  assert.equal(c.addItem(db, 'wegmans', { name: 'milk' }).status, 'added');
  assert.equal(db.recs[id].f.done, null);
  assert.equal(db.recs[id].f.qty, 1);
});

test('clear checked records the date, floats usuals, and undoes', () => {
  const db = c.newDb();
  const { id } = c.addItem(db, 'wegmans', { name: 'Pasta' });
  c.setDone(db, id, true, new Date(2026, 11, 20, 12).getTime());
  const { count, undo } = c.clearChecked(db, 'wegmans');
  assert.equal(count, 1);
  assert.equal(c.lastBought(db.recs[id].f), '2026-12-20');
  assert.equal(c.usuals(db, 'wegmans')[0].name, 'Pasta');
  c.commit(db, undo);
  assert.equal(c.lastBought(db.recs[id].f), null);
  assert.equal(db.recs[id].f.on, 1);
});

test('an item bought three times becomes a usual, unless you said no', () => {
  const db = c.newDb();
  const { id } = c.addItem(db, 'wegmans', { name: 'Kimchi' });
  for (const d of [1, 8, 15]) { c.addItem(db, 'wegmans', { name: 'Kimchi' }); c.setDone(db, id, true, new Date(2026, 5, d).getTime()); c.clearChecked(db, 'wegmans'); }
  assert.ok(c.usuals(db, 'wegmans').some((i) => i.id === id));
  c.commit(db, [[id, { usual: 0 }]]);
  assert.ok(!c.usuals(db, 'wegmans').some((i) => i.id === id));
});

test('offline edits to different fields both survive; merge order does not matter', () => {
  const a = c.newDb();
  const { id } = c.addItem(a, 'wegmans', { name: 'Milk' });
  const b = clone(a);
  c.setDone(a, id, true);
  c.commit(b, [[id, { qty: 4 }]]);
  const a2 = clone(a); const b2 = clone(b);
  c.mergeInto(a2, b.recs); c.mergeInto(b2, a.recs);
  assert.deepEqual(a2.recs, b2.recs);
  assert.ok(a2.recs[id].f.done); assert.equal(a2.recs[id].f.qty, 4);
  assert.deepEqual(c.mergeInto(a2, b.recs), []);
});

test('random concurrent edits converge on three devices', () => {
  const names = ['milk', 'eggs', 'kiwi', 'soap', 'rice'];
  const dev = [c.newDb(), c.newDb(), c.newDb()];
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  for (let i = 0; i < 1500; i++) {
    const d = dev[rnd(3)];
    const s = ['wegmans', 'costco'][rnd(2)];
    const id = c.itemId(s, names[rnd(5)]);
    const op = rnd(7);
    if (op < 2) c.addItem(d, s, { name: names[rnd(5)] });
    else if (op === 2 && d.recs[id]) c.setDone(d, id, rnd(2));
    else if (op === 3) c.clearChecked(d, s);
    else if (op === 4 && d.recs[id]?.f.name) c.moveItem(d, id, 'costco' === s ? 'wegmans' : 'costco');
    else if (op === 5 && d.recs[id]?.f.name) c.editItem(d, id, { name: names[rnd(5)] });
    else c.mergeInto(d, clone(dev[rnd(3)]).recs);
  }
  for (let k = 0; k < 2; k++) for (const x of dev) for (const y of dev) c.mergeInto(x, clone(y).recs);
  assert.deepEqual(dev[0].recs, dev[1].recs);
  assert.deepEqual(dev[1].recs, dev[2].recs);
});

test('move keeps quantity and note, merges with what is already there, and undoes', () => {
  const db = c.newDb();
  c.addItem(db, 'costco', { name: 'Eggs' });
  const { id } = c.addItem(db, 'wegmans', { name: 'Eggs', qty: 2, note: 'brown' });
  const { undo } = c.moveItem(db, id, 'costco');
  assert.equal(f(db, 'costco', 'eggs').qty, 3);
  assert.equal(f(db, 'costco', 'eggs').trip, 'brown');
  assert.ok(!f(db, 'wegmans', 'eggs').on);
  c.commit(db, undo);
  assert.equal(f(db, 'wegmans', 'eggs').qty, 2);
  assert.equal(f(db, 'costco', 'eggs').qty, 1);
});

test('renaming onto an existing item merges them', () => {
  const db = c.newDb();
  c.addItem(db, 'wegmans', { name: 'Milk' });
  const { id } = c.addItem(db, 'wegmans', { name: 'Mlik' });
  const r = c.editItem(db, id, { name: 'milk' });
  assert.ok(r.merged);
  assert.equal(f(db, 'wegmans', 'milk').qty, 2);
  assert.equal(c.items(db, 'wegmans').filter((i) => i.on).length, 1);
});

test('plain-language layout reorders, creates and keeps leftovers', () => {
  const db = c.newDb();
  const r = c.describeLayout(db, 'wegmans', 'Wegmans: Produce -> Deli -> Pet Food (kibble, leash) -> Milk -> Frozen');
  assert.deepEqual([r.created, r.matched, r.leftover], [1, 4, 12]);
  assert.deepEqual(c.zones(db, 'wegmans').slice(0, 6).map((z) => z.name), ['Produce', 'Deli', 'Pet Food', 'Milk & Eggs', 'Frozen', 'Bakery & Breads']);
  assert.equal(zoneName(db, 'wegmans', 'Kibble'), 'Pet Food');
  assert.equal(zoneName(db, 'wegmans', 'dog food'), 'Pet Food');
  c.commit(db, r.undo);
  assert.equal(c.zones(db, 'wegmans')[0].name, 'Bakery & Breads');
  assert.equal(c.zones(db, 'wegmans').length, 16);
  c.addStore(db, 'Target');
  c.describeLayout(db, 'target', '1. Produce\n2. Dairy (milk, eggs)\n3. Household');
  assert.deepEqual(c.zones(db, 'target').map((z) => z.name), ['Produce', 'Dairy', 'Household']);
  assert.equal(zoneName(db, 'target', 'sponges'), 'Household');
});

test('share link round-trips, is small, and re-opening it is a no-op', async () => {
  const db = c.newDb();
  for (let i = 0; i < 40; i++) c.addItem(db, i % 2 ? 'wegmans' : 'costco', { name: `Item number ${i}`, note: i % 5 ? null : 'a short note' });
  const code = await c.encodeShare(c.shareRecords(db));
  assert.ok(code.length < 4000, `link is ${code.length} chars`);
  const other = c.newDb();
  const recs = await c.decodeShare(c.shareCodeIn(`https://x.web.app/#list=${code}`));
  assert.equal(c.previewMerge(other, recs).added.length, 40);
  c.mergeInto(other, recs);
  assert.equal(c.items(other).filter((i) => i.on).length, 40);
  assert.deepEqual(c.mergeInto(other, recs), []);
  assert.equal(c.mergeInto(db, recs).length, 0);
});

test('share link carries check-offs and removals of seeded usuals', async () => {
  const a = c.newDb();
  const { id } = c.addItem(a, 'wegmans', { name: 'Milk' });
  const b = c.newDb();
  c.mergeInto(b, await c.decodeShare(await c.encodeShare(c.shareRecords(a))));
  c.setDone(b, id, true); c.clearChecked(b, 'wegmans');
  c.mergeInto(a, await c.decodeShare(await c.encodeShare(c.shareRecords(b))));
  assert.ok(!a.recs[id].f.on);
  assert.equal(c.buys(a.recs[id].f).length, 1);
});

test('backup restores exactly, and junk input is rejected', () => {
  const db = c.newDb();
  c.addItem(db, 'wegmans', { name: 'Milk' });
  const text = c.backupJson(db);
  c.deleteRecord(db, c.itemId('wegmans', 'milk'));
  c.addItem(db, 'costco', { name: 'Kayak' });
  c.restore(db, c.parseBackup(text));
  assert.ok(f(db, 'wegmans', 'milk').on);
  assert.ok(!c.items(db).some((i) => i.name === 'Kayak'));
  assert.throws(() => c.parseBackup('{"a":1}'));
  assert.deepEqual(c.cleanRecs({ 'i:w:x': { f: { name: { evil: 1 }, on: 1 }, t: { name: 5, on: 9e15 } }, 'bad/id': { f: { a: 1 }, t: { a: 1 } }, 'i:w:y': null }), {});
});

test('room ids ignore case and dashes but not the passcode', async () => {
  assert.equal(await c.roomId('ab2d-ef3g', ''), await c.roomId('AB2DEF3G'));
  assert.notEqual(await c.roomId('AB2D-EF3G', 'x'), await c.roomId('AB2D-EF3G', 'y'));
  assert.match(c.newCode(), /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
});

test('text is readable on every surface, light and dark', async () => {
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  const hex = (name, dark) => css.match(new RegExp(`--${name}: light-dark\\((#\\w+), ?(#\\w+)\\)`))[dark ? 2 : 1].replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3');
  const lum = (h) => [1, 3, 5].reduce((n, k, i) => { const v = parseInt(h.slice(k, k + 2), 16) / 255; return n + [0.2126, 0.7152, 0.0722][i] * (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const dark of [false, true]) for (const [text, on, need] of [['ink', 'page', 7], ['ink', 'card', 7], ['over', 'ink', 7], ['soft', 'card', 4.5], ['soft', 'page', 4.5], ['soft', 'fill', 4.5], ['grey', 'page', 3], ['bad', 'card', 4.5], ['ring', 'card', 2.3]]) {
    const r = ratio(hex(text, dark), hex(on, dark));
    assert.ok(r >= need, `${text} on ${on}, ${dark ? 'dark' : 'light'}: ${r.toFixed(2)}`);
  }
  for (const m of css.matchAll(/\[data-c=(\w+)\] \{ --a: light-dark\((#\w+), (#\w+)\)/g)) {
    for (const [dark, accent] of [[false, m[2]], [true, m[3]]]) for (const on of [hex('over', dark), hex('card', dark)]) assert.ok(ratio(accent, on) >= 4.5, `${m[1]}, ${dark ? 'dark' : 'light'}: ${ratio(accent, on).toFixed(2)}`);
  }
});
test('a new catalog entry stays off the list, finds its zone, and never overwrites one you have', () => {
  const db = c.newDb();
  const r = c.addToCatalog(db, 'wegmans', { name: 'oat milk', note: 'the blue one', usual: true });
  assert.equal(r.name, 'Oat milk');
  const it = c.items(db, 'wegmans').find((i) => i.id === r.id);
  assert.ok(!it.on && c.isUsual(it) && it.note === 'the blue one');
  assert.match(db.recs[c.zoneOf(c.zones(db, 'wegmans'), it)].f.name, /Milk/);
  assert.equal(c.addToCatalog(db, 'wegmans', { name: 'Oat Milks', note: 'other' }).existed, true);
  assert.equal(db.recs[r.id].f.note, 'the blue one');
  assert.equal(c.addToCatalog(db, 'wegmans', { name: ' ! ' }), null);
  c.commit(db, r.undo);
  assert.ok(!c.items(db, 'wegmans').some((i) => i.id === r.id));
});
test('moving an item for good takes everything with it, combines, and undoes', () => {
  const db = c.newDb();
  const { id } = c.addToCatalog(db, 'wegmans', { name: 'Dog treats', note: 'small ones', usual: true });
  c.addItem(db, 'wegmans', { name: 'Dog treats', qty: 2, note: 'for the trip' });
  c.commit(db, [[id, { 'b:2026-01-02': 1, dq: 3 }]]);
  const before = JSON.stringify(c.items(db).sort((a, b) => a.id.localeCompare(b.id)));
  const m = c.relocateItem(db, id, 'costco');
  const it = c.items(db, 'costco').find((i) => i.id === m.id);
  assert.deepEqual([it.name, it.note, it.usual, it.dq, it.on, it.qty, it.trip, c.lastBought(it)], ['Dog treats', 'small ones', 1, 3, 1, 2, 'for the trip', '2026-01-02']);
  assert.ok(!c.items(db, 'wegmans').some((i) => i.id === id));
  c.commit(db, m.undo);
  const tidyUp = (s) => JSON.stringify(JSON.parse(s).map((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null))));
  assert.equal(tidyUp(JSON.stringify(c.items(db).sort((a, b) => a.id.localeCompare(b.id)))), tidyUp(before));
  // already waiting at the other store: amounts add up; something in the cart doesn't bring it back
  c.addItem(db, 'costco', { name: 'Dog treats', qty: 1 });
  c.relocateItem(db, id, 'costco');
  assert.equal(db.recs[m.id].f.qty, 3);
  c.addItem(db, 'wegmans', { name: 'Salsa' }); c.setDone(db, 'i:wegmans:salsa', true);
  c.addItem(db, 'costco', { name: 'Salsa' });
  c.relocateItem(db, 'i:wegmans:salsa', 'costco');
  assert.deepEqual([db.recs['i:costco:salsa'].f.on, db.recs['i:costco:salsa'].f.done ?? null, db.recs['i:costco:salsa'].f.qty], [1, null, 1]);
});
test('the version stamp matches the files', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/stamp.js', import.meta.url)), '--check']);
});

test('typed quickly: finds what you have, fixes typos, and leaves real words alone', () => {
  const db = c.newDb();
  const say = (t, s = 'wegmans') => { const u = c.understand(db, s, t); return [u.kind, u.name, u.qty, u.zone?.name.split(/[ &]/)[0] ?? null]; };
  assert.deepEqual(say('MILKS'), ['known', 'Milk', null, 'Milk']);
  assert.deepEqual(say('tolet paper'), ['close', 'Toilet paper', null, 'Paper']);
  assert.deepEqual(say('papertowels'), ['close', 'Paper towels', null, 'Paper']);
  assert.deepEqual(say('tolet pap'), ['close', 'Toilet paper', null, 'Paper']);
  assert.deepEqual(say('2 avacados'), ['fixed', 'Avocados', 2, 'Produce']);
  assert.deepEqual(say('strawberrys'), ['fixed', 'Strawberries', null, 'Produce']);
  assert.deepEqual(say('walnts', 'costco'), ['close', 'Walnuts', null, 'Snacks']);
  assert.deepEqual(say('butter'), ['known', 'Butter', null, 'Refrigerated'], 'known from the other store, placed in this one');
  for (const real of ['Pears', 'Silk', 'Tires', 'Kiwi', 'Whole milk', 'Almond butter']) assert.equal(say(real)[1], real);
  assert.equal(c.understand(db, 'wegmans', ' ?! '), null);
});
test('new things are placed by general knowledge, in whatever zones a store has', () => {
  const db = c.newDb();
  const at = (s, n) => { const z = c.guessZone(c.zones(db, s), n); return z && db.recs[z].f.name; };
  for (const [n, w] of [['Charmin', 'Paper Goods & Cleaning'], ['Chobani', 'Refrigerated Dips & Cultured Dairy'], ['Gnocchi', 'Pasta'], ['Cheerios', 'Coffee & Cereal'], ['Kimchi', 'International / Mexican & Rice'], ['Dog food', null], ['Zorbnax', null]]) assert.equal(at('wegmans', n), w, n);
  assert.equal(at('costco', 'Tylenol'), 'Center Aisles & Kitchen');
  const { slug } = c.addStore(db, 'Aldi');
  for (const z of ['Fruit and veg', 'Household']) c.addZone(db, slug, z);
  assert.equal(at(slug, 'Honeycrisp'), 'Fruit and veg');
  assert.equal(at(slug, 'Febreze'), 'Household');
});
test('a quick list takes things along and gives back what it did not get', () => {
  const db = c.newDb();
  c.addItem(db, 'wegmans', { name: 'Milk', qty: 2 }); c.addItem(db, 'wegmans', { name: 'Bread' }); c.addItem(db, 'costco', { name: 'Eggs' });
  const before = JSON.stringify(c.items(db).filter((i) => i.on).map((i) => i.id).sort());
  const q = c.addQuickList(db, 'Corner shop', ['wegmans'], 1e12);
  assert.equal(q.moved, 2);
  assert.ok(!c.stores(db).some((s) => s.tmp) && c.lists(db).some((s) => s.slug === q.slug));
  assert.equal(c.grouped(db, 'wegmans').left, 0);
  assert.deepEqual(c.grouped(db, q.slug).groups.map((g) => g.zone.name), ['Bakery & Breads', 'Milk & Eggs'], 'sorted like the first store');
  c.bring(db, 'i:costco:egg', q.slug); c.addItem(db, q.slug, { name: 'Gum' });
  c.setDone(db, `i:${q.slug}:milk`, true); c.setDone(db, `i:${q.slug}:egg`, true);
  const e = c.endQuickList(db, q.slug);
  assert.deepEqual([e.bought, e.back, e.to], [2, 2, ['wegmans']]);
  const w = c.items(db, 'wegmans').filter((i) => i.on).map((i) => i.name).sort();
  assert.deepEqual(w, ['Bread', 'Gum']);
  assert.equal(c.lastBought({ ...db.recs['i:wegmans:milk'].f }), c.localDay(Date.now()));
  assert.equal(c.lastBought({ ...db.recs['i:costco:egg'].f }), c.localDay(Date.now()));
  assert.ok(!c.lists(db).some((s) => s.tmp) && !c.items(db, q.slug).length);
  c.commit(db, e.undo); c.commit(db, q.undo);
  assert.deepEqual(c.staleQuickLists(db), []);
  const f = c.addQuickList(db, '', [], Date.now() - 3 * 86400000);
  assert.deepEqual(c.staleQuickLists(db).map((s) => s.slug), [f.slug]);
  assert.ok(before);
});
test('clearing on a quick list still counts as buying it, and re-adding a crossed-out item does too', () => {
  const db = c.newDb();
  c.addItem(db, 'wegmans', { name: 'Milk' });
  const q = c.addQuickList(db, 'Stop', ['wegmans']);
  c.setDone(db, `i:${q.slug}:milk`, true);
  c.clearChecked(db, q.slug);
  assert.equal(c.buys(db.recs['i:wegmans:milk'].f).length, 1);
  c.addItem(db, 'wegmans', { name: 'Bread' }); c.setDone(db, 'i:wegmans:bread', true);
  c.addItem(db, 'wegmans', { name: 'Bread' });
  assert.deepEqual([db.recs['i:wegmans:bread'].f.done, c.buys(db.recs['i:wegmans:bread'].f).length], [null, 1]);
  c.setDone(db, 'i:wegmans:bread', true);
  c.addItem(db, 'wegmans', { name: 'Salsa' }); c.setDone(db, 'i:wegmans:salsa', true);
  assert.equal(c.clearChecked(db, 'wegmans', ['i:wegmans:salsa']).count, 1);
  assert.ok(db.recs['i:wegmans:bread'].f.on, 'only the one asked for');
});
