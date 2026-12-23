// Two phones against the Firestore emulator, with the real firestore.rules.
// Run: npm run test:sync (needs Playwright, Java and firebase-tools)
import assert from 'node:assert/strict';
import { chromium, phone, serve, step, finish, listed, until, emulatorUp, stopOnFailure, shut, menu, brick, add } from './helpers.mjs';

await emulatorUp();
const server = await serve(5182);
const browser = await chromium.launch();
const cfg = { projectId: 'demo-grocery', apiKey: 'fake', emulator: { host: '127.0.0.1', port: 8080 } };
async function newPhone() {
  const ctx = await browser.newContext({ ...phone, serviceWorkers: 'block' });
  ctx.setDefaultTimeout(6000);
  await ctx.route('**/__/firebase/init.json', (r) => r.fulfill({ json: cfg }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('     page error:', String(e)));
  await page.goto(server.url);
  return { ctx, page, tab: (n) => page.locator('#tabs button', { hasText: n }).click(), add: (t) => add(page, t) };
}
const live = (p) => until(() => p.page.evaluate(() => document.querySelector('#dot').classList.contains('live')), 'live');
const has = (p, ...names) => until(async () => { const l = await listed(p.page); return names.every((n) => l.includes(n)); }, `list has ${names}`);
const lacks = (p, n) => until(async () => !(await listed(p.page)).includes(n), `list lacks ${n}`);
const openSync = (p) => menu(p.page, 'sync');

stopOnFailure(); // each step builds on the one before
const a = await newPhone();
const b = await newPhone();
let code;

await step('first phone starts a household with a passcode', async () => {
  await a.tab('Wegmans'); await a.add('milk, bread');
  await openSync(a);
  await a.page.fill('#create [name=pass]', 'waffle');
  await a.page.click('#create button');
  code = await a.page.locator('.code').textContent();
  assert.match(code, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  await until(async () => /On\./.test(await a.page.locator('#panel .intro p').textContent()), 'status on');
  await shut(a.page);
});
await step('wrong passcode is caught instead of opening an empty room', async () => {
  await b.tab('Wegmans'); await b.add('kiwi');
  await openSync(b);
  await b.page.fill('#join [name=code]', code.toLowerCase().replace('-', ' '));
  await b.page.fill('#join [name=pass]', 'nope');
  await b.page.click('#join button');
  await b.page.locator('.err', { hasText: 'No household found' }).waitFor();
});
await step('second phone joins and both lists combine', async () => {
  await b.page.fill('#join [name=pass]', 'waffle');
  await b.page.click('#join button');
  await b.page.locator('.code').waitFor();
  await shut(b.page);
  await has(b, 'Milk', 'Bread', 'Kiwi'); await has(a, 'Milk', 'Bread', 'Kiwi');
});
await step('a change shows up on the other phone', async () => {
  const t = Date.now();
  await a.add('ziti noodles'); await has(b, 'Ziti noodles');
  console.log(`     arrived in ${Date.now() - t}ms`);
});
await step('dead zone: check-offs and a home edit to the same item both survive', async () => {
  await live(a); await live(b);
  await a.ctx.setOffline(true);
  await a.page.locator('main .row .tick').first().click(); // Bread
  await a.page.locator('.row', { hasText: 'Milk' }).locator('.tick').click();
  await until(() => a.page.isVisible('#note'), 'offline note');
  await b.page.locator('.row .body', { hasText: 'Milk' }).click();
  await b.page.locator('#edit [data-act=step][data-by="1"]').first().click();
  await b.page.click('#panel [data-ok]'); await b.page.waitForFunction(() => !document.querySelector('dialog').open);
  await b.add('salsa');
  await live(b);
  assert.ok((await listed(b.page)).includes('Bread'));
  await a.ctx.setOffline(false);
  await has(a, 'Salsa'); await lacks(b, 'Bread'); await lacks(b, 'Milk');
  for (const p of [a, b]) await until(() => p.page.evaluate(() => [...document.querySelectorAll('.row.off')].some((r) => /Milk/.test(r.textContent) && r.querySelector('.qty')?.textContent === '×2')), 'milk checked and x2');
});
await step('stale offline edit cannot overwrite a newer one, even if the app was closed', async () => {
  await a.ctx.setOffline(true);
  await a.page.locator('.row', { hasText: 'Salsa' }).locator('.tick').click(); // older: checked
  await b.page.waitForTimeout(50);
  await b.page.locator('.row', { hasText: 'Salsa' }).locator('.tick').click();
  await b.page.locator('.row.off', { hasText: 'Salsa' }).locator('.tick').click(); // newer: unchecked
  await live(b);
  await a.ctx.setOffline(false);
  await a.page.reload();
  await has(a, 'Salsa'); await live(a); await has(b, 'Salsa');
});
await step('both clear the same trip: it counts as one purchase', async () => {
  for (const p of [a, b]) await p.ctx.setOffline(true);
  for (const p of [a, b]) await p.page.evaluate(() => document.querySelector('[data-act=clear]').click());
  for (const p of [a, b]) await p.ctx.setOffline(false);
  await live(a); await live(b);
  await a.page.click('.tiles [data-act=restock]');
  assert.match(await brick(a.page, 'Bread').textContent(), /Bought today, 1×/);
  await shut(a.page);
});
await step('a quick list is shared too, and goes away on both phones', async () => {
  await a.page.click('#more'); await a.page.click('#panel [data-act=newlist]');
  await a.page.fill('#newlist [name=name]', 'Corner shop');
  await a.page.locator('#newlist .cell').first().click();
  await a.page.click('#newlist .btn'); await a.page.waitForFunction(() => !document.querySelector('dialog').open);
  await until(() => b.page.locator('#tabs button', { hasText: 'Corner shop' }).count(), 'tab on the other phone');
  assert.deepEqual(await listed(b.page), [], 'its things left Wegmans on both');
  await b.tab('Corner shop'); await has(b, 'Salsa', 'Kiwi');
  await b.page.locator('.row', { hasText: 'Kiwi' }).locator('.tick').click();
  await until(() => a.page.evaluate(() => /Kiwi/.test(document.querySelector('.row.off')?.textContent)), 'check-off seen by the first phone');
  await a.page.click('.tiles [data-act=endquick]'); await a.page.locator('#pop button').first().click();
  await until(async () => !(await b.page.locator('#tabs button', { hasText: 'Corner shop' }).count()), 'gone from the other phone');
  await b.tab('Wegmans'); await has(b, 'Salsa'); await lacks(b, 'Kiwi');
  await live(a); await live(b);
});
await step('both phones end up byte-for-byte identical', async () => {
  const recs = (p) => p.page.evaluate(() => { const r = JSON.parse(localStorage['grocery.db.v1']).recs; const sort = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sort(o[k])])) : o); return JSON.stringify(sort(r)); });
  await until(async () => await recs(a) === await recs(b), 'identical');
});
await browser.close();
server.stop();
finish();
