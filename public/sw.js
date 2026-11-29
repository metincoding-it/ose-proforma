// OSE Proforma – service worker (çevrimdışı saha desteği)
// - Uygulama kabuğu ve TÜM derleme dosyaları (lazy sayfalar dahil) kurulumda önbelleğe alınır
//   → çatıda / bodrumda internet yokken de uygulama ve PDF üretici açılır.
// - /api/files/* (ürün fotoğrafları, logo, broşür): değişmez dosyalar, önce önbellek.
// - Diğer /api/* istekleri service worker'dan geçmez; çevrimdışı veri uygulama içinde IndexedDB'den okunur.
// Aşağıdaki iki değer derleme sırasında vite eklentisi tarafından doldurulur.
const BUILD = '__BUILD_ID__';
const PRECACHE = self.__PRECACHE__ || [];
const SHELL_CACHE = `ose-shell-${BUILD}`;
const FILE_CACHE = 'ose-files-v1';
const FILE_CACHE_MAX = 600;
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/logo.png', '/fonts/Inter-400Regular.ttf', '/fonts/Inter-600SemiBold.ttf', '/fonts/Inter-700Bold.ttf', '/fonts/Inter-800ExtraBold.ttf'];

async function precacheAll() {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(SHELL);
  // Tek dosya hatası kurulumu bozmasın
  await Promise.all(PRECACHE.map((u) => cache.add(u).catch(() => null)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAll().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== FILE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'precache') event.waitUntil(precacheAll());
});

async function trimFiles() {
  const cache = await caches.open(FILE_CACHE);
  const keys = await cache.keys();
  if (keys.length > FILE_CACHE_MAX) await Promise.all(keys.slice(0, keys.length - FILE_CACHE_MAX).map((k) => cache.delete(k)));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Ürün fotoğrafları ve yüklenen dosyalar: rastgele anahtarlı ve değişmez → önce önbellek
  if (url.pathname.startsWith('/api/files/')) {
    event.respondWith(
      caches.open(FILE_CACHE).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok) {
                cache.put(req, res.clone());
                trimFiles();
              }
              return res;
            })
        )
      )
    );
    return;
  }
  if (url.pathname.startsWith('/api/')) return;

  // Sayfa gezinmeleri: önce ağ (3 sn), olmazsa önbellekteki kabuk
  if (req.mode === 'navigate') {
    event.respondWith(
      new Promise((resolve) => {
        let done = false;
        const fallback = () => caches.match('/').then((r) => r && !done && ((done = true), resolve(r)));
        const t = setTimeout(fallback, 3000);
        fetch(req)
          .then((res) => {
            clearTimeout(t);
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put('/', copy));
            }
            if (!done) {
              done = true;
              resolve(res);
            }
          })
          .catch(() => {
            clearTimeout(t);
            caches.match('/').then((r) => {
              if (!done) {
                done = true;
                resolve(r || Response.error());
              }
            });
          });
      })
    );
    return;
  }

  // Derleme dosyaları, fontlar, ikonlar: önce önbellek
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || /\.(png|svg|webmanifest|ico)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
            }
            return res;
          })
      )
    );
  }
});
