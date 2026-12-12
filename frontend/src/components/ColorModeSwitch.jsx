import { Palette } from 'lucide-react';
import { MODES, useColorMode } from '../lib/colorMode';

export default function ColorModeSwitch({ className = '' }) {
    const [mode, setMode] = useColorMode();
    return (
        <label className={`inline-flex items-center gap-1.5 rounded-lg px-2 print:hidden text-gray-700 ${className}`}>
            <Palette aria-hidden className="w-4 h-4 shrink-0" />
            <select aria-label="ألوان الواجهة" value={mode} onChange={(event) => setMode(event.target.value)}
                className="min-h-10 cursor-pointer bg-transparent text-sm">
                {MODES.map(({ key, short }) => <option className="bg-white text-gray-900" key={key} value={key}>{short}</option>)}
            </select>
        </label>
    );
}
