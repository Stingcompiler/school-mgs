import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { countOf, errorText, smallInputClass } from '../../../lib/format';
import { LESSONS, classQuery } from '../../../lib/timetable';
import LessonModal from './LessonModal';
import WeekGrid from './WeekGrid';
import WeekSetup from './WeekSetup';

const keyOf = (c) => `${c.grade}-${c.section || ''}`;

/** Each class's week, filled box by box. */
export default function ClassWeeks({ canEdit }) {
    const { schoolName, stageLimited } = useAuth();
    const [index, setIndex] = useState(null);
    const [picked, setPicked] = useState('');
    const [data, setData] = useState(null);
    const [box, setBox] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const reload = () => setAttempt((n) => n + 1);

    useEffect(() => {
        api.getTimetable().then((d) => { setIndex(d); setPicked((p) => p || (d.classes[0] ? keyOf(d.classes[0]) : '')); setError(''); })
            .catch((err) => setError(errorText(err, 'تعذر تحميل الجدول')));
    }, [attempt]);
    const current = index?.classes.find((c) => keyOf(c) === picked);
    useEffect(() => {
        if (!current) return undefined;
        let stale = false;
        api.getTimetable(classQuery(current)).then((d) => { if (!stale) { setData({ ...d, of: picked }); setError(''); } })
            .catch((err) => !stale && setError(errorText(err, 'تعذر تحميل جدول الفصل')));
        return () => { stale = true; };
    }, [picked, index]);

    const copy = async () => {
        try {
            await api.copyTimetable();
            reload();
        } catch (err) {
            setError(errorText(err, 'تعذر النسخ'));
        }
    };

    if (error) return <LoadError message={error} onRetry={() => { setError(''); reload(); }} />;
    if (!index) return <p className="py-12 text-center text-gray-600">جارٍ التحميل…</p>;
    if (!index.classes.length) return <p className="py-12 text-center text-gray-600">لا توجد صفوف مفتوحة. فعّلها من الإعدادات أولاً.</p>;
    const shown = data?.of === picked ? data : null;
    const totals = {};
    shown?.lessons.forEach((l) => { totals[l.subject_name] = (totals[l.subject_name] || 0) + 1; });

    return (
        <div className="space-y-4">
            {canEdit && !stageLimited && <WeekSetup key={JSON.stringify(index.week)} week={index.week} onSaved={reload} />}
            {canEdit && index.can_copy && (
                <p className="rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-800 print:hidden">جدول هذا العام فارغ. <button data-write type="button" onClick={copy} className="font-bold underline">انسخ جدول العام السابق</button> ثم عدّل عليه.</p>
            )}
            <section className="print-landscape bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:p-0 print:shadow-none print:ring-0">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3 print:hidden">
                    <label className="text-sm text-gray-600">الفصل
                        <select value={picked} onChange={(e) => setPicked(e.target.value)} className={smallInputClass}>
                            {index.classes.map((c) => <option key={keyOf(c)} value={keyOf(c)}>{c.name}: {c.lessons ? countOf(c.lessons, LESSONS) : 'فارغ'}{c.vacant ? `، ${c.vacant} بلا معلم` : ''}</option>)}
                        </select>
                    </label>
                    <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700"><Printer className="h-4 w-4" aria-hidden /> طباعة</button>
                </div>
                <div className="mb-3 hidden text-center print:block"><p className="font-bold">{schoolName}</p><h1 className="text-lg font-bold">جدول حصص {current?.name}، {index.year}</h1></div>
                {!shown ? <p className="py-12 text-center text-gray-600">جارٍ التحميل…</p> : (
                    <>
                        <WeekGrid week={shown.week} lessons={shown.lessons} second={(l) => l.teacher_name} onPick={canEdit ? (day, period, lesson) => setBox({ day, period, lesson }) : null} />
                        {shown.lessons.length > 0 && <p className="mt-3 text-sm text-gray-600">في الأسبوع: {Object.entries(totals).map(([name, n]) => `${name} ${n}`).join(' · ')}</p>}
                    </>
                )}
            </section>
            {box && shown && <LessonModal data={shown} box={box} of={current} className={current.name} onClose={() => setBox(null)} onSaved={() => { setBox(null); reload(); }} />}
        </div>
    );
}
