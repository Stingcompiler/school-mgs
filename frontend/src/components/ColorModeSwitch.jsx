import { Coffee, Droplets, Monitor, Moon, Sun } from 'lucide-react';
import { MODES, useColorMode } from '../lib/colorMode';

const ICONS = { warm: Coffee, dark: Moon, light: Sun, glass: Droplets, system: Monitor };

/**
 * One button per colour mode (warm, dark, light, glass, device), each with
 * its icon and name. `labelClass` hides the names where space is short (e.g. 'hidden
 * xl:inline'); `tone="onDark"` for coloured backgrounds.
 */
export default function ColorModeSwitch({ tone = 'default', className = '', labelClass = '' }) {
    const [mode, setMode] = useColorMode();
    const onDark = tone === 'onDark';
    return (
        <div role="radiogroup" aria-label="ألوان الواجهة"
            className={`inline-flex flex-wrap justify-center max-w-full items-center gap-0.5 p-0.5 rounded-xl print:hidden ${onDark ? 'bg-white/10' : 'bg-gray-100'} ${className}`}>
            {MODES.map(({ key, label, short }) => {
                const Icon = ICONS[key];
                const active = mode === key;
                return (
                    <button key={key} type="button" role="radio" aria-checked={active} title={label}
                        aria-label={label} onClick={() => setMode(key)}
                        className={`h-8 min-w-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                            active
                                ? (onDark ? 'bg-white/25 text-white' : 'bg-white text-primary-800 ring-1 ring-gray-300')
                                : (onDark ? 'text-white/80 hover:text-white' : 'text-gray-600 hover:text-gray-900')}`}>
                        <Icon className="w-4 h-4 shrink-0" aria-hidden />
                        <span className={labelClass}>{short}</span>
                    </button>
                );
            })}
        </div>
    );
}
