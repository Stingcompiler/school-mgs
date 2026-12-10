import { Coffee, Monitor, Moon } from 'lucide-react';
import { MODES, useColorMode } from '../lib/colorMode';

const ICONS = { warm: Coffee, dark: Moon, system: Monitor };

/**
 * Three small buttons: warm, dark, the device's setting. `tone="onDark"` for coloured headers.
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
                    <button key={key} type="button" role="radio" aria-checked={active} title={label}
                        aria-label={label} onClick={() => setMode(key)}
                        className={`w-8 h-8 inline-flex items-center justify-center rounded-lg transition-colors ${
                            active
                                ? (onDark ? 'bg-white/25 text-white' : 'bg-white text-primary-800 ring-1 ring-gray-300')
                                : (onDark ? 'text-white/80 hover:text-white' : 'text-gray-600 hover:text-gray-900')}`}>
                        <Icon className="w-4 h-4" aria-hidden />
                    </button>
                );
            })}
        </div>
    );
}
