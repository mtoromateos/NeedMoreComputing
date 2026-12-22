// Guarda el juego entero para que funcione sin conexión. Con conexión siempre pide la versión
// nueva a la red; la copia guardada solo se usa si no hay red.
const CACHE = 'data-center-1';
const ASSETS = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'js/art.js',
  'js/guide.js',
  'js/main.js',
  'js/outside.js',
  'js/progress.js',
  'js/rack.js',
  'js/route.js',
  'js/scenes.js',
  'js/sim.js',
  'js/sound.js',
  'js/install.js',
  'fonts/archivo-narrow.woff2',
  'fonts/archivo.woff2',
  'icons/apple-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(a => new Request(a, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('data-center-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(r, copy))); }
    return res;
  }).catch(async () => (await caches.match(r, { ignoreSearch: true })) ?? Response.error()));
});
