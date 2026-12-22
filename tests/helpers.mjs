import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';

export const { chromium, devices } = createRequire(import.meta.url)('playwright');
export const phone = { ...devices['iPhone 13'], defaultBrowserType: undefined };

export async function serve(port) {
  const p = spawn(process.execPath, [new URL('../scripts/serve.js', import.meta.url).pathname], { env: { ...process.env, PORT: port }, stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => p.kill());
  await once(p.stdout, 'data');
  return { url: `http://localhost:${port}/`, stop: () => p.kill() };
}
let failed = 0;
let bail = false;
export const stopOnFailure = () => { bail = true; };
export async function emulatorUp() {
  try { await fetch('http://127.0.0.1:8080/', { signal: AbortSignal.timeout(3000) }); } catch { console.log('Firestore emulator is not running on port 8080'); process.exit(1); }
}
export async function step(name, fn) {
  const t = Date.now();
  try { await fn(); console.log(`ok   ${name} (${Date.now() - t}ms)`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.stack).split('\n').slice(0, 6).join('\n     ')}`); if (bail) process.exit(1); }
}
export const finish = () => { console.log(failed ? `${failed} failed` : 'all passed'); process.exitCode = failed ? 1 : 0; };
export async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`timed out: ${what}`); await new Promise((r) => { setTimeout(r, 60); }); }
}
// Names on the visible list, in order, with zone headings.
export const listed = (page) => page.$$eval('.route .txt', (els) => els.map((e) => e.firstChild.textContent));
