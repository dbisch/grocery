// Two phones against the Firestore emulator, with the real firestore.rules.
// Run: npm run test:sync (needs Playwright, Java and firebase-tools)
import assert from 'node:assert/strict';
import { chromium, phone, serve, step, finish, listed, until, emulatorUp, stopOnFailure } from './helpers.mjs';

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
  return { ctx, page, tab: (n) => page.locator('#tabs button', { hasText: n }).click(), add: async (t) => { await page.fill('#q', t); await page.press('#q', 'Enter'); } };
}
const live = (p) => until(() => p.page.evaluate(() => document.querySelector('#dot').className === 'live'), 'live');
const has = (p, ...names) => until(async () => { const l = await listed(p.page); return names.every((n) => l.includes(n)); }, `list has ${names}`);
const lacks = (p, n) => until(async () => !(await listed(p.page)).includes(n), `list lacks ${n}`);
const openSync = async (p) => { await p.page.click('.menu'); await p.page.locator('#sheet .nav button', { hasText: 'Live sync' }).click(); };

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
  await until(async () => /On\./.test(await a.page.locator('#sheet [role=status]').first().textContent()), 'status on');
  await a.page.click('[data-act=close]');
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
  await b.page.click('[data-act=close]');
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
  await a.page.locator('.route .tick').first().click(); // Bread
  await a.page.locator('.row', { hasText: 'Milk' }).locator('.tick').click();
  await until(() => a.page.isVisible('#note'), 'offline note');
  await b.page.locator('.row .body', { hasText: 'Milk' }).click();
  await b.page.locator('#edit [data-act=step][data-by="1"]').first().click();
  await b.page.click('#edit [type=submit]');
  await b.add('salsa');
  await live(b);
  assert.ok((await listed(b.page)).includes('Bread'));
  await a.ctx.setOffline(false);
  await has(a, 'Salsa'); await lacks(b, 'Bread'); await lacks(b, 'Milk');
  for (const p of [a, b]) await until(() => p.page.evaluate(() => [...document.querySelectorAll('.done .row')].some((r) => /Milk.*×2/.test(r.textContent))), 'milk checked and x2');
});
await step('stale offline edit cannot overwrite a newer one, even if the app was closed', async () => {
  await a.ctx.setOffline(true);
  await a.page.locator('.row', { hasText: 'Salsa' }).locator('.tick').click(); // older: checked
  await b.page.waitForTimeout(50);
  await b.page.locator('.row', { hasText: 'Salsa' }).locator('.tick').click();
  await b.page.locator('.done summary').click();
  await b.page.locator('.done .row', { hasText: 'Salsa' }).locator('.tick').click(); // newer: unchecked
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
  await a.page.locator('#foot button', { hasText: 'Restock' }).click();
  assert.match(await a.page.locator('.cat button', { hasText: 'Bread' }).textContent(), /Bought today, 1 time in all/);
  await a.page.click('[data-act=close]');
});
await step('both phones end up byte-for-byte identical', async () => {
  const recs = (p) => p.page.evaluate(() => { const r = JSON.parse(localStorage['grocery.db.v1']).recs; const sort = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, sort(o[k])])) : o); return JSON.stringify(sort(r)); });
  await until(async () => await recs(a) === await recs(b), 'identical');
});
await browser.close();
server.stop();
finish();
