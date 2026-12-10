/**
 * The website's own colour choice: warm (default), dark, or the device's
 * setting (dark when the device is dark, warm otherwise). Kept apart from the
 * dashboard's mode (lib/colorMode.js), which comes back when the visitor
 * leaves the website.
 */
import { useLayoutEffect, useState } from 'react';
import { Coffee, Monitor, Moon } from 'lucide-react';
import { currentMode } from '../lib/colorMode';

const KEY = 'siteMode';
const CHOICES = [
    { key: 'warm', label: 'الوضع الدافئ', icon: Coffee },
    { key: 'dark', label: 'الوضع الداكن', icon: Moon },
    { key: 'system', label: 'حسب إعداد الجهاز', icon: Monitor },
];
const EVENT = 'sitemodechange';

function savedChoice() {
    const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
    return CHOICES.some((c) => c.key === saved) ? saved : 'warm';
}

function resolve(choice) {
    if (choice !== 'system') return choice;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'warm';
}

/** Applies the website's colours while a website page is shown. */
export function useSiteLook() {
    useLayoutEffect(() => {
        const root = document.documentElement;
        const apply = () => { root.dataset.theme = resolve(savedChoice()); };
        apply();
        const media = window.matchMedia?.('(prefers-color-scheme: dark)');
        window.addEventListener(EVENT, apply);
        window.addEventListener('storage', apply);
        media?.addEventListener?.('change', apply);
        return () => {
            window.removeEventListener(EVENT, apply);
            window.removeEventListener('storage', apply);
            media?.removeEventListener?.('change', apply);
            root.dataset.theme = currentMode();
        };
    }, []);
}

/** Three buttons for the website header: warm, dark, device. */
export function SiteModeSwitch({ className = '' }) {
    const [choice, setChoice] = useState(savedChoice);
    const pick = (key) => {
        try { localStorage.setItem(KEY, key); } catch { /* private mode */ }
        setChoice(key);
        window.dispatchEvent(new Event(EVENT));
    };
    return (
        <div role="radiogroup" aria-label="ألوان الموقع"
            className={`inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-gray-100 ${className}`}>
            {CHOICES.map(({ key, label, icon: Icon }) => {
                const active = choice === key;
                return (
                    <button key={key} type="button" role="radio" aria-checked={active} title={label} aria-label={label}
                        onClick={() => pick(key)}
                        className={`w-8 h-8 inline-flex items-center justify-center rounded-lg transition-colors ${
                            active ? 'bg-white text-primary-800 ring-1 ring-gray-300' : 'text-gray-600 hover:text-gray-900'}`}>
                        <Icon className="w-4 h-4" aria-hidden />
                    </button>
                );
            })}
        </div>
    );
}
