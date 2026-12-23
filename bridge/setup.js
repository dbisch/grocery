// Run once: node bridge/setup.js     To undo it: node bridge/setup.js remove
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as core from '../public/core.js';
import { findProject, openRoom } from './cloud.js';
import { dataDir, home, isMain, readJson, writeJson } from './files.js';

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const NAME = 'GroceryAlexa';
const here = fileURLToPath(new URL('..', import.meta.url));
const load = (file) => import(pathToFileURL(join(home, 'bridge', file)).href);

// Copies itself out of Downloads, so that folder can be deleted afterwards.
export async function install(say = console.log) {
  say('Installing. This takes a minute the first time...');
  mkdirSync(home, { recursive: true });
  for (const f of ['public/core.js', 'public/seed.js', 'public/words.js', 'public/lexicon.js', 'bridge/package.json', 'bridge/package-lock.json', ...['lists', 'cloud', 'alexa', 'files', 'sync', 'run'].map((n) => `bridge/${n}.js`)]) cpSync(join(here, f), join(home, f));
  writeFileSync(join(home, 'package.json'), '{ "private": true, "type": "module" }\n');
  // Not given the keyboard: on Windows, a program that shares it with one waiting for an answer can freeze.
  const code = await new Promise((r) => { spawn('npm ci --ignore-scripts --no-audit --no-fund --loglevel=error', { cwd: join(home, 'bridge'), shell: true, stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', r).on('error', r); });
  if (code !== 0) throw new Error('The install did not finish. Check your internet connection and run this again.');
}
export const autostartCommand = () => `"${process.execPath}" "${join(home, 'bridge', 'run.js')}" start`;

export async function askHousehold(ask, say, old, find = findProject) {
  for (;;) {
    const address = (await ask(`Your app's web address${old ? ` (press Enter to keep ${old.address})` : ', like our-groceries-4f2a1.web.app'}: `)).trim() || old?.address || '';
    let project;
    try { project = await find(address); } catch { say("  I couldn't find your app there. Copy the address from Safari on your phone, or from the Hosting URL line when you published it.\n"); continue; }
    for (;;) {
      const code = core.cleanCode(await ask('Household code (in the app: menu, Live sync), or press Enter to change the address: '));
      if (!code) break;
      const pass = await ask('Passcode (press Enter if you never set one): ');
      const room = await core.roomId(code, pass);
      try { if (await openRoom(project, room).exists()) return { ...project, address, room }; } catch (e) { say(`  ${e.message}\n`); continue; }
      say('  No list found with that code and passcode. Check both and try again.\n');
    }
  }
}

async function main() {
  const io = createInterface({ input: process.stdin, output: process.stdout });
  const ask = (q) => io.question(q);
  const say = (t) => console.log(t);
  const windows = process.platform === 'win32';

  if (process.argv[2] === 'remove') {
    try { await (await import('./run.js')).stop(); } catch { /* not running */ }
    if (windows) try { execFileSync('reg', ['delete', RUN_KEY, '/v', NAME, '/f'], { stdio: 'ignore' }); } catch { /* wasn't there */ }
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    say('Removed. To sign it out of Amazon too, go to Amazon > Account > Devices and deregister "Grocery list".');
    io.close();
    return;
  }

  say(`
This connects your Alexa shopping list to your grocery app.

Before you go on: this is not an official Amazon connection. Amazon doesn't offer one for lists. It signs in
the way the Alexa phone app does and keeps that sign-in on this PC, so anyone who can use this Windows account
could use your Amazon account. Your password passes through this program to Amazon and is not saved.
Press Ctrl+C to stop here.
`);
  const old = readJson(join(dataDir, 'config.json'));
  const config = await askHousehold(ask, say, old);
  await (await import('./run.js')).stop();
  await install(say);
  writeJson(join(dataDir, 'config.json'), config);

  const { openAlexa } = await load('alexa.js');
  const { makeSync } = await load('sync.js');
  const { openBrowser, bridge, start, isRunning } = await load('run.js');
  const room = openRoom(config, config.room);

  say('\nConnecting to Alexa...');
  let alexa;
  await new Promise((ready) => {
    openAlexa({
      data: dataDir, onReady: ready, onChange() {},
      onSignIn(url) {
        say(`\nSign in to the Amazon account your Echo uses. Your browser should open by itself.\nIf it doesn't, open this address on this computer:  ${url}\nUse your email and password, not a passkey.\n`);
        openBrowser(url);
      },
      onError(e) { say(`  That didn't work: ${e.message}\n  Trying again in 10 seconds...`); setTimeout(() => alexa.connect(), 10000); },
    }).then((a) => { alexa = a; });
  });
  say('Signed in to Alexa.\n');

  const sync = makeSync({ alexa, room, data: dataDir });
  const lists = await sync.watched();
  const shops = core.stores((await room.read()).db);
  for (const l of lists) say(`  ${l.label}  ->  ${l.store ? shops.find((s) => s.slug === l.store).name : `${shops[0].name}, unless you usually get it somewhere else`}`);
  if (!lists.length) say("  I couldn't find a shopping list on this account. Is it the account your Echo uses?");
  const waiting = await sync.waiting();
  if (waiting.length) {
    say(`\nAlexa's list has ${waiting.length} on it now: ${waiting.slice(0, 12).map((i) => i.name).join(', ')}${waiting.length > 12 ? '...' : ''}`);
    if (!/^n/i.test((await ask('Add them to your grocery app? (y/n): ')).trim())) say('OK. They will show up in a moment.'); else { sync.leave(waiting); say('OK. I left them alone.'); }
  }
  alexa.stop();

  say('\nLet\'s test it. Say:  "Alexa, add bananas to my shopping list"\nThen watch your phone. Waiting up to 3 minutes...\n');
  let heard;
  const got = new Promise((r) => { heard = r; });
  const test = await bridge({ config, log: () => {}, onAdded: (r) => { say(`  ${r.name} ${r.status === 'added' ? 'went to' : 'is already on the list for'} ${r.shop}`); if (!waiting.some((w) => core.norm(w.name) === core.norm(r.name))) heard(true); } });
  const works = await Promise.race([got, new Promise((r) => { setTimeout(() => r(false), 180000); })]);
  await new Promise((r) => { setTimeout(r, 3000); }); // let it finish checking off
  test.stop();
  say(works ? '\nIt works.' : "\nNothing arrived. Look in the Alexa app: if the item is still on the Shopping list there, copy everything in this window and ask for help with it.");

  if (windows) {
    execFileSync('reg', ['add', RUN_KEY, '/v', NAME, '/t', 'REG_SZ', '/d', autostartCommand(), '/f'], { stdio: 'ignore' });
  }
  start();
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await new Promise((r) => { setTimeout(r, 250); }); up = await isRunning(); }
  if (!up) say(`\nThe background part didn't start. Copy everything in this window and ask for help with it.`);
  else say(`\nIt's now running in the background${windows ? ', and starts by itself when you sign in to Windows' : `. To start it after a restart: ${autostartCommand()}`}.`);
  say(`You can close this window, and delete the folder you downloaded.\nIf something seems off, look in ${join(dataDir, 'bridge.log')}\n`);
  io.close();
  process.exit(0);
}
if (isMain(import.meta.url)) await main().catch((e) => { console.log(`\n${e.message}\n`); process.exit(1); });
