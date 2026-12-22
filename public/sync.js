// Live sync through Firestore. One document per record at rooms/<room>/r/<record id>.
//
// The phone's own copy is always the working copy. This file only (1) merges whatever the
// server has into it and (2) sends fields the server is missing or has older values for.
// Writes are read-merge-write transactions, so a phone that has been offline for an hour
// can never overwrite something newer.
import { cleanRec, mergeRec, newerFields } from './core.js';

let app = null;
async function connect(config) {
  const fs = await import('./vendor/firestore.js');
  if (!app) {
    const { emulator, ...options } = config;
    app = { fs, db: fs.initializeFirestore(fs.initializeApp(options), { localCache: fs.memoryLocalCache() }) };
    if (emulator) fs.connectFirestoreEmulator(app.db, emulator.host, emulator.port);
  }
  return app;
}

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => { setTimeout(() => no(new Error('timeout')), ms); })]);

// Does anyone use this room yet? Catches a mistyped code or passcode.
export async function roomExists(config, room) {
  const { fs, db } = await connect(config);
  const snap = await timeout(fs.getDocsFromServer(fs.query(fs.collection(db, 'rooms', room, 'r'), fs.limit(1))), 15000);
  return !snap.empty;
}

export function startSync({ config, room, getRecs, apply, onStatus }) {
  const server = {}; // last known server copy of each record
  let ctx = null;
  let ready = false; // true once we have seen the server's real contents
  let busy = false;
  let stopped = false;
  let unsub = null;
  let timer = null;
  let fails = 0;
  let hiddenAt = 0;

  const later = (ms, fn) => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  const pending = () => Object.entries(getRecs()).filter(([id, r]) => newerFields(r, server[id]).length).map(([id]) => id);

  async function listen() {
    try {
      ctx = await connect(config);
    } catch {
      if (!stopped) { onStatus('offline'); later(5000, listen); }
      return;
    }
    if (stopped) return;
    const { fs, db } = ctx;
    unsub = fs.onSnapshot(fs.collection(db, 'rooms', room, 'r'), { includeMetadataChanges: true }, (snap) => {
      const incoming = {};
      for (const ch of snap.docChanges()) {
        const rec = ch.type === 'removed' ? null : cleanRec(ch.doc.id, ch.doc.data());
        if (rec) { server[ch.doc.id] = rec; incoming[ch.doc.id] = rec; }
      }
      if (Object.keys(incoming).length) apply(incoming);
      if (snap.metadata.fromCache) { ready = false; onStatus(navigator.onLine ? 'connecting' : 'offline'); return; }
      ready = true;
      push();
    }, (err) => {
      ready = false;
      onStatus('error', err.code === 'permission-denied' ? 'Firebase refused access. Deploy firestore.rules again.' : err.code);
      later(30000, listen);
    });
  }

  async function push() {
    if (!ready || busy || stopped) return;
    const ids = pending();
    if (!ids.length) { onStatus('live'); return; }
    busy = true;
    onStatus('sending');
    try {
      const { fs, db } = ctx;
      const batch = ids.slice(0, 100);
      const merged = await timeout(fs.runTransaction(db, async (tx) => {
        const refs = batch.map((id) => fs.doc(db, 'rooms', room, 'r', id));
        const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
        const recs = getRecs();
        return batch.map((id, i) => {
          const theirs = snaps[i].exists() ? cleanRec(id, snaps[i].data()) : null;
          const both = mergeRec(theirs, recs[id]);
          if (both !== theirs) tx.set(refs[i], { f: both.f, t: both.t });
          return both;
        });
      }), 20000);
      const incoming = {};
      batch.forEach((id, i) => { server[id] = mergeRec(server[id], merged[i]); incoming[id] = merged[i]; });
      apply(incoming);
      fails = 0;
      busy = false;
      push();
    } catch (err) {
      busy = false;
      fails++;
      if (err?.code === 'permission-denied') onStatus('error', 'Firebase refused a change. Deploy firestore.rules again.');
      else onStatus('offline');
      later(Math.min(30000, 1000 * 2 ** fails), push);
    }
  }

  // iPhones freeze a backgrounded app's connection, so force a fresh one on return.
  const wake = async () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (ctx && hiddenAt && Date.now() - hiddenAt > 20000) {
      try { await ctx.fs.disableNetwork(ctx.db); await ctx.fs.enableNetwork(ctx.db); } catch { /* the SDK retries by itself */ }
    }
    push();
  };
  const online = () => { fails = 0; if (ready) push(); else onStatus('connecting'); };
  const offline = () => onStatus('offline');
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);

  onStatus(navigator.onLine ? 'connecting' : 'offline');
  listen();

  return {
    push: () => { if (!navigator.onLine) onStatus('offline'); else push(); },
    stop() {
      stopped = true;
      clearTimeout(timer);
      unsub?.();
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
    },
  };
}
