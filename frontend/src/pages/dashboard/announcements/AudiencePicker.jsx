/** Who an announcement is for: the whole school, or grades and classes. `value`: {whole, grades, sections}, both Sets. */
export default function AudiencePicker({ grades, value, onChange, stageLimited }) {
    const toggle = (key, id) => {
        const next = new Set(value[key]);
        if (!next.delete(id)) next.add(id);
        onChange({ ...value, whole: false, [key]: next });
    };
    const box = (checked, change, label, extra = {}) => (
        <label className="inline-flex items-center gap-2 py-1.5 text-gray-800">
            <input type="checkbox" checked={checked} onChange={change} className="w-4 h-4 shrink-0" {...extra} /> {label}
        </label>
    );
    return (
        <fieldset>
            <legend className="font-medium text-gray-700">لمن الإعلان؟</legend>
            {!stageLimited && (
                <div className="mt-2 flex flex-wrap gap-x-6">
                    {[[true, 'المدرسة كلها'], [false, 'صفوف أو فصول محددة']].map(([whole, label]) => (
                        <label key={label} className="inline-flex items-center gap-2 py-1.5 text-gray-800">
                            <input type="radio" name="announcement-audience" checked={value.whole === whole} onChange={() => onChange({ ...value, whole })} className="w-4 h-4" /> {label}
                        </label>
                    ))}
                </div>
            )}
            {!value.whole && (
                <ul className="mt-2 max-h-64 overflow-y-auto divide-y divide-gray-100 rounded-xl px-3 ring-1 ring-gray-200">
                    {grades.map((g) => (
                        <li key={g.id} className="py-1 text-sm">
                            {box(value.grades.has(g.id), () => toggle('grades', g.id), g.name)}
                            {g.sections.length > 0 && (
                                <div className="flex flex-wrap gap-x-4 pr-6">
                                    {/* The whole grade covers its classes. */}
                                    {g.sections.map((s) => <span key={s.id}>{box(value.grades.has(g.id) || value.sections.has(s.id), () => toggle('sections', s.id), `فصل ${s.name}`, { disabled: value.grades.has(g.id) })}</span>)}
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </fieldset>
    );
}
