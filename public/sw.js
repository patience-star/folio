const CACHE_NAME = 'folio-cache-v19';
const SHARE_CACHE_NAME = 'folio-share-inbox';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './icon.svg',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Intercept Android/PWA Web Share Target POST requests (images, PDFs, docs, links, text)
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get('title') || '');
          const text = String(formData.get('text') || '');
          const sharedUrl = String(formData.get('url') || '');
          const files = formData.getAll('media').filter((v) => v instanceof File);

          const shareCache = await caches.open(SHARE_CACHE_NAME);
          const metaFiles = [];
          for (let i = 0; i < files.length; i++) {
            const f = files[i];
            const key = `./__shared_file_${i}`;
            await shareCache.put(
              key,
              new Response(f, {
                headers: {
                  'Content-Type': f.type || 'application/octet-stream',
                  'X-File-Name': encodeURIComponent(f.name || `shared-${i}`),
                },
              })
            );
            metaFiles.push({ key, name: f.name, type: f.type });
          }

          await shareCache.put(
            './__shared_meta.json',
            new Response(
              JSON.stringify({ title, text, url: sharedUrl, files: metaFiles }),
              { headers: { 'Content-Type': 'application/json' } }
            )
          );
        } catch {
          // Proceed to redirect cleanly even if formData parsing fails
        }
        return Response.redirect('./?shared_inbox=1', 303);
      })()
    );
    return;
  }

  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
  );
});
