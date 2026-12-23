import { parseNumber } from './format';

/**
 * Shares one sum between students as the server would settle it: the oldest
 * due charge of any of them first, those without a date last. Counted in
 * piasters, so no fraction is lost. Returns {enrollment: amount}.
 */
export function splitAmount(total, lines) {
    let left = Math.round(parseNumber(total) * 100) || 0;
    const shares = Object.fromEntries(lines.map((l) => [l.enrollment, 0]));
    lines.flatMap((l) => l.charges.map((c) => ({ ...c, enrollment: l.enrollment })))
        .sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'))
        .forEach((c) => {
            const take = Math.min(left, Math.round(Number(c.remaining) * 100));
            shares[c.enrollment] += take;
            left -= take;
        });
    return Object.fromEntries(Object.entries(shares).map(([id, n]) => [id, n / 100]));
}
