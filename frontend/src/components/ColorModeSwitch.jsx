import { Coffee, Droplets, Moon, Sun } from 'lucide-react';
import { MODES, useColorMode } from '../lib/colorMode';

const ICONS = { light: Sun, dark: Moon, warm: Coffee, glass: Droplets };

/**
 * Four small buttons: light, dark, warm, glass. `tone="onDark"` for coloured headers.
 */
export default function ColorModeSwitch({ tone = 'default', className = '' }) {
    const [mode, setMode] = useColorMode();
    const onDark = tone === 'onDark';
    return (
        <div role="radiogroup" aria-label="ألوان الواجهة"
            className={`inline-flex items-center gap-0.5 p-0.5 rounded-xl print:hidden ${onDark ? 'bg-white/10' : 'bg-gray-100'} ${className}`}>
            {MODES.map(({ key, label }) => {
                const Icon = ICONS[key];
                const active = mode === key;
                return (
                    <button key={key} type="button" role="radio" aria-checked={active} title={`الوضع ال${label}`}
                        aria-label={`الوضع ال${label}`} onClick={() => setMode(key)}
                        className={`w-8 h-8 inline-flex items-center justify-center rounded-lg transition-colors ${
                            active
                                ? (onDark ? 'bg-white/25 text-white' : 'bg-white text-primary-700 shadow-sm')
                                : (onDark ? 'text-white/70 hover:text-white' : 'text-gray-500 hover:text-gray-800')}`}>
                        <Icon className="w-4 h-4" />
                    </button>
                );
            })}
        </div>
    );
}
