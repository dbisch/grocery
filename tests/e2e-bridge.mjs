// The whole Alexa bridge: the real setup script and the real Alexa library, a stand-in Amazon, the Firestore
// emulator, and the app on a phone. Run: npm run test:bridge
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeAmazon } from './fake-amazon.mjs';
import { add, chromium, emulatorUp, finish, listed, menu, phone, serve, shut, step, stopOnFailure, until, watchdog } from './helpers.mjs';

await emulatorUp();
stopOnFailure();
watchdog(300000);
const tmp = mkdtempSync(join(tmpdir(), 'grocery-'));
const bin = join(tmp, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'xdg-open'), `#!/bin/sh\necho "$1" >> "${tmp}/opened"\n`); // the "browser" just notes the address
chmodSync(join(bin, 'xdg-open'), 0o755);
const windows = process.platform === 'win32';
const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, GROCERY_HOME: join(tmp, 'my home'), GROCERY_PORT: '47399', FAKE_AMAZON: '1', NODE_OPTIONS: `--import ${new URL('./fake-amazon.mjs', import.meta.url).href}` };
const bridge = (file, ...args) => spawn(process.execPath, [fileURLToPath(new URL(`../bridge/${file}`, import.meta.url)), ...args], { env, stdio: ['pipe', 'pipe', 'inherit'] });
const log = () => { try { return readFileSync(join(tmp, 'my home/data/bridge.log'), 'utf8'); } catch { return ''; } };
process.on('exit', () => spawn(process.execPath, [join(tmp, 'my home/bridge/run.js'), 'stop'], { env, stdio: 'ignore', detached: true }).unref());

const amazon = await startFakeAmazon();
const server = await serve(5184);
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...phone, serviceWorkers: 'block' });
ctx.setDefaultTimeout(6000);
await ctx.route('**/__/firebase/init.json', (r) => r.fulfill({ json: { projectId: 'demo-grocery', apiKey: 'fake', emulator: { host: '127.0.0.1', port: 8080 } } }));
const page = await ctx.newPage();
await page.goto(server.url);
const tab = (n) => page.locator('#tabs button', { hasText: n }).click();
const shows = (...names) => until(async () => { const l = await listed(page); return names.every((n) => l.includes(n)); }, `phone shows ${names}`, 15000);
async function signIn(url) {
  const p = await (await browser.newContext()).newPage();
  await p.goto(url);
  assert.equal(await p.locator('html').getAttribute('lang'), 'en_US');
  await p.fill('[name=email]', 'someone@example.com'); await p.fill('[name=password]', 'right'); await p.click('button');
  await p.locator('h1', { hasText: "You're signed in" }).waitFor({ timeout: 8000 });
  await p.context().close();
}

let code;
await step('a household exists on the phone', async () => {
  await tab('Wegmans'); await add(page, 'bread');
  await menu(page, 'sync');
  await page.fill('#create [name=pass]', 'waffle'); await page.click('#create button');
  code = await page.locator('.code').textContent();
  await until(async () => /On\./.test(await page.locator('#panel .intro p').textContent()), 'live');
  await shut(page);
});

