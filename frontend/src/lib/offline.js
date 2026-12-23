/**
 * Working without a connection (the app itself is kept by /app-sw.js).
 *
 * Reading: every successful GET is copied to this device, under the school
 * and stage it was asked for. Offline, a page gets its last copy and the
 * banner says when it was saved. The copy is cleared on sign-out and when
 * another account signs in.
 *
 * Writing: only entries that are safe to send later are kept and sent when
 * the connection returns. A score is "set this student's mark to X" (and
 * attendance "set this student's day to X"), so sending it twice gives the
 * same result. A payment carries its attempt key, so the server records it
 * once however often it is sent; until then the family holds a temporary slip
 * (lib/slips.js) and the server alone numbers the receipt. Enrolment and the
 * rest need a connection and say so.
 */
import { isMoney, keepSent, sentSlips, slipOf, withSlip } from './slips';

const DATA = 'school-data-v1';
const QUEUE_KEY = 'offlineQueue';
export const OFFLINE_EVENT = 'offlinestatechange';

// Endpoints whose POST can wait: an exam's grade sheet, a class's daily register, and one student's payment.
const QUEUEABLE = [/^\/exams\/\d+\/scores\/$/, /^\/attendance\/save\/$/];
export const canQueue = (endpoint) => isMoney({ endpoint }) || QUEUEABLE.some((re) => re.test(endpoint));

const hasCaches = () => typeof caches !== 'undefined';
// The saved copies on screen, by request (key -> when saved). One request
// succeeding clears only its own entry: a fresh family list must not hide
// that the student's balance beside it is an older copy.
const shown = new Map();
const oldestShown = () => (shown.size ? Math.min(...shown.values()) : null);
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
    if (shown.delete(key)) announce();
}

/** When `data` came from this device's saved copy: its time, else null. */
const SAVED = Symbol('savedAt');
export const savedAtOf = (data) => (data && typeof data === 'object' ? data[SAVED] ?? null : null);

/** A new screen: what the previous one showed from saved copies no longer matters. */
export function newScreen() {
    if (shown.size) { shown.clear(); announce(); }
}

/** When this device last saved a copy, without showing it. */
export async function savedWhen(key) {
    if (!hasCaches()) return null;
    try {
        const hit = await (await caches.open(DATA)).match(key);
        return hit ? (await hit.json()).at : null;
    } catch {
        return null;
    }
}

export async function recall(key) {
    if (!hasCaches()) return null;
    try {
        const hit = await (await caches.open(DATA)).match(key);
        if (!hit) return null;
        const entry = await hit.json();
        shown.set(key, entry.at);
        announce();
        // Tagged so a screen can say which of its parts is an older copy.
        if (entry.data && typeof entry.data === 'object') {
            Object.defineProperty(entry.data, SAVED, { value: entry.at, enumerable: false });
        }
        return entry;
    } catch {
        return null;
    }
}

/** Sign-out, or another account signing in on this device. */
export async function forgetData() {
    shown.clear();
    if (hasCaches()) await caches.delete(DATA).catch(() => null);
    announce();
}

// ------------------------------------------------------------------ queue

const readQueue = () => {
    try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch { return []; }
};
const writeQueue = (items) => { localStorage.setItem(QUEUE_KEY, JSON.stringify(items)); announce(); };

/**
 * `about` names what the entry is for and where to fix it: {label, link}, and
 * for a payment what its slip prints ({paper}). Throws when the device cannot
 * keep it, so the person is not told it was saved.
 */
export function enqueue(endpoint, method, plainBody, headers, about = {}) {
    const money = isMoney({ endpoint });
    const body = money ? withSlip(plainBody) : plainBody;
    // A refused slip that was corrected while offline takes its own place back.
    const { slip } = money ? JSON.parse(body) : {};
    const earlier = money && readQueue().find((i) => i.user === userId && isMoney(i) && slipOf(i).slip === slip);
    if (money) navigator.storage?.persist?.().catch(() => null);  // ask the browser not to clear it
    const item = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        user: userId, endpoint, method, body, label: about.label, link: about.link,
        headers: { 'X-School': headers['X-School'], 'X-Stage': headers['X-Stage'] },
        at: earlier?.at || Date.now(), paper: about.paper,
    };
    writeQueue([...readQueue().filter((i) => i.id !== earlier?.id), item]);
    return item;
}

