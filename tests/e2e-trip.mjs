// Browser test of checking off, shopping and quick lists. Run: npm run test:ui (needs Playwright)
import assert from 'node:assert/strict';
import { away, brick, crossed, finish, listed, open, shut, step, stopOnFailure, until, watchdog } from './helpers.mjs';

watchdog(55000);
const { server, browser, page, errors, tab, add, toast, row, closed, texts } = await open(5185);
const save = async () => { await page.click('#panel [data-ok]'); await closed(); };
const slot = () => page.click('.slot .new');
const say = () => page.locator('.say').textContent();
const tick = (n) => row(n).locator('.nm').click(); // anywhere on the row will do
await page.evaluate(() => { window.buzzes = 0; navigator.vibrate = () => { window.buzzes++; return true; }; });

await tab('Costco'); await add('kayak, milk');
await tab('Wegmans'); await add('toilet paper, milk, avocados, bread, frozen peas, hummus, salsa, zorbnax, broccoli');
await row('Zorbnax').locator('.end').click(); await page.selectOption('#edit [name=zone]', { label: '2. Deli' }); await save();
await page.waitForFunction(() => document.querySelector('#toast').hidden, null, { timeout: 9000 });
stopOnFailure(); // each step builds on the one before

await step('checking off: crossed out at the bottom of the list, and it stays there', async () => {
  const before = await listed(page);
  await tick('Bread');
  assert.deepEqual(await listed(page), before.filter((n) => n !== 'Bread'), 'the list is up to date at once');
  assert.deepEqual(await crossed(page), ['Bread']);
  assert.equal(await page.isVisible('#toast'), false, 'nothing pops up');
  const names = await page.$$eval('.rows > li', (e) => e.map((x) => x.className.split(' ')[0] + (x.classList.contains('off') ? '!' : '')));
  assert.deepEqual(names.slice(-4), ['slot', 'mark', 'cap', 'row!']);
  await page.waitForTimeout(1300);
  assert.equal(await page.locator('.fly, .lift, [data-leaving], .sparks').count(), 0, 'every effect cleans up after itself');
  await page.reload();
  assert.deepEqual(await crossed(page), ['Bread']);
  await tick('Bread');
  assert.deepEqual(await listed(page), before, 'unchecking puts it back in its place');
});
await step('checking things off quickly never hits the wrong one: the rest holds still until you pause', async () => {
  await page.waitForTimeout(800);
  await page.evaluate(() => scrollTo(0, 0));
  const [a, b, c] = await listed(page);
  const where = (n) => page.evaluate((x) => { const r = [...document.querySelectorAll('main .row')].find((e) => e.querySelector('.nm').textContent === x).getBoundingClientRect(); return { x: r.x + 60, y: r.y + r.height / 2 }; }, n);
  const spots = [await where(a), await where(b), await where(c)]; // where they were before any of it started
  for (const s of spots) { await page.mouse.click(s.x, s.y); await page.waitForTimeout(110); }
  assert.deepEqual(await crossed(page), [c, b, a]);
  await page.waitForTimeout(1400);
  const ys = await page.$$eval('.rows > li:not(.slot)', (e) => e.map((x) => x.getBoundingClientRect().top)); // the button floats
  assert.deepEqual(ys, [...ys].sort((p, q) => p - q), 'then everything settles in order');
  assert.equal(await page.locator('.fly').count(), 0);
});
await step('checked things leave only when you say so: one at a time, or all with Clear', async () => {
  const [, middleOne] = await crossed(page);
  await row(middleOne).locator('.end').click();
  assert.equal((await crossed(page)).length, 2);
  assert.ok(!(await crossed(page)).includes(middleOne));
  await page.click('.cap [data-act=clear]');
  assert.deepEqual(await crossed(page), []);
  await page.click('.under [data-act=restock]');
  assert.match(await page.locator('.brick').first().textContent(), /Bought today, 1×/);
  await brick(page, 'Eggs').click();
  assert.equal(await brick(page, 'Eggs').locator('input').isChecked(), true);
  await shut(page);
  assert.ok((await listed(page)).includes('Eggs'));
});
await step('wanting something again while it is still crossed out remembers it was bought', async () => {
  await tick('Eggs');
  await add('eggs');
  assert.deepEqual(await crossed(page), []);
  assert.ok((await listed(page)).includes('Eggs'));
  await row('Eggs').locator('.end').click();
  assert.match(await page.locator('#edit .intro p').textContent(), /Bought today/);
  await page.click('#panel [data-act=cancel]'); await closed();
});
await step('the screen stays on while things are being checked off, and only then', async () => {
  await page.evaluate(() => { window.locks = []; Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => { const l = { released: false, release: async () => { l.released = true; } }; window.locks.push(l); return l; } } }); });
  await add('gum');
  assert.equal(await page.evaluate(() => window.locks.length), 0);
  await tick('Gum'); await page.waitForTimeout(50); await tick('Gum');
  assert.deepEqual(await page.evaluate(() => window.locks.map((l) => l.released)), [false]);
  await row('Gum').locator('.end').click(); await page.click('#edit [data-act=del]'); await closed();
});
await step('+ List: takes along what is left', async () => {
  const n = (await listed(page)).length;
  await page.click('#tabs .plus');
  await page.fill('#newlist [name=name]', 'Corner shop');
  assert.match(await page.locator('#newlist .cell').first().textContent(), new RegExp(`${n} items from Wegmans`));
  await page.locator('#newlist .cell').first().click();
  await page.locator('#newlist .btn', { hasText: `Start with ${n} items` }).click(); await closed();
  assert.equal(await page.locator('#tabs [aria-current]').textContent(), `Corner shop${n}`);
  assert.equal((await listed(page)).length, n);
  await tab('Wegmans');
  assert.deepEqual(await listed(page), []);
});
await step('a quick list: add to it, bring more over, and finish. What you missed goes home', async () => {
  await tab('Corner shop');
  const missed = await listed(page);
  await slot();
  await page.locator('.slot .chip', { hasText: 'Kayak' }).click(); // waiting at Costco
  assert.match(await say(), /Brought Kayak over/);
  await page.keyboard.type('lottery ticket'); await page.keyboard.press('Enter');
  await away(page);
  await tick('Eggs'); await tick('Kayak');
  await page.locator('.under [data-act=endquick]').click();
  await page.locator('#pop button', { hasText: 'Finish, and put the other' }).click();
  assert.match(await toast(), /Corner shop is done. \d+ items went back to Wegmans/);
  assert.match(await page.locator('#tabs [aria-current]').textContent(), /Wegmans/, 'and takes you there');
  assert.equal((await texts('#tabs button')).length, 3);
  assert.deepEqual((await listed(page)).sort(), [...missed.filter((n) => n !== 'Eggs'), 'Lottery ticket'].sort());
  await tab('Costco');
  assert.ok(!(await listed(page)).includes('Kayak'));
  await page.click('#toast button'); // undo brings the whole list back
  await tab('Corner shop');
  assert.deepEqual((await crossed(page)).sort(), ['Eggs', 'Kayak']);
  await page.locator('.under [data-act=endquick]').click(); await page.locator('#pop button').first().click();
});
await step('everything checked: the list says so, and Clear remembers the day', async () => {
  await tab('Costco');
  for (const n of await listed(page)) await tick(n);
  assert.match(await page.locator('.under').textContent(), /All done/);
  await page.click('.cap [data-act=clear]');
  assert.match(await page.locator('.under').textContent(), /Nothing to get/);
  assert.deepEqual(await crossed(page), []);
});
await step('dark mode can be forced on, and is remembered', async () => {
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();
  await page.click('#more'); await page.click('#panel [data-act=theme][data-theme=dark]');
  await until(async () => await bg() !== light, 'dark');
  await shut(page);
  await page.reload();
  assert.notEqual(await bg(), light);
  await page.click('#more'); await page.locator('#panel [data-act=theme]').first().click(); await shut(page);
  assert.equal(await bg(), light);
});
await step('no buzzing, no page errors, no sideways scroll', async () => {
  assert.equal(await page.evaluate(() => (window.buzzes || 0) + document.querySelectorAll('[switch]').length), 0);
  assert.deepEqual(errors, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
await browser.close();
server.stop();
finish();
