// Browser test of checking off, shopping and quick lists. Run: npm run test:ui (needs Playwright)
import assert from 'node:assert/strict';
import { away, brick, crossed, finish, listed, open, shut, step, stopOnFailure, until, watchdog } from './helpers.mjs';

watchdog(55000);
const { server, browser, page, errors, tab, add, toast, row, closed, texts } = await open(5185);
const save = async () => { await page.click('#panel [data-ok]'); await closed(); };
const slot = () => page.locator('main .slot .new').first().click();
const say = () => page.locator('.say').textContent();
const tick = (n) => row(n).locator('.tick').click();
await page.evaluate(() => { window.buzzes = 0; navigator.vibrate = () => { window.buzzes++; return true; }; });

await tab('Costco'); await add('kayak, milk');
await tab('Wegmans'); await add('toilet paper, milk, avocados, bread, frozen peas, hummus, salsa, zorbnax, broccoli');
await row('Zorbnax').locator('.body').click(); await page.selectOption('#edit [name=zone]', { label: '2. Deli' }); await save();
await page.waitForFunction(() => document.querySelector('#toast').hidden, null, { timeout: 9000 });
stopOnFailure(); // each step builds on the one before

await step('checking off: crossed out at the bottom of the list, and it stays there', async () => {
  const before = await listed(page);
  await tick('Bread');
  assert.deepEqual(await listed(page), before.filter((n) => n !== 'Bread'), 'the list is up to date at once');
  assert.deepEqual(await crossed(page), ['Bread']);
  assert.equal(await page.isVisible('#toast'), false, 'nothing pops up');
  const names = await page.$$eval('.rows > li', (e) => e.map((x) => x.className.split(' ')[0] + (x.classList.contains('off') ? '!' : '')));
  assert.deepEqual(names.slice(-3), ['slot', 'cap', 'row!']);
  await page.waitForTimeout(900);
  assert.equal(await page.locator('.fly, .lift, [data-leaving], .sparks').count(), 0, 'every effect cleans up after itself');
  await page.reload();
  assert.deepEqual(await crossed(page), ['Bread']);
  await tick('Bread');
  assert.deepEqual(await listed(page), before, 'unchecking puts it back in its place');
});
await step('taps land on what you see, even while things are still moving', async () => {
  await page.waitForTimeout(800);
  await page.evaluate(() => scrollTo(0, 0));
  const [a, b, c] = await listed(page);
  await tick(a);
  for (const n of [b, c]) {
    await page.waitForTimeout(170); // everything is mid-flight
    const m = await page.evaluate((x) => { const r = [...document.querySelectorAll('main .row')].find((e) => e.querySelector('.nm').textContent === x).querySelector('.tick').getBoundingClientRect(); return { x: r.x + 14, y: r.y + r.height / 2 }; }, n);
    await page.mouse.click(m.x, m.y);
  }
  assert.deepEqual(await crossed(page), [c, b, a]);
  await page.waitForTimeout(1000);
  const ys = await page.$$eval('.rows > li', (e) => e.map((x) => x.getBoundingClientRect().top));
  assert.deepEqual(ys, [...ys].sort((p, q) => p - q), 'and everything settles in order');
});
await step('checked things leave only when you say so: one at a time, or all with Clear', async () => {
  const [, middleOne] = await crossed(page);
  await row(middleOne).locator('.gone').click();
  assert.equal((await crossed(page)).length, 2);
  assert.ok(!(await crossed(page)).includes(middleOne));
  await page.click('.cap [data-act=clear]');
  assert.deepEqual(await crossed(page), []);
  await page.click('.tiles [data-act=restock]');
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
  await row('Eggs').locator('.body').click();
  assert.match(await page.locator('#edit .intro p').textContent(), /Bought today/);
  await page.click('#panel [data-act=cancel]'); await closed();
});
await step('shopping: big rows, the route, and what is left can go to another store', async () => {
  await page.evaluate(() => scrollTo(0, 0));
  await page.click('.tiles [data-act=shop]'); await page.waitForTimeout(500);
  assert.ok(!(await page.isVisible('#tabs')) && await page.isVisible('#trip'));
  const box = await page.locator('main .row').first().boundingBox();
  assert.ok(box.height >= 64 && box.width > 300);
  const [top] = await listed(page);
  const n = (await listed(page)).length;
  assert.equal(await page.locator('#trip .dial b').textContent(), String(n));
  assert.match(await page.locator('#trip .now').textContent(), /NextProduce/);
  await row(top).locator('.body').click(); // anywhere on the row
  assert.deepEqual(await crossed(page), [top]);
  assert.equal(await page.locator('#trip .dial b').textContent(), String(n - 1));
  await page.click('#trip [data-act=finish]');
  await page.locator('#pop button', { hasText: `other ${n - 1} at another store` }).click();
  assert.match(await page.locator('#newlist .cell').first().textContent(), new RegExp(`${n - 1} items from Wegmans`));
  assert.equal(await page.locator('#newlist .cell input').first().isChecked(), true);
  await page.fill('#newlist [name=name]', 'Corner shop');
  await page.locator('#newlist .btn', { hasText: `Start with ${n - 1} items` }).click(); await closed();
  assert.equal(await page.locator('h1').textContent(), 'Corner shop');
  assert.equal((await listed(page)).length, n - 1);
  await tab('Wegmans');
  assert.deepEqual([await listed(page), await crossed(page)], [[], []]);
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
  await page.locator('.tiles [data-act=endquick]').click();
  await page.locator('#pop button', { hasText: 'Finish, and put the other' }).click();
  assert.match(await toast(), /Corner shop is done. \d+ items went back to Wegmans/);
  assert.deepEqual(await texts('#tabs button span'), ['Home', 'Wegmans', 'Costco', 'Items']);
  await tab('Wegmans');
  assert.deepEqual((await listed(page)).sort(), [...missed.filter((n) => n !== 'Eggs'), 'Lottery ticket'].sort());
  await tab('Costco');
  assert.ok(!(await listed(page)).includes('Kayak'));
  await page.click('#toast button'); // undo brings the whole list back
  await tab('Corner shop');
  assert.deepEqual((await crossed(page)).sort(), ['Eggs', 'Kayak']);
  await page.locator('.tiles [data-act=endquick]').click(); await page.locator('#pop button').first().click();
});
await step('checking off the last thing celebrates, and Finish trip clears it all', async () => {
  await tab('Costco');
  const n = (await listed(page)).length;
  await page.click('.tiles [data-act=shop]');
  while (await page.locator('main .row:not(.off)').count()) await page.locator('main .row:not(.off) .tick').first().click();
  await page.locator('.blank', { hasText: "That's everything" }).waitFor();
  await page.locator('.blank [data-act=finish]').click(); await page.waitForTimeout(400);
  assert.ok(await page.isVisible('#tabs'));
  assert.deepEqual([await listed(page), await crossed(page)], [[], []]);
  await page.click('#toast button');
  assert.equal((await crossed(page)).length, n);
});
await step('Home shows every list with its own empty line; zones appear as labels', async () => {
  await tab('Home');
  assert.deepEqual(await texts('.card .title span:first-child'), ['Wegmans', 'Costco']);
  assert.equal(await page.locator('main .slot').count(), 2);
  assert.equal(await row('Hummus').locator('.tag').textContent(), 'Dips');
  await page.locator('main .slot .new').nth(1).click();
  await page.keyboard.type('cashews'); await page.keyboard.press('Enter'); await away(page);
  await tab('Costco');
  assert.deepEqual(await listed(page), ['Cashews']);
});
await step('dark mode is a tap away and is remembered', async () => {
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();
  await page.click('[data-act=theme]');
  await until(async () => await bg() !== light, 'dark');
  await page.reload();
  assert.notEqual(await bg(), light);
  await page.click('[data-act=theme]');
  await until(async () => await bg() === light, 'light again');
});
await step('no buzzing, no page errors, no sideways scroll', async () => {
  assert.equal(await page.evaluate(() => (window.buzzes || 0) + document.querySelectorAll('[switch]').length), 0);
  assert.deepEqual(errors, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
await browser.close();
server.stop();
finish();
