import { useEffect, useState } from 'react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, khartoumToday, smallInputClass } from '../../../lib/format';
import WeekGrid from './WeekGrid';

/** Each teacher's weekly lessons, and their absences and covers in a period; a name opens their week. */
export default function TeacherLoads() {
    const today = khartoumToday();
    const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
    const [to, setTo] = useState(today);
    const [rows, setRows] = useState(null);
    const [open, setOpen] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!from || !to) return undefined;
        let stale = false;
        api.getTeacherLoads(from, to).then((d) => { if (!stale) { setRows(d.teachers); setError(''); } })
            .catch((err) => !stale && setError(errorText(err, 'تعذر تحميل حصص المعلمين')));
        return () => { stale = true; };
    }, [from, to, attempt]);
    const show = (t) => api.getTeacherWeek(t.id).then(setOpen).catch((err) => setError(errorText(err, 'تعذر تحميل جدول المعلم')));

    if (error) return <LoadError message={error} onRetry={() => { setError(''); setAttempt((n) => n + 1); }} />;
    const cell = 'py-2.5 px-2 text-center';
    return (
        <div className="space-y-4">
            <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
                <div className="flex flex-wrap gap-3">
                    <label className="text-sm text-gray-600">من<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={smallInputClass} /></label>
                    <label className="text-sm text-gray-600">إلى<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={smallInputClass} /></label>
                </div>
                {!rows ? <p className="py-8 text-center text-gray-600">جارٍ التحميل…</p> : !rows.length ? <p className="py-8 text-center text-gray-600">لا توجد حسابات بصلاحية «معلم».</p> : (
                    <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead><tr className="border-b border-gray-200 text-gray-600">
                                <th className="py-2 text-right font-medium">المعلم</th>
                                {['حصصه في الأسبوع', 'أيام غيابه', 'حصصه التي غطّاها غيره', 'حصص غطّاها لغيره'].map((h) => <th key={h} className={`${cell} font-medium`}>{h}</th>)}
                            </tr></thead>
                            <tbody className="divide-y divide-gray-100 text-gray-800">
                                {rows.map((t) => (
                                    <tr key={t.id}>
                                        <td className="py-2.5"><button type="button" onClick={() => show(t)} className="text-right font-bold text-primary-700 underline">{t.name}</button></td>
                                        {[t.weekly, t.away, t.given, t.taken].map((n, i) => <td key={i} className={cell}>{n}</td>)}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                <p className="mt-3 text-sm text-gray-600">حصص الأسبوع من الجدول الحالي، والغياب والتغطية للفترة المحددة.</p>
            </section>
            {open && (
                <section className="print-landscape bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                    <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-bold text-gray-800">جدول {open.name}</h2><button type="button" onClick={() => window.print()} className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 print:hidden">طباعة</button></div>
                    <WeekGrid week={open.week} lessons={open.lessons} second={(l) => l.class_name} />
                </section>
            )}
        </div>
    );
}
