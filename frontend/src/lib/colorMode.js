/**
 * Light, dark, warm or glass colours for the whole site. The choice is kept in
 * localStorage; with none, the device's dark setting decides. index.html
 * applies it before the first paint.
 */
import { useEffect, useState } from 'react';

export const MODES = [
    { key: 'light', label: 'فاتح' },
    { key: 'dark', label: 'داكن' },
    { key: 'warm', label: 'دافئ' },
    { key: 'glass', label: 'زجاجي' },
];
const KEY = 'colorMode';
const EVENT = 'colormodechange';

function systemMode() {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function currentMode() {
    const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
    return MODES.some((m) => m.key === saved) ? saved : systemMode();
}

export function setMode(mode) {
    const root = document.documentElement;
    root.classList.add('mode-switching');
    root.dataset.theme = mode;
    try { localStorage.setItem(KEY, mode); } catch { /* private mode */ }
    window.dispatchEvent(new Event(EVENT));
    setTimeout(() => root.classList.remove('mode-switching'), 250);
}

/** The current mode, updated when it changes here, in another tab or (with no choice) on the device. */
export function useColorMode() {
    const [mode, set] = useState(currentMode);
    useEffect(() => {
        const sync = () => {
            const m = currentMode();
            document.documentElement.dataset.theme = m;
            set(m);
        };
        const media = window.matchMedia?.('(prefers-color-scheme: dark)');
        window.addEventListener(EVENT, sync);
        window.addEventListener('storage', sync);
        media?.addEventListener?.('change', sync);
        return () => {
            window.removeEventListener(EVENT, sync);
            window.removeEventListener('storage', sync);
            media?.removeEventListener?.('change', sync);
        };
    }, []);
    return [mode, setMode];
}
