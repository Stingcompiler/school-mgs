/**
 * The platform's colours, the same everywhere (website, dashboard, portal):
 * warm (the default), dark, or the device's setting (dark when the device is
 * dark, warm otherwise). The choice is kept in localStorage; index.html
 * applies it before the first paint, and watchColorMode() keeps it in step.
 */
import { useEffect, useState } from 'react';

export const MODES = [
    { key: 'warm', label: 'الوضع الدافئ' },
    { key: 'dark', label: 'الوضع الداكن' },
    { key: 'system', label: 'حسب إعداد الجهاز' },
];
const KEY = 'colorMode';
const EVENT = 'colormodechange';

export const DEFAULT_MODE = 'warm';

/** The saved choice: warm, dark or system. */
export function currentMode() {
    const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
    return MODES.some((m) => m.key === saved) ? saved : DEFAULT_MODE;
}

/** The colours to show for a choice: warm or dark. */
function resolve(mode) {
    if (mode !== 'system') return mode;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'warm';
}

function apply() {
    document.documentElement.dataset.theme = resolve(currentMode());
}

export function setMode(mode) {
    const root = document.documentElement;
    root.classList.add('mode-switching');
    try { localStorage.setItem(KEY, mode); } catch { /* private mode */ }
    apply();
    window.dispatchEvent(new Event(EVENT));
    setTimeout(() => root.classList.remove('mode-switching'), 250);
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
