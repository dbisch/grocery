import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

export const { chromium, devices } = createRequire(import.meta.url)('playwright');
export const phone = { ...devices['iPhone 13'], defaultBrowserType: undefined };

export async function serve(port) {
  const p = spawn(process.execPath, [fileURLToPath(new URL('../scripts/serve.js', import.meta.url))], { env: { ...process.env, PORT: port }, stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => p.kill());
  await Promise.race([once(p.stdout, 'data'), once(p, 'exit').then(() => { throw new Error('the web server did not start'); })]);
  return { url: `http://localhost:${port}/`, stop: () => p.kill() };
}
let failed = 0;
let bail = false;
let now = 'starting';
// A test that hangs says where, instead of waiting to be stopped.
export const watchdog = (ms) => setTimeout(() => { console.log(`FAIL stuck in: ${now}`); process.exit(1); }, ms).unref();
export const stopOnFailure = () => { bail = true; };
export async function emulatorUp() {
  try { await fetch('http://127.0.0.1:8080/', { signal: AbortSignal.timeout(3000) }); } catch { console.log('Firestore emulator is not running on port 8080'); process.exit(1); }
}
export async function step(name, fn) {
  const t = Date.now();
  now = name;
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t}ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.stack).split('\n').slice(0, 6).join('\n     ')}`); if (bail) process.exit(1); }
}
export const finish = () => { console.log(failed ? `${failed} failed` : 'all passed'); process.exitCode = failed ? 1 : 0; };
export async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => { setTimeout(r, 60); }); }
}
// Names still to buy on the visible page, in order.
export const listed = (page) => page.$$eval('main .row:not(.off) .nm', (els) => els.map((e) => e.textContent));
export const crossed = (page) => page.$$eval('main .row.off .nm', (els) => els.map((e) => e.textContent));
// Through the empty line at the end of the list, then tap elsewhere to put it away.
export const add = async (page, text) => {
  await page.locator('main .slot').first().click();
  await page.fill('#qq', text);
  await page.press('#qq', 'Enter');
  await away(page);
};
export const away = async (page) => { await page.locator('main h1').click(); await page.waitForFunction(() => !document.querySelector('.slot.open')); };
export const shut = async (page) => {
  await page.locator('#panel [data-act=close]').click();
  await page.waitForFunction(() => !document.querySelector('dialog').open);
};
export const menu = async (page, act) => { await page.click('#more'); await page.click(`#panel [data-act=${act}]`); };
export const brick = (page, name) => page.locator('.brick').filter({ has: page.locator('.nm2', { hasText: new RegExp(`^${name}`) }) });

// One phone with everything the browser tests need, and real touches so that the browser's own
// scrolling gets its say in what a swipe is.
export async function open(port) {
  const server = await serve(port);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...phone, permissions: ['clipboard-read', 'clipboard-write'] });
  ctx.setDefaultTimeout(6000);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.url);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  return {
    server, browser, ctx, page, errors,
    tab: async (n) => { await page.locator('#tabs button', { hasText: n }).click(); await page.waitForTimeout(60); },
    add: (t) => add(page, t),
    menu: (a) => menu(page, a),
    toast: () => page.locator('#toast span').textContent(),
    row: (n) => page.locator('main .row').filter({ has: page.locator('.nm', { hasText: new RegExp(`^${n}$`) }) }),
    closed: () => page.waitForFunction(() => !document.querySelector('dialog').open),
    texts: (sel) => page.$$eval(sel, (e) => e.filter((x) => !x.closest('[data-leaving]')).map((x) => x.textContent.trim())),
    middle: async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; },
    async swipe(from, to, { steps = 8, hold = 0 } = {}) {
      const at = (k) => [{ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }];
      await touch('touchStart', at(0));
      for (let i = 1; i <= steps; i++) { await touch('touchMove', at(i / steps)); await page.waitForTimeout(16); }
      await page.waitForTimeout(hold);
      await touch('touchEnd', []);
    },
  };
}
