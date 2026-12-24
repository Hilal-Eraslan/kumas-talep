/* Uygulama dosyalarını internetsiz açılış için saklar. Kayıtlar burada değil, IndexedDB'dedir. */
const PRE = 'kumas-talep-', C = PRE + 'v1';
const F = ['./', 'index.html', 'style.css', 'app.js', 'exceljs.min.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
// Aynı adresteki diğer uygulamaların önbelleğine dokunma
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith(PRE) && n !== C).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('surum.json') || u.searchParams.has('taze')) return;
  e.respondWith((async () => {
    const c = await caches.open(C), old = await c.match(e.request, { ignoreSearch: true });
    if (old && u.pathname.endsWith('exceljs.min.js')) return old;
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!old) return net;
    net.catch(() => {});
    return Promise.race([net.then(r => r.ok ? r : old).catch(() => old), new Promise(ok => setTimeout(ok, 2500, old))]);
  })());
});
