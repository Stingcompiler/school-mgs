/** Colours for a school's public page: [dark, main, tint]. */
export const SCHOOL_THEMES = {
    green: { label: 'أخضر', dark: '#14532d', main: '#16a34a', tint: '#f0fdf4' },
    blue: { label: 'أزرق', dark: '#1e3a8a', main: '#2563eb', tint: '#eff6ff' },
    teal: { label: 'فيروزي', dark: '#134e4a', main: '#0d9488', tint: '#f0fdfa' },
    indigo: { label: 'نيلي', dark: '#312e81', main: '#4f46e5', tint: '#eef2ff' },
    maroon: { label: 'عنابي', dark: '#7f1d1d', main: '#b91c1c', tint: '#fef2f2' },
    orange: { label: 'برتقالي', dark: '#7c2d12', main: '#ea580c', tint: '#fff7ed' },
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

/** wa.me wants the international form: 0912… and 912… become 249912…. */
export function whatsappLink(phone) {
    const digits = (phone || '').replace(/\D/g, '');
    if (digits.length < 9) return null;
    const intl = digits.startsWith('249') ? digits : digits.startsWith('00') ? digits.slice(2) : `249${digits.slice(-9)}`;
    return `https://wa.me/${intl}`;
}
