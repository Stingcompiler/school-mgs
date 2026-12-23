import { useEffect, useState } from 'react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { weekday } from '../../../lib/attendance';
import { errorText, formatDate } from '../../../lib/format';
import WeekGrid from './WeekGrid';

/** What a teacher sees: lessons they take for a colleague, then their own week. */
export default function MyWeek() {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const load = () => { setError(''); api.getMyTimetable().then(setData).catch((err) => setError(errorText(err, 'تعذر تحميل جدولك'))); };
    useEffect(load, []);
    if (error) return <LoadError message={error} onRetry={load} />;
    if (!data) return <p className="py-12 text-center text-gray-600">جارٍ التحميل…</p>;
    return (
        <div className="space-y-4">
            {data.covers.length > 0 && (
                <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                    <h2 className="font-bold text-gray-800">حصص تغطيها عن زملائك</h2>
                    <ul className="mt-2 divide-y divide-gray-100 text-sm text-gray-700">
                        {data.covers.map((c) => <li key={c.id} className="py-2.5"><b className="text-gray-900">{weekday(c.date)} <bdi>{formatDate(c.date)}</bdi>، الحصة {c.period}</b> · {c.class_name} · {c.subject_name} · بدلاً من {c.instead_of}</li>)}
                    </ul>
                </section>
            )}
            <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                {data.lessons.length ? <WeekGrid week={data.week} lessons={data.lessons} second={(l) => l.class_name} />
                    : <p className="py-8 text-center text-gray-600">لم تُسند إليك حصص في الجدول بعد.</p>}
            </section>
        </div>
    );
}
