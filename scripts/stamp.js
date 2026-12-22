// Stamps sw.js with a hash of the app's files, so phones pick up a new version after a deploy.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const hash = createHash('sha256');
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => `${f.parentPath ?? f.path}/${f.name}`).sort();
for (const f of files) hash.update(readFileSync(f));
const sw = `${root}sw.js`;
const src = readFileSync(sw, 'utf8');
const version = hash.digest('hex').slice(0, 10);
writeFileSync(sw, src.replace(/const VERSION = '[^']*'/, `const VERSION = '${version}'`));
console.log(`app version ${version}`);
