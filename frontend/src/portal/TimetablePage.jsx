/** The class's week, a day at a time: a wide table does not fit a phone. */
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import portalApi from './api';
import LoadError from '../components/common/LoadError';
import { DAY_NAMES } from '../lib/timetable';
import { ContactSchool, Spinner, useTitle } from './shared';

export function PortalTimetable() {
    const { school } = useOutletContext();
    const { studentId } = useParams();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useTitle(`جدول الحصص · ${school.name}`);
    useEffect(() => {
        setError('');
        portalApi.timetable(studentId).then(setData).catch((e) => setError(e.message));
    }, [studentId, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
    if (!data) return <Spinner />;
    const days = data.days.map((day) => [day, data.lessons.filter((l) => l.day === day)]).filter(([, lessons]) => lessons.length);
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" aria-hidden /> الرئيسية
            </Link>
            <div>
                <h1 className="text-xl font-extrabold text-gray-900">جدول {data.name}</h1>
                <p className="text-gray-600">{data.grade}</p>
            </div>
            {days.length === 0 ? <p className="bg-white rounded-3xl shadow-sm p-6 text-gray-600">لا يوجد جدول لهذا الفصل بعد.</p> : days.map(([day, lessons]) => (
                <section key={day} className="bg-white rounded-3xl shadow-sm p-5 break-inside-avoid">
                    <h2 className="font-bold text-gray-900">{DAY_NAMES[day]}</h2>
                    <ol className="mt-2 divide-y divide-gray-100 text-sm">
                        {lessons.map((l) => (
                            <li key={l.period} className="flex gap-3 py-2">
                                <span className="w-16 shrink-0 text-gray-600">الحصة {l.period}</span>
                                <span className="min-w-0"><b className="text-gray-900">{l.subject}</b>{l.teacher && <span className="text-gray-600"> · {l.teacher}</span>}</span>
                            </li>
                        ))}
                    </ol>
                </section>
            ))}
            <ContactSchool school={school} />
        </div>
    );
}
