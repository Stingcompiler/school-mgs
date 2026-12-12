/** Keep the current section visible on narrow screens. */
export default function SectionNav({ label, tabs, value, onChange }) {
    return (
        <nav aria-label={label} className="print:hidden">
            <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}
                className="w-full sm:hidden rounded-lg border border-gray-300 bg-white px-3 py-2.5">
                {tabs.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            <div className="hidden sm:flex flex-wrap gap-x-4 border-b border-gray-200">
                {tabs.map((t) => <button key={t.key} type="button" aria-current={value === t.key ? 'page' : undefined}
                    onClick={() => onChange(t.key)} className={`border-b-2 py-2 px-1 text-sm font-bold ${value === t.key ? 'border-primary-700 text-primary-800' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>
                    {t.label}
                </button>)}
            </div>
        </nav>
    );
}
