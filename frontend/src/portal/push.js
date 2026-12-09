/**
 * Portal notifications (Web Push) and "add to home screen" support.
 * The service worker lives at /portal-sw.js and controls /portal/ only.
 */
import portalApi from './api';

const SW_URL = '/portal-sw.js';

export const pushSupported = () =>
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandalone = () =>
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function registerWorker() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.register(SW_URL, { scope: '/portal/' }).catch(() => null);
}

/** Point the page at this school's manifest and icons, for "add to home screen". */
export function setSchoolManifest(slug, color) {
    const set = (rel, href, extra = {}) => {
        let el = document.head.querySelector(`link[rel="${rel}"]`);
        if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
        el.href = href;
        Object.entries(extra).forEach(([k, v]) => el.setAttribute(k, v));
    };
    set('manifest', `/api/portal/schools/${encodeURIComponent(slug)}/manifest.webmanifest`);
    set('apple-touch-icon', '/static/icons/apple-touch-icon.png');
    let meta = document.head.querySelector('meta[name="theme-color"]');
    if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
    meta.content = color;
}

function keyBytes(base64) {
    const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

async function currentSubscription() {
    const reg = await navigator.serviceWorker.getRegistration('/portal/');
    return reg ? reg.pushManager.getSubscription() : null;
}

/** 'unsupported' | 'install' (iPhone outside the home-screen app) | 'denied' | 'off' | 'on' */
export async function pushState() {
    if (!pushSupported()) return isIos() && !isStandalone() ? 'install' : 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    const sub = await currentSubscription();
    if (!sub) return 'off';
    const { subscribed } = await portalApi.pushStatus(sub.endpoint);
    return subscribed ? 'on' : 'off';
}

export async function enablePush() {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
    const reg = (await registerWorker()) || (await navigator.serviceWorker.ready);
    await navigator.serviceWorker.ready;
    const { key } = await portalApi.pushStatus();
    let sub = await reg.pushManager.getSubscription();
    // A subscription made for an older server key is replaced.
    const current = sub?.options?.applicationServerKey;
    if (sub && current) {
        const a = new Uint8Array(current);
        const b = keyBytes(key);
        if (a.length !== b.length || a.some((v, i) => v !== b[i])) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    await portalApi.pushSubscribe(sub.toJSON());
    return 'on';
}

/** Stop notifications on this browser (also used when signing out). */
export async function disablePush() {
    if (!pushSupported()) return;
    const sub = await currentSubscription().catch(() => null);
    if (!sub) return;
    await portalApi.pushUnsubscribe(sub.endpoint).catch(() => {});
    await sub.unsubscribe().catch(() => {});
}
