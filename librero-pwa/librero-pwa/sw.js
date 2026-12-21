/* Service worker: guarda la app para abrirla sin conexión. Sube VERSION al publicar cambios. */
const VERSION = 'v5';
const CACHE = 'librero-' + VERSION;
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.webmanifest', 'css/app.css',
  'js/util.js', 'js/store.js', 'js/sync-ui.js', 'js/marks.js', 'js/translate.js', 'js/pdf-reader.js', 'js/epub.js', 'js/notes.js', 'js/book.js', 'js/app.js',
  'vendor/pdf.min.js', 'vendor/pdf.worker.min.js', 'vendor/jszip.min.js', 'vendor/supabase.js',
  'fonts/hanken-grotesk-latin-400-normal.woff2', 'fonts/hanken-grotesk-latin-500-normal.woff2', 'fonts/hanken-grotesk-latin-600-normal.woff2', 'fonts/hanken-grotesk-latin-700-normal.woff2',
  'fonts/spectral-latin-400-normal.woff2', 'fonts/spectral-latin-400-italic.woff2', 'fonts/spectral-latin-600-normal.woff2', 'fonts/spectral-latin-600-italic.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('librero-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Primero lo guardado (rápido y sin conexión); en segundo plano se renueva para la próxima vez */
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(r, { ignoreSearch: true }) || (r.mode === 'navigate' ? await cache.match('index.html') : null);
    const net = fetch(r).then((res) => { if (res && res.ok) cache.put(r, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || new Response('Sin conexión', { status: 503 });
  })());
});
