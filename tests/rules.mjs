// Checks firestore.rules against the emulator. Runs as part of: npm run test:sync
import assert from 'node:assert/strict';
import { step, finish, emulatorUp } from './helpers.mjs';

await emulatorUp();
await step('rules: rooms cannot be listed, junk cannot be written, nothing else is open', async () => {
  const base = 'http://127.0.0.1:8080/v1/projects/demo-grocery/databases/(default)/documents';
  const get = async (p) => (await fetch(`${base}/${p}`)).status;
  const put = async (p, fields) => (await fetch(`${base}/${p}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields }) })).status;
  const room = 'a'.repeat(64);
  const map = { mapValue: { fields: {} } };
  assert.equal(await get('rooms'), 403);
  assert.equal(await get('other/x'), 403);
  assert.equal(await get(`rooms/${room}/r`), 200);
  assert.equal(await get('rooms/short/r'), 403);
  assert.equal(await put(`rooms/${room}/r/i:w:x`, { f: map, t: map }), 200);
  assert.equal(await put(`rooms/${room}/r/i:w:x`, { f: map, t: map, x: map }), 403);
  assert.equal((await fetch(`${base}/rooms/${room}/r/i:w:x`, { method: 'DELETE' })).status, 403);
  const q = await fetch(`${base}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'r', allDescendants: true }] } }) });
  assert.equal(q.status, 403);
});
finish();
