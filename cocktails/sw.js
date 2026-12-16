/* Cocktail bar: keeps the app working offline. The app itself is refreshed whenever the phone is online. */
const CACHE = 'recharge-v3';
const SHELL = ['./', './index.html', './qrcode.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './icon-32.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const same = u.origin === location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(u.hostname) || /cdnjs\.cloudflare\.com$/.test(u.hostname);
  if (!same && !font) return;
  if (same && (r.mode === 'navigate' || u.pathname.endsWith('/index.html'))) {
    // the app page: try the network first so updates arrive, fall back to the saved copy offline
    e.respondWith(fetch(r.url, { cache: 'no-store' }).then(res => { const c = res.clone(); caches.open(CACHE).then(k => k.put('./index.html', c)); return res; }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok || res.type === 'opaque') { const c = res.clone(); caches.open(CACHE).then(k => k.put(r, c)); } return res; })));
});
