/** @type {import('tailwindcss').Config} */
import plugin from 'tailwindcss/plugin';
import defaults from 'tailwindcss/colors';

/*
 * Colour modes: warm (the default), dark, light and glass, chosen with
 * data-theme on <html> (see src/lib/colorMode.js). The light colours in :root
 * are what light mode and printed receipts and report cards use.
 *
 * Tailwind v3 writes fixed colours, so every palette colour used here is a
 * CSS variable instead, with separate variables for text and for surfaces
 * (backgrounds, borders, rings, gradients). That way, in dark mode,
 * text-gray-800 turns light while bg-gray-50 turns dark, and a dark button
 * (bg-primary-600 text-white) stays as it is. Printing always uses the
 * light colours, so receipts and report cards print the same in any mode.
 */

const primary = {
    50: '#f0fdf4', 100: '#dcfce7', 200: '#bbf7d0', 300: '#86efac', 400: '#4ade80',
    500: '#22c55e', 600: '#16a34a', 700: '#15803d', 800: '#166534', 900: '#14532d', 950: '#052e16',
};
const accent = { ...defaults.blue };
const FAMILIES = {
    primary, accent,
    gray: defaults.gray, slate: defaults.slate,
    red: defaults.red, amber: defaults.amber, green: defaults.green, blue: defaults.blue, sky: defaults.sky,
    purple: defaults.purple, yellow: defaults.yellow, rose: defaults.rose, orange: defaults.orange,
    violet: defaults.violet, pink: defaults.pink, emerald: defaults.emerald, teal: defaults.teal,
    indigo: defaults.indigo, cyan: defaults.cyan, lime: defaults.lime,
};
const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const NEUTRAL = new Set(['gray', 'slate']);

const rgb = (hex) => {
    const h = hex.replace('#', '');
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const mix = (a, b, t) => rgb(a).map((v, i) => Math.round(v * t + rgb(b)[i] * (1 - t)));
const str = (c) => (typeof c === 'string' ? rgb(c) : c).join(' ');

// ---- dark
const SURFACE = '#161c27'; // cards (bg-white)
const PAGE = '#0d1118';
const DARK_GRAY_BG = { 50: '#111620', 100: '#1d2430', 200: '#283040', 300: '#374151', 400: '#4b5563' };
const DARK_GRAY_BORDER = { 50: '#1b212c', 100: '#222a36', 200: '#2c3443', 300: '#3a4352', 400: '#4b5563' };

function darkText(name, n) {
    const p = FAMILIES[name];
    const lighter = { 500: NEUTRAL.has(name) ? 400 : 500, 600: 400, 700: 300, 800: 200, 900: 100, 950: 50 };
    return p[lighter[n] || n];
}
function darkSurface(name, n, border) {
    const p = FAMILIES[name];
    if (NEUTRAL.has(name)) return (border ? DARK_GRAY_BORDER : DARK_GRAY_BG)[n] || p[n];
    const tint = { 50: [p[950] || p[900], 0.35], 100: [p[900], 0.45], 200: [p[800], 0.55], 300: [p[700], 0.8], 400: [p[600], 1] }[n];
    return tint ? mix(tint[0], SURFACE, tint[1]) : p[n];
}

// ---- warm: paper and ink instead of cool grays; the colours stay
const WARM_GRAY = {
    50: '#f7f1e6', 100: '#efe7d8', 200: '#e4d9c6', 300: '#d2c4ad', 400: '#a8987f', 500: '#7d6e58',
    600: '#5f5241', 700: '#4a3f31', 800: '#362d22', 900: '#241d15', 950: '#17120c',
};

function variables(mode) {
    const vars = {};
    for (const [name, palette] of Object.entries(FAMILIES)) {
        for (const n of SHADES) {
            if (!palette[n]) continue;
            let t = palette[n];
            let b = palette[n];
            let br = palette[n];
            if (mode === 'dark') {
                t = darkText(name, n);
                b = darkSurface(name, n, false);
                br = darkSurface(name, n, true);
            } else if (mode === 'warm' && NEUTRAL.has(name)) {
                t = WARM_GRAY[n];
                b = WARM_GRAY[n];
                br = WARM_GRAY[n];
            }
            vars[`--t-${name}-${n}`] = str(t);
            vars[`--b-${name}-${n}`] = str(b);
            vars[`--l-${name}-${n}`] = str(br);
        }
    }
    const white = { light: '#ffffff', dark: SURFACE, warm: '#fffaf1' }[mode];
    vars['--b-white'] = str(white);
    vars['--l-white'] = str(mode === 'dark' ? DARK_GRAY_BORDER[200] : white);
    vars['--page'] = str({ light: '#f8fafc', dark: PAGE, warm: '#f3ebdd' }[mode]);
    vars['--tint-keep'] = mode === 'dark' ? '0%' : '100%';
    return vars;
}

// kind: t = text, b = backgrounds and gradients, l = lines (borders, rings, dividers)
const palette = (kind) => {
    const out = {
        transparent: 'transparent', current: 'currentColor', inherit: 'inherit',
        black: 'rgb(0 0 0 / <alpha-value>)',
        white: kind === 't' ? 'rgb(255 255 255 / <alpha-value>)' : `rgb(var(--${kind}-white) / <alpha-value>)`,
    };
    for (const [name, p] of Object.entries(FAMILIES)) {
        out[name] = {};
        for (const n of SHADES) {
            if (p[n]) out[name][n] = `rgb(var(--${kind}-${name}-${n}) / <alpha-value>)`;
        }
    }
    return out;
};

export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            colors: { primary, accent },
            textColor: palette('t'),
            placeholderColor: palette('t'),
            backgroundColor: palette('b'),
            gradientColorStops: palette('b'),
            fill: palette('b'),
            borderColor: palette('l'),
            divideColor: palette('l'),
            ringColor: palette('l'),
            outlineColor: palette('l'),
            fontFamily: {
                arabic: ['Tajawal', 'sans-serif'],
            },
        },
    },
    plugins: [
        plugin(({ addBase }) => {
            addBase({
                ':root': variables('light'),
                '@media screen': {
                    '[data-theme="dark"]': { ...variables('dark'), colorScheme: 'dark' },
                    '[data-theme="warm"]': variables('warm'),
                    // glass: the light colours over a soft coloured backdrop (index.css frosts the surfaces)
                    '[data-theme="glass"]': { '--page': '238 245 242' },
                },
            });
        }),
    ],
}
