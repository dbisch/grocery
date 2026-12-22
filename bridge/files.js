// Where the bridge lives on this computer, and small file helpers.
import { appendFileSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const home = process.env.GROCERY_HOME || (process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'GroceryAlexa') : join(homedir(), '.grocery-alexa'));
export const dataDir = join(home, 'data');

process.noDeprecation = true; // the Alexa library's notes to its own author, not to you

// Was this file started directly? Windows can spell the same path several ways (c:\\ or C:\\).
export function isMain(url) {
  try {
    const real = (p) => { const r = realpathSync.native(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
    return real(process.argv[1]) === real(fileURLToPath(url));
  } catch { return false; }
}
export const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return undefined; } };
// Written beside the old file and swapped in, so losing power mid-write can't leave half a file.
export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(value), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}
export function logTo(file) {
  mkdirSync(dirname(file), { recursive: true });
  return (text) => {
    try {
      if (statSync(file, { throwIfNoEntry: false })?.size > 300000) renameSync(file, `${file}.old`);
      appendFileSync(file, `${new Date().toLocaleString()}  ${text}\r\n`);
    } catch { /* a log is never worth stopping for */ }
  };
}