amazon.say('paper towels');
let out = '';
let setup;
const says = async (text, ms = 15000) => { await until(() => out.includes(text), `setup says "${text}". So far:\n${out}`, ms); out = out.slice(out.indexOf(text) + text.length); };
const answer = (t) => setup.stdin.write(`${t}\n`);
await step('setup finds the app and catches a wrong address and code', async () => {
  setup = bridge('setup.js');
  setup.stdout.on('data', (d) => { out += d; });
  await says("web address"); answer('wrong-place.web.app');
  await says("couldn't find your app"); await says('web address'); answer('https://demo-grocery.web.app/');
  await says('Household code'); answer('ZZZZ-9999'); await says('Passcode'); answer('');
  await says('No list found'); await says('Household code'); answer(code.toLowerCase()); await says('Passcode'); answer('waffle');
});
await step('installs, then signs in to Amazon in the browser', async () => {
  const t = Date.now();
  await says('Installing'); await says('Connecting to Alexa', 150000);
  console.log(`     installed in ${Date.now() - t}ms`);
  await says('Sign in to the Amazon account');
  await until(() => /computer:\s+http\S+\//.test(out), 'address shown');
  const url = out.match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  if (!windows) await until(() => existsSync(join(tmp, 'opened')) && readFileSync(join(tmp, 'opened'), 'utf8').trim() === url, 'browser opened');
  await signIn(url);
  await says('Signed in to Alexa');
  await says('Shopping list  ->  Wegmans'); await says('Costco list  ->  Costco');
});
await step('brings over what was already on the list, then the live test works', async () => {
  await says('has 1 on it now: paper towels'); answer('y');
  await says("Let's test it"); await says('Paper towels went to');
  await until(() => amazon.streams.size > 0, 'push connected');
  await page.waitForTimeout(300);
  amazon.say('bananas');
  await says('Bananas went to Wegmans'); await says('It works', 8000); await says('running in the background', 15000);
  await until(() => setup.exitCode === 0, 'setup ended');
  await shows('Bread', 'Bananas');
  assert.deepEqual(amazon.open(), []);
});
await step('in the background: an item said out loud reaches the right store', async () => {
  await until(() => amazon.streams.size > 0 && /Connected to Alexa/.test(log()), 'background connected');
  await page.waitForTimeout(300);
  const t = Date.now();
  amazon.say('two avocados');
  await shows('Avocados');
  console.log(`     from Alexa to the phone in ${Date.now() - t}ms`);
  amazon.say('kayak from costco'); amazon.say('trail mix', 'L=costco'); amazon.say('call the plumber', 'L=todo');
  await tab('Costco');
  await shows('Kayak', 'Trail mix');
  await until(() => !amazon.open().length, 'all checked off in Alexa');
  assert.ok(!JSON.stringify(await listed(page)).includes('plumber'));
});
await step('saying it again does not double it, and a phone edit at the same time survives', async () => {
  await tab('Wegmans');
  await page.locator('main .zone .row', { hasText: 'Bananas' }).locator('.body').click();
  await page.fill('#edit [name=trip]', 'green ones');
  await page.click('#panel [data-ok]');
  amazon.say('bananas'); amazon.say('salsa');
  await shows('Salsa');
  const row = page.locator('main .zone .row', { hasText: 'Bananas' });
  assert.equal(await row.locator('.qty').count(), 0);
  assert.equal(await row.locator('small').textContent(), 'green ones');
});
// The installed copy, started the way Windows starts it.
const run = (...a) => new Promise((r) => { spawn(process.execPath, [join(tmp, 'my home/bridge/run.js'), ...a], { env, stdio: 'inherit' }).on('exit', r); });
await step('after a restart it catches up without signing in again', async () => {
  await run('stop');
  await until(() => amazon.streams.size === 0, 'stopped');
  amazon.say('oat milk');
  await run('start');
  await shows('Oat milk');
  assert.doesNotMatch(log(), /sign in again/);
});
await step('when Amazon ends the sign-in, the page opens again and nothing is lost', async () => {
  await run('stop');
  amazon.endSession();
  amazon.say('maple syrup');
  await run('start');
  await until(() => /sign in again/.test(log()), 'sign-in page opened');
  assert.deepEqual(amazon.open(), ['maple syrup']);
  await signIn(log().match(/Opening (\S+)/)[1]);
  await shows('Maple syrup');
});
if (windows) {
  const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
  await step('Windows starts it at sign-in, with exactly the command it saved', async () => {
    await run('stop');
    const command = execFileSync('reg', ['query', KEY, '/v', 'GroceryAlexa'], { encoding: 'utf8' }).match(/REG_SZ\s+(.*?)\r?\n/)[1];
    console.log(`     ${command}`);
    amazon.say('from windows');
    spawn(command, { shell: true, env, stdio: 'ignore' });
    await shows('From windows');
  });
}
await step('starting twice leaves one running', async () => {
  const before = log().match(/Started/g).length;
  await run('start');
  await page.waitForTimeout(1200);
  assert.equal(log().match(/Started/g).length, before);
});
await step('no password or token ends up in the log', () => { assert.doesNotMatch(log(), /right|token\d|R\d|csrf/); });
await step('remove leaves nothing behind', async () => {
  const p = bridge('setup.js', 'remove');
  await until(() => p.exitCode === 0, 'removed');
  assert.equal(existsSync(join(tmp, 'my home')), false);
  if (windows) assert.throws(() => execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'GroceryAlexa'], { stdio: 'ignore' }));
  await until(() => amazon.streams.size === 0, 'not running');
});
await browser.close();
amazon.stop();
server.stop();
finish();
process.exit();
