/**
 * Working without a connection (the app itself is kept by /app-sw.js).
 *
 * Reading: every successful GET is copied to this device, under the school
 * and stage it was asked for. Offline, a page gets its last copy and the
 * banner says when it was saved. The copy is cleared on sign-out and when
 * another account signs in.
 *
 * Writing: only entries that are safe to send later are kept and sent when
 * the connection returns. A score is "set this student's mark to X", so
 * sending it twice gives the same result. Payments, receipts, enrolment and
 * the rest are numbered or checked by the server at the moment they happen,
 * so they need a connection and say so.
 */

const DATA = 'school-data-v1';
const QUEUE_KEY = 'offlineQueue';
export const OFFLINE_EVENT = 'offlinestatechange';

// Endpoints whose POST can wait: entering scores on an exam's grade sheet.
const QUEUEABLE = [/^\/exams\/\d+\/scores\/$/];
export const canQueue = (endpoint) => QUEUEABLE.some((re) => re.test(endpoint));

const hasCaches = () => typeof caches !== 'undefined';
let savedAt = null;  // set while the screen shows a saved copy
let userId = null;

const announce = () => window.dispatchEvent(new Event(OFFLINE_EVENT));

export const dataKey = (endpoint, headers = {}) =>
    `/__offline__/${encodeURIComponent(headers['X-School'] || '-')}/${encodeURIComponent(headers['X-Stage'] || '-')}${endpoint}`;

export async function remember(key, data) {
    if (!hasCaches()) return;
    try {
        const cache = await caches.open(DATA);
        await cache.put(key, new Response(JSON.stringify({ at: Date.now(), data }), {
            headers: { 'Content-Type': 'application/json' },
        }));
    } catch { /* storage full or blocked: work online only */ }
    if (savedAt !== null) { savedAt = null; announce(); }
}

export async function recall(key) {
    if (!hasCaches()) return null;
    try {
        const hit = await (await caches.open(DATA)).match(key);
        if (!hit) return null;
        const entry = await hit.json();
        savedAt = Math.min(savedAt ?? entry.at, entry.at);
        announce();
        return entry;
    } catch {
        return null;
    }
}

/** Sign-out, or another account signing in on this device. */
export async function forgetData() {
    savedAt = null;
    if (hasCaches()) await caches.delete(DATA).catch(() => null);
    announce();
}

// ------------------------------------------------------------------ queue

const readQueue = () => {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch { return []; }
};
const writeQueue = (items) => { localStorage.setItem(QUEUE_KEY, JSON.stringify(items)); announce(); };

/** `about` names what the entry is for and where to fix it: {label, link}. */
export function enqueue(endpoint, method, body, headers, about = {}) {
    const item = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        user: userId, endpoint, method, body, label: about.label, link: about.link,
        headers: { 'X-School': headers['X-School'], 'X-Stage': headers['X-Stage'] },
        at: Date.now(),
    };
    writeQueue([...readQueue(), item]);
    return item;
}

/** This account's entries waiting to be sent (with `error` once the server refused one). */
export const pending = () => readQueue().filter((i) => i.user === userId);

/** Scores waiting for one exam, so its sheet shows them. */
export const pendingScores = (examId) => pending()
    .filter((i) => i.endpoint === `/exams/${examId}/scores/` && !i.error)
    .flatMap((i) => JSON.parse(i.body).scores);

export const discard = (id) => writeQueue(readQueue().filter((i) => i.id !== id));

/** Send a refused entry again (after fixing what the server objected to). */
export function retry(api, id) {
    writeQueue(readQueue().map((i) => (i.id === id ? { ...i, error: undefined } : i)));
    return flush(api);
}

// ------------------------------------------------------------------ drafts

// Scores typed on a grade sheet but not saved yet, kept per user and exam so
// that leaving the page, a reload or a dead battery loses nothing. They stay
// on the device like the queue does, and are dropped after two weeks.
const DRAFT_PREFIX = 'sheetDraft:';
const DRAFT_DAYS = 14;
const draftKey = (examId) => `${DRAFT_PREFIX}${userId}:${examId}`;

export function readDraft(examId) {
    if (!userId) return null;
    try {
        const draft = JSON.parse(localStorage.getItem(draftKey(examId)));
        if (draft && Date.now() - draft.at < DRAFT_DAYS * 86_400_000) return draft.values;
    } catch { /* unreadable: start clean */ }
    localStorage.removeItem(draftKey(examId));
    return null;
}

export function writeDraft(examId, values) {
    if (!userId) return;
    if (!Object.keys(values).length) { localStorage.removeItem(draftKey(examId)); return; }
    try {
        localStorage.setItem(draftKey(examId), JSON.stringify({ at: Date.now(), values }));
    } catch { /* storage full: the page still warns before closing */ }
}

let flushing = null;

/** Send waiting entries in order; stop at the first network failure. */
export function flush(api) {
    if (flushing || !userId || !navigator.onLine) return flushing;
    flushing = (async () => {
        for (const item of pending().filter((i) => !i.error)) {
            try {
                await api.request(item.endpoint, {
                    method: item.method, body: item.body, headers: item.headers, fromQueue: true,
                });
                writeQueue(readQueue().filter((i) => i.id !== item.id));
            } catch (err) {
                if (err.offline || err.message === 'Session expired') break;
                const refused = err.status >= 400 && err.status < 500;
                // Refused (e.g. the exam was approved meanwhile): keep it to show and
                // let the user retry or discard it. A server fault is temporary: keep
                // it waiting, note why, and stop so later entries keep their order.
                writeQueue(readQueue().map((i) => (i.id === item.id
                    ? (refused ? { ...i, error: err.message, failed: undefined } : { ...i, failed: Date.now() })
                    : i)));
                if (!refused) break;
            }
        }
    })().finally(() => { flushing = null; });
    return flushing;
}

export function startOffline(api, id) {
    userId = id;
    announce();
    flush(api);
}

let listening = false;
export function watchConnection(api) {
    if (listening) return;
    listening = true;
    window.addEventListener('online', () => { announce(); flush(api); });
    window.addEventListener('offline', announce);
    setInterval(() => flush(api), 60_000);
    if ('serviceWorker' in navigator && !window.location.pathname.startsWith('/portal')) {
        window.addEventListener('load', () => navigator.serviceWorker.register('/app-sw.js', { scope: '/' }).catch(() => null));
    }
}

export const offlineState = () => ({
    online: navigator.onLine,
    savedAt,
    pending: pending(),
});
