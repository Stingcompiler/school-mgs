import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import { weekday } from '../../../lib/attendance';
import { errorText } from '../../../lib/format';

/** The month's lessons taken from the timetable, less absences and days off, to copy into the sheet. */
export default function LessonCounts({ runId, onFilled }) {
    const [open, setOpen] = useState(false);
    const [off, setOff] = useState([]);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        if (!open) return undefined;
        let live = true;
        setError('');
        api.getMonthLessons(runId, off).then((d) => live && setData(d)).catch((err) => live && setError(errorText(err, 'تعذر حساب الحصص')));
        return () => { live = false; };
    }, [open, runId, off]);

    const fill = async () => {
        setBusy(true);
        setError('');
        try {
            setData(await api.fillMonthLessons(runId, off));
            onFilled();
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
        } finally {
            setBusy(false);
        }
    };
    const toggle = (day) => setOff((list) => (list.includes(day) ? list.filter((d) => d !== day) : [...list, day]));

    if (!open) return <button type="button" onClick={() => setOpen(true)} className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 print:hidden">احسب الحصص من الجدول</button>;
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 text-sm print:hidden">
            <h2 className="text-base font-bold text-gray-800">الحصص من الجدول</h2>
            <p className="mt-1 text-gray-600">حصص المعلم في جدول الحصص الحالي لكل أيام الشهر، ناقصاً أيام غيابه، زائداً ما أخذه بديلاً عن غيره.</p>
            {data && data.days.length === 0 && <p className="mt-3 text-gray-700">لا توجد أيام دراسة في هذا الشهر.</p>}
            {data && data.days.length > 0 && (
                <>
                    <h3 className="mt-4 font-medium text-gray-800">اختر أيام العطلة لتُستبعد حصصها</h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                        {data.days.map((day) => (
                            <button key={day} type="button" aria-pressed={off.includes(day)} onClick={() => toggle(day)}
                                className={`rounded-lg px-2.5 py-1.5 text-xs ${off.includes(day) ? 'bg-gray-800 text-white line-through' : 'bg-gray-100 text-gray-700'}`}>
                                {weekday(day)} {Number(day.slice(8))}
                            </button>
                        ))}
                    </div>
                    {data.rows.length > 0 && (
                        <div className="mt-4 overflow-x-auto"><table className="w-full text-center">
                            <thead><tr className="border-b border-gray-300 text-gray-600">
                                {['المعلم', 'في الجدول', 'غاب عنها', 'أخذها بديلاً', 'المجموع', 'في الكشف الآن'].map((h, i) => <th key={h} scope="col" className={`px-2 py-2 font-medium ${i ? '' : 'text-right'}`}>{h}</th>)}
                            </tr></thead>
                            <tbody>{data.rows.map((r) => (
                                <tr key={r.line} className="border-b border-gray-200 text-gray-700">
                                    <th scope="row" className="px-2 py-2 text-right font-medium text-gray-900">{r.name}</th>
                                    <td>{r.scheduled}</td><td>{r.missed}</td><td>{r.taken}</td><td className="font-bold text-gray-900">{r.total}</td><td>{r.now}</td>
                                </tr>
                            ))}</tbody>
                        </table></div>
                    )}
                </>
            )}
            {data?.unlinked.length > 0 && (
                <p className="mt-3 text-amber-900">غير مربوطين بحساب معلم، فتُكتب حصصهم يدوياً: {data.unlinked.join('، ')}. <Link to="/dashboard/expenses" onClick={() => sessionStorage.setItem('expensesTab', 'employees')} className="font-bold underline">اربطهم من «الموظفون والسلف»</Link></p>
            )}
            {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
            <div className="mt-4 flex gap-2">
                <button data-write type="button" onClick={fill} disabled={busy || !data?.rows.some((r) => r.total)} className="rounded-xl bg-primary-700 px-4 py-2 font-medium text-white disabled:opacity-50">{busy ? 'جارٍ الحفظ…' : 'اكتب المجموع في الكشف'}</button>
                <button type="button" onClick={() => setOpen(false)} className="rounded-xl bg-gray-100 px-4 py-2 font-medium text-gray-700">إغلاق</button>
            </div>
        </section>
    );
}
