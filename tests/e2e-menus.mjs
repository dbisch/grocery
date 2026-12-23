// Browser test of the menus, moving lists between phones, and working offline. Run: npm run test:ui (needs Playwright)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { open, phone, step, finish, listed, until, shut } from './helpers.mjs';

const { server, browser, ctx, page, errors, tab, add, menu, toast, closed, texts, middle, swipe } = await open(5183);
await tab('Costco'); await add('kayak, milk, avocados');
await tab('Wegmans'); await add('Zorbnax, eggs, bread');

await step('zones: arrows, dragging and plain language', async () => {
  await menu('stores'); await page.waitForTimeout(450);
  const order = () => texts('.zones .go');
  await page.locator('.mv[aria-label="Move Deli up"]').click();
  assert.deepEqual((await order()).slice(0, 2), ['Deli', 'Bakery & Breads']);
  await page.waitForTimeout(450);
  await swipe(await middle(page.locator('.grip').nth(0)), await middle(page.locator('.grip').nth(3)), { hold: 150 });
  assert.deepEqual((await order()).slice(0, 4), ['Bakery & Breads', 'Raw Meat', 'Produce', 'Deli']);
  await page.fill('#describe textarea', 'Produce -> Deli -> Pet food -> Dairy -> Frozen');
  await page.click('#describe button');
  const o = await order();
  assert.deepEqual([o[0], o[1], o[2], o[4], o.length], ['Produce', 'Deli', 'Pet food', 'Frozen', 17]);
  await page.click('#toast button');
  assert.equal((await order())[0], 'Bakery & Breads');
  await page.locator('.zones .go', { hasText: 'Frozen' }).click();
  await page.fill('#zone [name=name]', 'Freezers');
  await page.click('#panel [data-act=back]:not([data-ok])');
  assert.ok((await order()).includes('Freezers'));
  await shut(page);
});
await step('stores: add, colour, and delete with undo', async () => {
  await menu('stores');
  await page.fill('#addstore input', 'Aldi'); await page.click('#addstore button');
  await page.locator('#panel .seg button', { hasText: 'Aldi' }).waitFor();
  await page.click('.swatches [data-color=purple]');
  await shut(page);
  await tab('Aldi');
  assert.equal(await page.evaluate(() => document.body.dataset.c), 'purple');
  await menu('stores');
  await page.click('[data-act=delstore]');
  assert.ok(!(await texts('#tabs button')).join().includes('Aldi'));
  await page.click('#toast button');
  assert.ok((await texts('#tabs button')).join().includes('Aldi'));
  await page.locator('#panel .seg button', { hasText: 'Aldi' }).click();
  await page.click('[data-act=delstore]');
  await shut(page);
});
const cell = (n) => page.locator('main [data-act=edit]', { hasText: n });
await step('all items: search, and edit from there', async () => {
  await menu('items'); await closed();
  await page.fill('#catq', 'zorb');
  await cell('Zorbnax').click();
  await page.fill('#edit [name=note]', 'aisle 9');
  await page.click('#panel [data-ok]'); await closed();
  assert.match(await cell('Zorbnax').textContent(), /aisle 9/);
  assert.equal(await page.inputValue('#catq'), 'zorb');
  await page.click('[data-act=leaveitems]');
  assert.equal(await page.locator('#tabs [aria-current]').textContent(), 'Wegmans3');
});
await step('all items: add something new without putting it on the list', async () => {
  await tab('Wegmans');
  const before = await listed(page);
  await menu('items'); await closed();
  await page.click('main [data-act=fresh]');
  assert.equal(await page.evaluate(() => document.activeElement.name), 'name');
  await page.click('#panel [data-act=savefresh]'); // nothing typed: stays put
  await page.keyboard.type('coconut yogurt');
  assert.match(await page.locator('#fresh .intro p').textContent(), /Belongs in Refrigerated Dips/);
  await page.fill('#fresh [name=note]', 'plain');
  await page.locator('#fresh .cell', { hasText: 'One of our usuals' }).click();
  await page.selectOption('#fresh [name=zone]', { index: 3 });
  assert.equal(await page.inputValue('#fresh [name=note]'), 'plain');
  await page.click('#panel [data-act=savefresh]'); await closed();
  assert.match(await toast(), /Added Coconut yogurt to your Wegmans items/);
  assert.match(await cell('Coconut yogurt').textContent(), /usual · plain/);
  await page.fill('#catq', 'coconut yogurt');
  assert.equal(await page.locator('main [data-act=fresh]').count(), 0, 'no offer to add what is there');
  await page.click('[data-act=leaveitems]');
  assert.deepEqual(await listed(page), before);
});
await step('all items: add from the search box, for the other store, straight onto its list', async () => {
  await menu('items'); await closed();
  await page.fill('#catq', 'pool noodles');
  await page.locator('main [data-act=fresh]', { hasText: 'Add “pool noodles”' }).click();
  await page.locator('#panel .seg button', { hasText: 'Costco' }).click();
  await page.locator('#fresh .cell', { hasText: 'Put it on the list now' }).click();
  assert.equal(await page.inputValue('#fresh [name=name]'), 'Pool noodles');
  await page.click('#panel [data-act=savefresh]'); await closed();
  assert.equal(await cell('Pool noodles').count(), 1);
  assert.equal(await page.inputValue('#catq'), '');
  await page.click('[data-act=leaveitems]');
  await tab('Costco');
  assert.ok((await listed(page)).includes('Pool noodles'));
});
await step('all items: move something to the other store for good, either way, and undo', async () => {
  await menu('items'); await closed();
  for (const [from, to] of [['Costco', 'Wegmans'], ['Wegmans', 'Costco']]) { // on the list or not
    await page.locator('#tabs button', { hasText: from }).click();
    await page.locator('main [data-act=edit]').first().click();
    await page.locator('#edit [data-act=move]', { hasText: `Move to ${to}` }).waitFor();
    await page.click('#panel [data-act=cancel]'); await closed();
  }
  await cell('Coconut yogurt').click();
  await page.locator('#edit [data-act=move]', { hasText: 'Move to Costco' }).click(); await closed();
  assert.equal(await cell('Coconut yogurt').count(), 0);
  await page.locator('#tabs button', { hasText: 'Costco' }).click();
  assert.match(await cell('Coconut yogurt').textContent(), /usual · plain/);
  await page.click('#toast button');
  assert.equal(await cell('Coconut yogurt').count(), 0);
  await page.locator('#tabs button', { hasText: 'Wegmans' }).click();
  assert.equal(await cell('Coconut yogurt').count(), 1);
  await page.click('[data-act=leaveitems]');
});
await step('pasting a Notes list fills both stores', async () => {
  await menu('paste');
  await page.fill('#paste textarea', 'Wegmans\n- [ ] Beef\n- [x] Beans\nCostco\n- Eggs\n- [ ] Cheese sticks');
  assert.match(await page.locator('#paste .main').textContent(), /Add 3 items/);
  await page.check('#paste [data-on=pasteall]');
  assert.match(await page.locator('#paste .main').textContent(), /Add 4 items/);
  await page.click('#paste .main');
  await closed();
  await tab('Wegmans');
  assert.ok((await listed(page)).includes('Beans'));
  await tab('Costco');
  assert.ok((await listed(page)).includes('Cheese sticks'));
});
await step('list link merges into a second phone', async () => {
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  await menu('share');
  await until(async () => /copied/.test(await toast()), 'copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  console.log(`     link length: ${link.length}`);
  await shut(page);
  const c2 = await browser.newContext(phone);
  c2.setDefaultTimeout(6000);
  const p2 = await c2.newPage();
  await p2.goto(link);
  await p2.click('[data-act=domerge]');
  await p2.waitForFunction(() => !document.querySelector('dialog').open);
  for (const n of ['Wegmans', 'Costco']) {
    await tab(n); await p2.locator('#tabs button', { hasText: n }).click(); await p2.waitForTimeout(100);
    assert.deepEqual(await listed(p2), await listed(page));
    assert.ok((await listed(p2)).length);
  }
  assert.ok(!p2.url().includes('#list'));
  await c2.close();
});
await step('backup and restore', async () => {
  await menu('backup');
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')]);
  const path = await dl.path();
  await shut(page);
  await tab('Costco');
  const before = await listed(page);
  await add('Trampoline');
  assert.notDeepEqual(await listed(page), before);
  await menu('backup');
  await page.setInputFiles('#file', { name: 'b.json', mimeType: 'application/json', buffer: await readFile(path) });
  await page.click('[data-act=restore]');
  await closed();
  assert.deepEqual(await listed(page), before);
});
await step('sounds are off until switched on, and the choice sticks', async () => {
  await page.click('#more');
  assert.equal(await page.isChecked('[data-on=sound]'), false);
  await page.locator('#panel .cell', { hasText: 'Sounds' }).click();
  await shut(page);
  await page.reload(); await page.click('#more');
  assert.equal(await page.isChecked('[data-on=sound]'), true);
  await shut(page);
});
await step('with Reduce Motion on, everything still works', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  const n = (await listed(page)).length;
  await page.locator('main .row .tick').first().click();
  assert.equal((await listed(page)).length, n - 1);
  await page.locator('main .row.off .tick').first().click();
  await menu('stores'); await shut(page);
  assert.equal((await listed(page)).length, n);
  await page.emulateMedia({ reducedMotion: null });
});
await step('reopens and checks off with no network at all', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await until(() => page.evaluate(async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).length >= 19) return true; return false; }), 'offline cache');
  await page.reload();
  server.stop();
  await ctx.setOffline(true);
  await page.reload();
  const n = (await listed(page)).length;
  assert.ok(n > 0);
  await page.locator('main .row .tick').first().click();
  await page.reload();
  assert.equal((await listed(page)).length, n - 1);
});
await step('no page errors, no sideways scroll', async () => {
  assert.deepEqual(errors, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
await browser.close();
server.stop();
finish();
