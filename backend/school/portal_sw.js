// Service worker for the parent portal (/portal/): notifications only.
// Pages are not cached, so families always see current fees and results.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data && event.data.text() }; }
    event.waitUntil(self.registration.showNotification(data.title || 'بوابة أولياء الأمور', {
        body: data.body || '',
        dir: 'rtl',
        lang: 'ar',
        icon: '/static/icons/portal-192.png',
        badge: '/static/icons/portal-badge-96.png',
        data: { url: data.url || '/portal' },
        tag: data.url || 'portal',
    }));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = new URL(event.notification.data.url, self.location.origin).href;
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
        const tab = tabs.find((t) => t.url.includes('/portal/'));
        if (tab) return tab.navigate(url).then((t) => (t || tab).focus());
        return self.clients.openWindow(url);
    }));
});