/** This account's entries waiting to be sent (with `error` once the server refused one). */
export const pending = () => readQueue().filter((i) => i.user === userId);

/** This account's money waiting on this device. */
export const waitingSlips = () => pending().filter(isMoney).map(slipOf);
export const takenSlips = () => sentSlips(userId);

/** A refused slip recorded after someone corrected it: it leaves the queue with its receipt. */
export function settle(slip, result) {
    keepSent(userId, slip, result);
    discard(slip.id);
}

/** Scores waiting for one exam, so its sheet shows them. */
export const pendingScores = (examId) => pending()
    .filter((i) => i.endpoint === `/exams/${examId}/scores/` && !i.error)
    .flatMap((i) => JSON.parse(i.body).scores);

/** Attendance waiting for one day: {enrollment: status}. */
export const pendingAttendance = (date) => Object.fromEntries(pending()
    .filter((i) => i.endpoint === '/attendance/save/' && !i.error).map((i) => JSON.parse(i.body))
    .filter((body) => body.date === date).flatMap((body) => body.students.map((s) => [s.enrollment, s.status])));

/** What the server did not take from an entry it otherwise saved. */
const notTaken = (result) => (result?.kept?.length
    ? `حُفظ إلا هؤلاء، فقد سجّل غيرك لهم حالة أخرى وبقيت كما سجّلها: ${result.kept.join('، ')}.`
    : result?.left_out ? 'حُفظ إلا من لم يعد في الفصل. راجع الكشف.' : undefined);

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

/** Send waiting entries in order; stop when the network fails. */
export function flush(api) {
    if (flushing || !userId || !navigator.onLine) return flushing;
    flushing = (async () => {
        const stuck = new Set();  // where the server faulted: later entries there keep their order
        for (const item of pending().filter((i) => !i.error)) {
            if (stuck.has(item.endpoint)) continue;
            try {
                const result = await api.request(item.endpoint, {
                    method: item.method, body: item.body, headers: item.headers, fromQueue: true,
                });
                const error = notTaken(result);
                if (isMoney(item)) keepSent(userId, slipOf(item), result);
                writeQueue(error ? readQueue().map((i) => (i.id === item.id ? { ...i, error, partly: true } : i))
                    : readQueue().filter((i) => i.id !== item.id));
            } catch (err) {
                if (err.offline || err.message === 'Session expired') break;
                const refused = err.status >= 400 && err.status < 500 && err.status !== 429;
                // Refused (e.g. the exam was approved meanwhile): keep it to show and
                // let the user retry or discard it. A server fault is temporary: keep
                // it waiting and note why. Payments do not depend on each other, so one
                // the server cannot take does not hold the rest.
                writeQueue(readQueue().map((i) => (i.id === item.id
                    ? (refused ? { ...i, error: err.message, failed: undefined } : { ...i, failed: Date.now() })
                    : i)));
                if (!refused && !isMoney(item)) stuck.add(item.endpoint);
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
    window.addEventListener('storage', (e) => e.key === QUEUE_KEY && announce());  // another tab sent or saved something
    setInterval(() => flush(api), 60_000);
}

/** Let the dashboard open without a connection. Only staff need it: a visitor of the website downloads nothing extra. */
export function keepAppOffline() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/app-sw.js', { scope: '/' }).catch(() => null);
}

export const offlineState = () => ({
    online: navigator.onLine,
    savedAt: oldestShown(),
    pending: pending(),
    slips: waitingSlips(),
    taken: takenSlips(),
});
