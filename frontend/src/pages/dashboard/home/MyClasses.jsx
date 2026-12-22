import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { STUDENTS, countOf } from '../../../lib/format';

/** A teacher's classes this year: the subjects they teach in each and its students. */
export default function MyClasses() {
    const [data, setData] = useState(null);
    const [open, setOpen] = useState(null);
    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getMyClasses().then(setData).catch(() => setFailed(true)); };
    useEffect(load, []);
    if (failed) return <LoadError message="تعذر تحميل صفوفك" onRetry={load} />;
    if (!data) return null;
    return (
        <div className="bg-white rounded-2xl p-4 sm:p-6 ring-1 ring-gray-200">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <h2 className="font-bold text-gray-800 flex items-center gap-2"><BookOpen className="w-5 h-5 text-primary-600" /> صفوفي</h2>
                {data.classes.length > 0 && <Link to="/dashboard/attendance" className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">تسجيل الحضور</Link>}
            </div>
            {data.classes.length === 0 ? (
                <p className="text-gray-600 text-sm py-4 text-center">لم تُكلَّف بصفوف بعد. يكلّفك المالك أو مدير المرحلة من صفحة الامتحانات.</p>
            ) : (
                <div className="divide-y divide-gray-100">
                    {data.classes.map((c) => {
                        const key = `${c.grade}-${c.section || ''}`;
                        return (
                        <div key={key} className="py-3">
                            <button type="button" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}
                                className="w-full flex flex-wrap items-center justify-between gap-2 text-right">
                                <span>
                                    <span className="font-medium text-gray-800">{c.grade_name}</span>
                                    {c.stage_name && <span className="text-xs text-gray-600"> · {c.stage_name}</span>}
                                    <span className="block text-sm text-primary-700">{c.subjects.join('، ')}</span>
                                </span>
                                <span className="text-sm text-gray-600">{countOf(c.students.length, STUDENTS)} {open === key ? '▴' : '▾'}</span>
                            </button>
                            {c.open_exams?.map((exam) => <Link key={exam.id} to={`/dashboard/exams/${exam.id}${c.section ? `?section=${c.section}` : ''}`}
                                className="block py-2 text-sm font-bold text-primary-700 underline">فتح كشف الدرجات · {exam.name}</Link>)}
                            <Link to={`/dashboard/exams?grade=${c.grade}`} className="inline-block py-2 text-sm font-bold text-primary-700 hover:underline">امتحانات {c.grade_name}</Link>
                            {open === key && (
                                <ol className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm list-decimal list-inside text-gray-700">
                                    {c.students.map((s) => (
                                        <li key={s.code}>{s.name} <span className="text-xs text-gray-600 font-mono">{s.code}</span>
                                            {s.section && <span className="text-xs text-gray-600"> · فصل {s.section}</span>}
                                            {s.track && <span className="text-xs text-gray-600"> · {s.track}</span>}</li>
                                    ))}
                                </ol>
                            )}
                        </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
