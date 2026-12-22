// Browser test of how phones move to a newly published version. Run: npm run test:ui (needs Playwright)
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, phone, step, finish } from './helpers.mjs';

// A copy of the app that can be changed and published again.
const dir = await mkdtemp(join(tmpdir(), 'grocery-'));
for (const d of ['public', 'scripts', 'package.json']) await cp(fileURLToPath(new URL(`../${d}`, import.meta.url)), join(dir, d), { recursive: true });
async function publish(title) {
  const f = join(dir, 'public/app.js');
  await writeFile(f, (await readFile(f, 'utf8')).replace(/<h1>[^<$]*<\/h1><p>\$\{total/, `<h1>${title}</h1><p>\${total`));
  return execFileSync(process.execPath, [join(dir, 'scripts/stamp.js')], { encoding: 'utf8' }).trim().split(' ').at(-1);
}
const site = spawn(process.execPath, [join(dir, 'scripts/serve.js')], { env: { ...process.env, PORT: 5187 }, stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => site.kill());
await once(site.stdout, 'data');
const browser = await chromium.launch();
const ctx = await browser.newContext(phone);
ctx.setDefaultTimeout(9000);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const title = (t) => page.locator('.hero h1', { hasText: t }).waitFor();
const updated = page.locator('#toast', { hasText: 'Updated to the newest version' });
const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

await publish('One');
await step('the first visit says nothing about updates', async () => {
  await page.goto('http://localhost:5187/');
  await title('One');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await updated.isVisible(), false);
});
await step('opening the app once is enough to get a new version', async () => {
  const id = await publish('Two');
  await page.reload();
  await title('Two');
  await updated.waitFor();
  await page.click('#more');
  assert.match(await page.locator('#version').textContent(), new RegExp(`Version ${id.slice(0, 6)}, published `));
  await page.click('#panel [data-act=close]');
  await page.waitForFunction(() => !document.querySelector('dialog').open);
});
await step('left open in the background, it updates on return, but never under an open menu', async () => {
  await publish('Three');
  await page.click('#more');
  await comeBack();
  await page.waitForTimeout(4500);
  assert.equal(await page.locator('dialog').getAttribute('open'), '', 'the menu was not pulled away');
  assert.equal(await page.locator('.hero h1').textContent(), 'Two');
  await page.click('#panel [data-act=close]');
  await title('Three');
  await updated.waitFor();
});
await step('it settles: no repeated reloads, and your list is still there', async () => {
  await page.evaluate(() => { window.same = true; });
  await comeBack();
  await page.waitForTimeout(4000);
  assert.equal(await page.evaluate(() => window.same), true);
  assert.deepEqual(errors, []);
});
await browser.close();
site.kill();
finish();
