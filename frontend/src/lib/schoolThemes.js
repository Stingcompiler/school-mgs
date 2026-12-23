import { toLatinDigits } from './format';

/** Colours for a school's public page. `main` carries white text, so each has at least 4.5:1 with white. */
export const SCHOOL_THEMES = {
    green: { label: 'أخضر', dark: '#14532d', main: '#15803d', tint: '#f0fdf4' },
    blue: { label: 'أزرق', dark: '#1e3a8a', main: '#2563eb', tint: '#eff6ff' },
    teal: { label: 'فيروزي', dark: '#134e4a', main: '#0f766e', tint: '#f0fdfa' },
    indigo: { label: 'نيلي', dark: '#312e81', main: '#4f46e5', tint: '#eef2ff' },
    maroon: { label: 'عنابي', dark: '#7f1d1d', main: '#b91c1c', tint: '#fef2f2' },
    orange: { label: 'برتقالي', dark: '#7c2d12', main: '#c2410c', tint: '#fff7ed' },
};

/**
 * A school's colours for the current colour mode. `tint` (soft backgrounds)
 * and `ink` (coloured text) follow light/dark through the --tint-keep CSS
 * variable; `dark` and `main` are for solid headers and buttons.
 */
export const themeOf = (key) => {
    const t = SCHOOL_THEMES[key] || SCHOOL_THEMES.green;
    return {
        ...t,
        tint: `color-mix(in srgb, ${t.tint} var(--tint-keep), color-mix(in srgb, ${t.main} 14%, rgb(var(--page))))`,
        ink: `color-mix(in srgb, ${t.dark} var(--tint-keep), color-mix(in srgb, ${t.main} 60%, white))`,
    };
};

/**
 * A wa.me link, which needs the international form. Sudanese mobiles
 * (0912…, 912…) get 249; numbers written with + or 00 keep their own country
 * code (schools and families abroad). A foreign local number without its
 * country code gives no link rather than a wrong Sudanese one.
 */
export function whatsappLink(phone) {
    const raw = toLatinDigits(phone).trim();
    const digits = raw.replace(/\D/g, '');
    if (digits.length < 9) return null;
    let intl;
    if (raw.startsWith('+')) intl = digits;
    else if (digits.startsWith('00')) intl = digits.slice(2);
    else if (digits.startsWith('249') && digits.length === 12) intl = digits;
    else if (/^0?[19]\d{8}$/.test(digits)) intl = `249${digits.slice(-9)}`;
    else return null;
    return `https://wa.me/${intl}`;
}
