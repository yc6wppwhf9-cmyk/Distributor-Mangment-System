const CACHE_NAME = 'priority-portal-v3-dynamic';
const urlsToCache = [
    '/manifest.json',
    '/Priority Logo.png',
    '/pdf logo.png'
];

// Install: Cache core assets and skipWaiting
self.addEventListener('install', event => {
    self.skipWaiting(); // Force activation immediately
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => {
                console.log('Opened cache');
                return cache.addAll(urlsToCache);
            })
    );
});

// Activate: Clean up old caches and claim clients
self.addEventListener('activate', event => {
    const cacheWhitelist = [CACHE_NAME];
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheWhitelist.indexOf(cacheName) === -1) {
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});

// Fetch: Network First for HTML, Stale-While-Revalidate for others
self.addEventListener('fetch', event => {
    const request = event.request;

    // Navigation (HTML): Network First => Cache Fallback
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then(response => {
                    return response;
                })
                .catch(() => {
                    return caches.match(request) || caches.match('/index.html');
                })
        );
        return;
    }

    // API/XHR/fetch calls (e.g. GET /products) have no `destination` — always hit the
    // network for these so stock/price changes show up immediately instead of being
    // served from an indefinitely stale cache.
    if (!request.destination) {
        event.respondWith(fetch(request));
        return;
    }

    // Assets: Stale-While-Revalidate
    event.respondWith(
        caches.match(request).then(cachedResponse => {
            const fetchPromise = fetch(request).then(networkResponse => {
                // Check if valid response
                if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
                    return networkResponse;
                }
                const responseToCache = networkResponse.clone();
                caches.open(CACHE_NAME).then(cache => {
                    cache.put(request, responseToCache);
                });
                return networkResponse;
            }).catch(() => {
                // Network failed, nothing to do if cache missed too
            });
            return cachedResponse || fetchPromise;
        })
    );
});
