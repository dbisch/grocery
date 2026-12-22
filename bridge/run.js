// The part that keeps running. `node run.js start` runs it in the background, `stop` ends it.
import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openAlexa } from './alexa.js';
import { openRoom } from './cloud.js';
import { dataDir, isMain, logTo, readJson } from './files.js';
import { keepGoing, makeSync } from './sync.js';

const ME = fileURLToPath(import.meta.url);
const PORT = Number(process.env.GROCERY_PORT) || 47321; // held while running, so there is only ever one

export function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
}
export const start = () => spawn(process.execPath, [ME, 'run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
export const isRunning = () => new Promise((r) => { const s = connect(PORT, '127.0.0.1', () => { s.destroy(); r(true); }).on('error', () => r(false)); });
export async function stop() {
  await new Promise((r) => { const s = connect(PORT, '127.0.0.1', () => s.end('stop')).on('error', r).on('close', r); });
  for (let i = 0; i < 50 && await isRunning(); i++) await new Promise((r) => { setTimeout(r, 100); });
}

export async function bridge({ config, data = dataDir, log, onAdded, onSignIn = openBrowser, make }) {
  let loop = null;
  let sync = null;
  let retry = null;
  let wait = 1; // minutes, doubling while Amazon keeps saying no
  const reconnect = () => { loop?.stop(); loop = null; clearTimeout(retry); retry = setTimeout(() => alexa.connect(), wait * 60000); wait = Math.min(30, wait * 2); };
  const alexa = await openAlexa({
    data, make,
    onReady() {
      clearTimeout(retry);
      log('Connected to Alexa');
      sync ||= makeSync({ alexa, room: openRoom(config, config.room), data, log, onAdded });
      loop ||= keepGoing({ log, live: alexa.live, pass: () => sync.pass().then(() => { wait = 1; }, (e) => {
        // The library gives up once Amazon has ended the sign-in. Connecting again opens the sign-in page.
        if (/renew unsuccessful|401|no csrf/i.test(e.message)) reconnect();
        throw e;
      }) });
    },
    onSignIn(url) { loop?.stop(); loop = null; log(`Amazon needs you to sign in again. Opening ${url} in your browser.`); onSignIn(url); },
    onChange: () => loop?.nudge(),
    onError(e) { log(`Can't reach Alexa: ${e.message}. Trying again in ${wait} min.`); reconnect(); },
  });
  return { alexa, stop() { clearTimeout(retry); loop?.stop(); alexa.stop(); } };
}

async function main() {
  const log = logTo(join(dataDir, 'bridge.log'));
  const config = readJson(join(dataDir, 'config.json'));
  if (!config?.room) { log('Not set up yet'); return; }
  const lock = createServer((s) => { s.on('error', () => {}).on('data', (d) => { if (String(d) === 'stop') { log('Stopped'); process.exit(0); } }); });
  lock.on('error', () => process.exit(0)); // already running
  lock.listen(PORT, '127.0.0.1', async () => {
    process.on('uncaughtException', (e) => { log(`Something broke: ${e.stack}`); lock.close(); setTimeout(() => { start(); process.exit(1); }, 60000); });
    log('Started');
    await bridge({ config, log });
  });
}
if (isMain(import.meta.url)) {
  if (process.argv[2] === 'start') start(); else if (process.argv[2] === 'stop') await stop(); else await main();
}
