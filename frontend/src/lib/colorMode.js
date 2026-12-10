/**
 * The platform's colours, the same everywhere (website, dashboard, portal):
 * warm (the default), dark, light, glass, or the device's setting (dark when
 * the device is dark, warm otherwise). The choice is kept in localStorage; index.html
 * applies it before the first paint, and watchColorMode() keeps it in step.
 */
import { useEffect, useState } from 'react';

export const MODES = [
    { key: 'warm', label: 'الوضع الدافئ', short: 'دافئ' },
    { key: 'dark', label: 'الوضع الداكن', short: 'داكن' },
    { key: 'light', label: 'الوضع الفاتح', short: 'فاتح' },
    { key: 'glass', label: 'الوضع الزجاجي', short: 'زجاجي' },
    { key: 'system', label: 'حسب إعداد الجهاز', short: 'الجهاز' },
];
const KEY = 'colorMode';
const EVENT = 'colormodechange';

export const DEFAULT_MODE = 'warm';

/** The saved choice: one of MODES. */
export function currentMode() {
    const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
    return MODES.some((m) => m.key === saved) ? saved : DEFAULT_MODE;
}

/** The colours to show for a choice; system becomes dark or warm. */
function resolve(mode) {
    if (mode !== 'system') return mode;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'warm';
}

function apply() {
    document.documentElement.dataset.theme = resolve(currentMode());
}

export function setMode(mode) {
    try { localStorage.setItem(KEY, mode); } catch { /* private mode */ }
    // A soft cross-fade of the whole page, so no element is caught half-way
    // between the old colours and the new ones.
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !still) document.startViewTransition(apply);
    else apply();
    window.dispatchEvent(new Event(EVENT));
}

/** Once, at start-up: follow changes made in another tab or on the device. */
export function watchColorMode() {
    apply();
    window.addEventListener('storage', apply);
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', apply);
}

/** The current choice, updated when it changes here or in another tab. */
export function useColorMode() {
    const [mode, set] = useState(currentMode);
    useEffect(() => {
        const sync = () => set(currentMode());
        window.addEventListener(EVENT, sync);
        window.addEventListener('storage', sync);
        return () => {
            window.removeEventListener(EVENT, sync);
            window.removeEventListener('storage', sync);
        };
    }, []);
    return [mode, setMode];
}
