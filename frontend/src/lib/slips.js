/**
 * Temporary slips: money taken without a connection (see lib/offline.js for
 * the queue that sends it). A slip's number is this device's own letters and
 * a counter, so two cashiers never give the same one, and it does not look
 * like a receipt number: only the server numbers receipts.
 */
import { khartoumToday } from './format';

const DEVICE_KEY = 'slipDevice';
const SENT_KEY = 'slipsSent';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I: they are read aloud and copied by hand
const KEPT_DAYS = 14;

const MONEY = /^\/(payments|pending-transfers)\/$/;
export const isMoney = (item) => MONEY.test(item.endpoint);

const read = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
};

function nextNumber() {
    const { tag, last = 0 } = read(DEVICE_KEY, {});
    const name = tag || [...crypto.getRandomValues(new Uint8Array(3))].map((n) => LETTERS[n % LETTERS.length]).join('');
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ tag: name, last: last + 1 }));
    return `T-${name}-${last + 1}`;
}

/** The body as it will be sent later: with its number, and the day the money was really taken. */
export function withSlip(body) {
    const data = JSON.parse(body);
    return JSON.stringify({ ...data, slip: data.slip || nextNumber(), paid_on: data.paid_on || khartoumToday() });
}

/** A waiting entry as the screens read it. */
export const slipOf = (item) => ({
    ...JSON.parse(item.body), ...item.paper, id: item.id, at: item.at, error: item.error, failed: item.failed,
    held: item.endpoint.startsWith('/pending'), school_id: item.headers?.['X-School'] || null,
});

/** Slips the server has taken, for two weeks: the family may come back for the receipt. */
export const sentSlips = (user) => read(SENT_KEY, []).filter((s) => s.user === user && Date.now() - s.sent_at < KEPT_DAYS * 86_400_000);

export function keepSent(user, slip, result) {
    const { id, number } = result?.receipt || {};
    const rest = read(SENT_KEY, []).filter((s) => s.slip !== slip.slip && Date.now() - s.sent_at < KEPT_DAYS * 86_400_000);
    try {
        localStorage.setItem(SENT_KEY, JSON.stringify(
            [{ ...slip, error: undefined, user, receipt: id ? { id, number } : null, sent_at: Date.now() }, ...rest].slice(0, 200)));
    } catch { /* storage full: the receipt is on the server all the same */ }
}

/** An enrollment as it will stand once this device's waiting slips are sent. */
export function lessWaiting(enrollment, slips) {
    const mine = slips.filter((s) => s.enrollment_id === enrollment.id && !s.error);
    if (!mine.length) return enrollment;
    const charges = enrollment.charges.map((c) => ({ ...c, remaining: Number(c.remaining) }));
    let held = 0;
    mine.forEach((s) => {
        let left = Number(s.amount);
        held += left;
        // As the server will: the chosen charge first, then the oldest due.
        [...charges].sort((a, b) => (b.id === s.charge_id) - (a.id === s.charge_id)).forEach((c) => {
            const take = Math.min(left, c.remaining);
            c.remaining -= take;
            left -= take;
        });
    });
    return { ...enrollment, charges, held, totals: { ...enrollment.totals, remaining: Number(enrollment.totals.remaining) - held } };
}
