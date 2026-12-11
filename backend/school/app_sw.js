// Service worker for the website and the school dashboard: lets the app open
// without a connection. It keeps the app itself (the page, scripts, styles,
// fonts), never school data: the dashboard keeps its own copy of the data it
// has shown, per signed-in user, and clears it on sign-out (lib/offline.js).
// The parent portal has its own worker and is left alone.
const SHELL = 'app-shell-v2';
const FONTS = 'app-fonts-v1';
const ASSET_RE = /\/static\/assets\/[^"'\s)]+/g;

const assetsIn = (html) => [...new Set(html.match(ASSET_RE) || [])];

async function cacheShell() {
    const response = await fetch('/', { cache: 'no-store' });
    if (!response.ok) return;
    const html = await response.clone().text();
    const cache = await caches.open(SHELL);
    await cache.put('/', response);
    await Promise.all(assetsIn(html).map((url) => cache.add(url).catch(() => null)));
}

// Old builds' files go once a new page has been seen.
async function pruneAssets(html) {
    const keep = new Set(assetsIn(html));
    const cache = await caches.open(SHELL);
    for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname;
        if (path.startsWith('/static/assets/') && !keep.has(path) && !path.match(/\.(png|jpe?g|svg|webp|woff2?)$/)) {
            await cache.delete(request);
        }
    }
}

self.addEventListener('install', (event) => {
    event.waitUntil(cacheShell().catch(() => null).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
    event.waitUntil(caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith('app-') && k !== SHELL && k !== FONTS).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()));
});

async function page(request) {
    try {
        const response = await fetch(request);
        if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) {
            const copy = response.clone();
            const cache = await caches.open(SHELL);
            await cache.put('/', copy.clone());
            copy.text().then(pruneAssets).catch(() => null);
        }
        return response;
    } catch {
        // Every route is the same app page; the app shows its saved data.
        // Only this worker's own cache: other apps may have used this origin.
        return (await (await caches.open(SHELL)).match('/')) || Response.error();
    }
}

async function cacheFirst(request, name) {
    const cache = await caches.open(name);
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
    return response;
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
        event.respondWith(cacheFirst(request, FONTS));
        return;
    }
    if (url.origin !== self.location.origin) return;
    const path = url.pathname;
    // Data, uploads and the parent portal always go to the network.
    if (path.startsWith('/api/') || path.startsWith('/media/') || path.startsWith('/portal')) return;
    if (request.mode === 'navigate') {
        event.respondWith(page(request));
    } else if (path.startsWith('/static/')) {
        event.respondWith(cacheFirst(request, SHELL));
    }
});
