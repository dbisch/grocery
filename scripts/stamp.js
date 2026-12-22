// Stamps the app with a hash of its files, so phones notice a new version after a deploy.
// `node scripts/stamp.js --check` only reports whether the stamp is current.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const hash = createHash('sha256');
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !['sw.js', 'version.js'].includes(f.name))
  .map((f) => `${f.parentPath ?? f.path}/${f.name}`).sort();
for (const f of files) hash.update(readFileSync(f));
const version = hash.digest('hex').slice(0, 10);
const sw = `${root}sw.js`;
const src = readFileSync(sw, 'utf8');
if (process.argv[2] === '--check') {
  const ok = src.includes(`'${version}'`) && readFileSync(`${root}version.js`, 'utf8').includes(`'${version}'`);
  console.log(ok ? `app version ${version}` : `the stamp is out of date (should be ${version})`);
  process.exit(ok ? 0 : 1);
}
// Never publish a file that phones couldn't run.
for (const f of files) if (/\.js$/.test(f) && !f.includes('vendor')) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
writeFileSync(sw, src.replace(/const VERSION = '[^']*'/, `const VERSION = '${version}'`));
writeFileSync(`${root}version.js`, `// Written by scripts/stamp.js on every deploy.\nexport default { id: '${version}', published: ${Date.now()} };\n`);
console.log(`app version ${version}`);
