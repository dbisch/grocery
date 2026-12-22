// The shared list, read and written through Firestore's plain web API.
import * as core from '../public/core.js';

const enc = (v) => (v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } }
    : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } }
      : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v });
const dec = (v) => ('stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? Number(v.doubleValue)
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(dec)
    : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) : null);

// The app's web address is all we need: Firebase Hosting serves the project's settings from it.
export async function findProject(address) {
  const host = String(address).trim().replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase();
  if (!host) throw new Error('empty');
  const res = await fetch(`https://${host.includes('.') ? host : `${host}.web.app`}/__/firebase/init.json`, { signal: AbortSignal.timeout(15000) });
  const c = res.ok ? await res.json().catch(() => null) : null;
  if (!c?.projectId) throw new Error('not found');
  return { projectId: c.projectId, apiKey: c.apiKey };
}

export function openRoom({ projectId, apiKey, emulator }, room) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const base = `${emulator ? `http://${emulator.host}:${emulator.port}` : 'https://firestore.googleapis.com'}/v1/`;
  async function call(path, body) {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000),
      headers: { 'content-type': 'application/json', ...(apiKey && { 'x-goog-api-key': apiKey }) },
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(`The shared list refused the request (${out.error?.status || res.status})`), { status: out.error?.status });
    return out;
  }
  const exists = async () => !!(await call(`${root}/rooms/${room}/r?pageSize=1`)).documents?.length;

  async function read() {
    const recs = {};
    const seen = {};
    let page = '';
    do {
      const out = await call(`${root}/rooms/${room}/r?pageSize=300${page && `&pageToken=${encodeURIComponent(page)}`}`);
      for (const d of out.documents || []) {
        const id = d.name.slice(d.name.lastIndexOf('/') + 1);
        seen[id] = d.updateTime;
        const rec = core.cleanRec(id, dec({ mapValue: { fields: d.fields } }));
        if (rec) recs[id] = rec;
      }
      page = out.nextPageToken || '';
    } while (page);
    const db = core.newDb();
    core.mergeInto(db, recs);
    return { db, seen };
  }

  // Change the list and save it in one step. If a phone changed the same item in between, start over with its version.
  async function update(change) {
    for (let tries = 0; ; tries++) {
      const { db, seen } = await read();
      const before = { ...db.recs };
      const result = change(db);
      const ids = Object.keys(db.recs).filter((id) => db.recs[id] !== before[id]);
      if (!ids.length) return { db, result };
      try {
        await call(`${root}:commit`, { writes: ids.map((id) => ({
          update: { name: `${root}/rooms/${room}/r/${id}`, fields: { f: enc(db.recs[id].f), t: enc(db.recs[id].t) } },
          currentDocument: seen[id] ? { updateTime: seen[id] } : { exists: false },
        })) });
        return { db, result };
      } catch (e) {
        if (tries >= 5 || !['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED', 'NOT_FOUND'].includes(e.status)) throw e;
        await new Promise((r) => { setTimeout(r, 200 * 2 ** tries * (0.5 + Math.random())); });
      }
    }
  }
  return { exists, read, update };
}
