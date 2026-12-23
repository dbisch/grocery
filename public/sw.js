// Keeps the whole app on the phone so it opens with no signal.
// VERSION is stamped by scripts/stamp.js on every deploy.
const VERSION = '6f4067048f';
const CACHE = `grocery-${VERSION}`;
const FILES = ['./', 'style.css', 'app.js', 'core.js', 'words.js', 'lexicon.js', 'seed.js', 'look.js', 'motion.js', 'icons.js', 'sync.js', 'config.js', 'version.js', 'vendor/firestore.js',
  'fonts/host-grotesk.woff2', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('grocery-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/__/')) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
