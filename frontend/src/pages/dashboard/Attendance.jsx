/** A day's attendance: each class's register, and for the office the absent students to call. */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import api from '../../api';
import ExportButton from '../../components/common/ExportButton';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { countsText, weekday } from '../../lib/attendance';
import { STUDENTS, countOf, errorText, khartoumToday, smallInputClass } from '../../lib/format';
import AbsentList from './attendance/AbsentList';

function ClassRow({ row, date }) {
    const query = new URLSearchParams({ grade: row.grade, ...(row.section && { section: row.section }), date });
    return (
        <li>
            <Link to={`/dashboard/attendance/class?${query}`} className="py-3 flex items-center justify-between gap-3 text-sm hover:bg-gray-50">
                <span className="min-w-0">
                    <span className="block font-bold text-gray-800">{row.grade_name}{row.section_name && ` (${row.section_name})`}</span>
                    <span className="text-gray-600">{countOf(row.students, STUDENTS)}</span>
                </span>
                <span className="flex items-center gap-1 text-left">
                    {row.recorded === 0 ? <span className="text-amber-900">لم يُسجَّل</span> : (
                        <span className="text-gray-700">
                            {row.recorded < row.students && `سُجّل ${row.recorded} من ${row.students} · `}{countsText(row) || 'لا غياب'}
                        </span>
                    )}
                    <ChevronLeft className="w-4 h-4 text-gray-600 shrink-0" aria-hidden />
                </span>
            </Link>
        </li>
    );
}

function PeriodReport({ yearStart }) {
    const today = khartoumToday();
    const [from, setFrom] = useState(`${today.slice(0, 8)}01` < yearStart ? yearStart : `${today.slice(0, 8)}01`);
    const [to, setTo] = useState(today);
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
            <h2 className="font-bold text-gray-800">تقرير فترة</h2>
            <p className="mt-1 text-sm text-gray-600">ملف فيه أيام حضور كل طالب وغيابه، وقائمة بكل غياب وسببه.</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
                <label className="text-sm text-gray-600">من<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={smallInputClass} /></label>
                <label className="text-sm text-gray-600">إلى<input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={smallInputClass} /></label>
                <ExportButton load={() => api.download('/attendance/', { from, to })} disabled={!from || !to} />
            </div>
        </section>
    );
}

export default function Attendance() {
    const { hasRole } = useAuth();
    const isTeacher = hasRole('teacher');
    const [params, setParams] = useSearchParams();
    const date = params.get('date') || khartoumToday();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const request = useRef(0);

    const load = async () => {
        const id = ++request.current;
        try {
            const next = await api.getAttendance(date);
            if (request.current !== id) return;
            setData(next);
            setFailed('');
            // Kept on the device, so a teacher can take today's registers if the connection drops.
            if (isTeacher && date === khartoumToday()) {
                next.classes.forEach((c) => api.getAttendanceSheet(c.grade, c.section, date).catch(() => null));
            }
        } catch (err) {
            if (request.current === id) setFailed(errorText(err, 'تعذر تحميل الحضور'));
        }
    };
    useEffect(() => { setData(null); setFailed(''); load(); }, [date]);

    const done = data?.classes.filter((c) => c.recorded > 0).length;
    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">الحضور</h1>
                    <p className="text-gray-600">{isTeacher ? 'اختر الفصل وسجّل من غاب أو تأخر.' : 'سجّل حضور كل فصل، ثم اتصل بأسر الغائبين واكتب السبب.'}</p>
                </div>
                <label className="text-sm text-gray-600">اليوم: {weekday(date)}
                    <input type="date" value={date} max={khartoumToday()} min={data?.year_start}
                        onChange={(e) => e.target.value && setParams({ date: e.target.value }, { replace: true })} className={smallInputClass} />
                </label>
            </div>
            {failed ? <LoadError message={failed} onRetry={load} /> : !data ? <p role="status" className="text-gray-600">جارٍ التحميل…</p> : (
                <div className={`grid gap-6 items-start ${data.absent ? 'lg:grid-cols-5' : ''}`}>
                    <section className={`bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 ${data.absent ? 'lg:col-span-2' : ''}`}>
                        <h2 className="font-bold text-gray-800">الفصول</h2>
                        {data.classes.length === 0 ? (
                            <p className="mt-2 text-sm text-gray-600">{isTeacher ? 'لم تُكلَّف بصفوف بعد. يكلّفك المالك أو مدير المرحلة من صفحة الامتحانات.' : 'لا يوجد طلاب مقيدون في العام الحالي.'}</p>
                        ) : (
                            <>
                                <p className="mt-1 text-sm text-gray-600">سُجّل حضور {done} من {data.classes.length}</p>
                                <ul className="mt-2 divide-y divide-gray-100">
                                    {data.classes.map((c) => <ClassRow key={`${c.grade}-${c.section}`} row={c} date={date} />)}
                                </ul>
                            </>
                        )}
                    </section>
                    {data.absent && (
                        <div className="space-y-6 lg:col-span-3">
                            <AbsentList rows={data.absent} date={date} reload={load} />
                            <PeriodReport yearStart={data.year_start} />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
