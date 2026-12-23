import { useRef, useState } from 'react';
import api from '../../api';
import { errorText, smallInputClass } from '../../lib/format';

const SHOWN = 6;

/** Finds a brother or sister recorded under another phone, with their own family's lines. */
export default function AddFamilyStudent({ onAdd }) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [found, setFound] = useState(null);
    const [message, setMessage] = useState('');
    const latest = useRef(0);

    const search = async () => {
        if (!query.trim()) return;
        const request = ++latest.current;
        setMessage('');
        try {
            const res = await api.getStudents({ search: query.trim(), page: 1, limit: SHOWN });
            if (request === latest.current) setFound((res.results || res).slice(0, SHOWN));
        } catch (err) {
            if (request === latest.current) setMessage(errorText(err, 'تعذر البحث'));
        }
    };
    const pick = async (student) => {
        setMessage('');
        try {
            const { lines } = await api.getFamilyOwing(student.id);
            const own = lines.filter((l) => l.student === student.id);
            if (own.length === 0) { setMessage(`لا توجد مبالغ مستحقة على ${student.name}.`); return; }
            onAdd(own);
            setFound(null);
            setQuery('');
            setOpen(false);
        } catch (err) {
            setMessage(errorText(err, 'تعذر تحميل ما على الطالب'));
        }
    };

    if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 py-1 text-sm text-primary-700 underline">إضافة ابن مسجل بهاتف آخر</button>;
    return (
        <div className="mt-3 text-sm">
            <div className="flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="بحث عن طالب" placeholder="اسم الطالب أو كوده"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} className={`${smallInputClass} min-w-0 flex-1 placeholder:text-gray-600`} />
                <button type="button" onClick={search} className="rounded-xl bg-gray-100 px-4 font-medium text-gray-700">بحث</button>
            </div>
            {message && <p role="alert" className="mt-2 text-red-700">{message}</p>}
            {found && (found.length === 0 ? <p className="mt-2 text-gray-600">لا يوجد طالب بهذا الاسم أو الكود.</p> : (
                <ul className="mt-1 divide-y divide-gray-100">
                    {found.map((s) => (
                        <li key={s.id}><button type="button" onClick={() => pick(s)} className="w-full py-2 text-right text-primary-700 underline">{s.name} · <bdi>{s.student_code}</bdi></button></li>
                    ))}
                </ul>
            ))}
        </div>
    );
}
