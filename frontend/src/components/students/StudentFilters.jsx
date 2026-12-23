/** The student list's search box and filters. `onChange` gets only what changed. */
import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';

const selectClass = 'px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all';

export default function StudentFilters({ view, grades, years, onChange }) {
    const { search, grade, section, specialization, year } = view;
    const active = Boolean(grade || specialization || year);
    const [open, setOpen] = useState(active);
    const [text, setText] = useState(search);
    const sent = useRef(search);
    const sections = grades.find((g) => String(g.id) === grade)?.sections || [];

    // Cleared or restored from outside: by the menu, or by going back.
    useEffect(() => {
        if (search !== sent.current) {
            sent.current = search;
            setText(search);
        }
    }, [search]);

    // One request when the typing pauses, not one per letter.
    useEffect(() => {
        if (text === sent.current) return undefined;
        const timer = setTimeout(() => {
            sent.current = text;
            onChange({ search: text });
        }, 300);
        return () => clearTimeout(timer);
    }, [text]);

    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4">
            <div className="flex flex-col xl:flex-row gap-3">
                <div className="flex flex-1 min-w-0 items-center gap-2">
                    <div className="flex-1 min-w-0 relative">
                        <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600" aria-hidden />
                        <input
                            type="search"
                            aria-label="بحث عن طالب"
                            placeholder="الاسم أو الكود أو الهاتف"
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            className="w-full text-sm pr-11 pl-2 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all placeholder:text-gray-600"
                        />
                    </div>
                    <button type="button" aria-expanded={open} aria-controls="student-filters" onClick={() => setOpen(!open)}
                        className={`md:hidden shrink-0 rounded-xl px-3 py-3 text-sm font-bold ${active ? 'bg-primary-100 text-primary-800' : 'text-primary-700'}`}>
                        تصفية{active && <span className="sr-only"> (مفعّلة)</span>}
                    </button>
                </div>

                <div id="student-filters" className={`${open ? 'flex' : 'hidden'} flex-col gap-2 md:flex md:flex-row md:flex-wrap`}>
                    <select aria-label="الصف" value={grade} onChange={(e) => onChange({ grade: e.target.value, section: '' })} className={selectClass}>
                        <option value="">جميع الصفوف</option>
                        {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                    {sections.length > 0 && (
                        <select aria-label="الفصل" value={section} onChange={(e) => onChange({ section: e.target.value })} className={selectClass}>
                            <option value="">كل الفصول</option>
                            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            <option value="none">بلا فصل</option>
                        </select>
                    )}
                    <select aria-label="العام الدراسي" value={year} onChange={(e) => onChange({ year: e.target.value })} className={selectClass}>
                        <option value="">العام الحالي</option>
                        {years.filter((y) => !y.is_current).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                        <option value="all">كل الأعوام</option>
                    </select>
                    <select aria-label="التخصص" value={specialization} onChange={(e) => onChange({ specialization: e.target.value })} className={selectClass}>
                        <option value="">جميع التخصصات</option>
                        <option value="Gen">عام</option>
                        <option value="Sci">علمي</option>
                        <option value="Lit">أدبي</option>
                    </select>
                </div>
            </div>
        </div>
    );
}
