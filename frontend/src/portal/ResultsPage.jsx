/** Published exam results. */
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowRight, Award, Printer, Wallet } from 'lucide-react';
import portalApi from './api';
import LoadError from '../components/common/LoadError';
import { OUTCOME_LABELS, formatDate } from '../lib/format';
import { useTitle, Spinner, ContactSchool } from './shared';

const markText = (subject) => {
    if (subject.status === 'absent') return 'غائب';
    if (subject.status === 'exempt') return 'معفى';
    return subject.score ?? '—';
};

export function PortalResults() {
    const { school, theme, me } = useOutletContext();
    const { studentId } = useParams();
    const [yearId, setYearId] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useTitle(`النتائج · ${school.name}`);

    useEffect(() => {
        setError('');
        portalApi.results(studentId, yearId).then(setData).catch((e) => setError(e.message));
    }, [studentId, yearId, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;;
    if (!data) return <Spinner />;
    return (
        <div className="space-y-5">
            <div className="flex items-center justify-between print:hidden">
                <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                    <ArrowRight className="w-4 h-4" /> الرئيسية
                </Link>
                {data.exams.length > 0 && (
                    <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                        <Printer className="w-4 h-4" /> طباعة
                    </button>
                )}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-extrabold text-gray-900">نتائج {data.student.name}</h1>
                    <p className="text-gray-600">
                        {data.grade ? `${data.grade}${data.specialization ? ` · ${data.specialization}` : ''} · ${data.year}` : 'لا يوجد قيد في هذا العام'}
                    </p>
                </div>
                <div className="flex gap-2 print:hidden">
                    {me.can_see_fees && (
                        <Link to={`/portal/${school.slug}/students/${studentId}`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                            <Wallet className="w-4 h-4" style={{ color: theme.main }} /> الرسوم
                        </Link>
                    )}
                    {data.years.length > 1 && (
                        <select value={data.year_id || ''} onChange={(ev) => setYearId(ev.target.value)} aria-label="العام الدراسي"
                            className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm">
                            {data.years.map((y) => <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (الحالي)' : ''}</option>)}
                        </select>
                    )}
                </div>
            </div>

            {data.exams.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-600">
                    <Award className="w-10 h-10 mx-auto text-gray-300" />
                    <p className="mt-3">لا توجد نتائج منشورة لهذا العام بعد. تظهر هنا حين تنشرها المدرسة.</p>
                </div>
            ) : data.exams.slice().reverse().map((exam) => {
                const outcome = OUTCOME_LABELS[exam.outcome];
                return (
                    <section key={exam.id} className="bg-white rounded-3xl shadow-sm overflow-hidden print:shadow-none print:border print:border-gray-300 break-inside-avoid">
                        <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h2 className="font-bold text-gray-900">{exam.name}</h2>
                                <p className="text-xs text-gray-600 mt-0.5">{exam.kind_display}{exam.exam_date ? ` · ${formatDate(exam.exam_date)}` : ''}</p>
                            </div>
                            {outcome && <span className={`shrink-0 text-sm font-extrabold ${outcome.className}`}>{outcome.label}</span>}
                        </div>
                        <div className="mx-5 mb-4 grid grid-cols-2 gap-4 py-3 border-t border-gray-200">
                            <div>
                                <p className="text-xs text-gray-600">النسبة</p>
                                <p className="text-2xl font-extrabold" style={{ color: theme.ink }}>{exam.percentage != null ? `${Number(exam.percentage)}%` : '—'}</p>
                            </div>
                            <div>
                                <p className="text-xs text-gray-600">{exam.rank ? 'الترتيب' : 'المجموع'}</p>
                                <p className="text-lg font-extrabold text-gray-800 mt-1">
                                    {exam.rank ? `${exam.rank} من ${exam.class_size}` : `${exam.total ?? '—'} / ${exam.max_total}`}
                                </p>
                                {exam.section_rank && <p className="text-xs text-gray-600">في الفصل: {exam.section_rank} من {exam.section_size}</p>}
                            </div>
                        </div>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="bg-gray-50 text-gray-600 text-xs">
                                    <th className="text-right font-medium px-5 py-2">المادة</th>
                                    <th className="font-medium px-2 py-2">الدرجة</th>
                                    <th className="font-medium px-5 py-2">من</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {exam.subjects.map((sub) => (
                                    <tr key={sub.name}>
                                        <td className="px-5 py-2.5 text-gray-800">{sub.name}</td>
                                        <td className={`px-2 py-2.5 text-center font-bold ${sub.passed === false ? 'text-red-600' : 'text-gray-900'}`}>{markText(sub)}</td>
                                        <td className="px-5 py-2.5 text-center text-gray-600">{sub.max_score}</td>
                                    </tr>
                                ))}
                            </tbody>
                            {exam.rank && (
                                <tfoot>
                                    <tr className="bg-gray-50 font-bold">
                                        <td className="px-5 py-2.5">المجموع</td>
                                        <td className="px-2 py-2.5 text-center">{exam.total ?? '—'}</td>
                                        <td className="px-5 py-2.5 text-center text-gray-600">{exam.max_total}</td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                        {exam.failed_subjects?.length > 0 && (
                            <p className="px-5 py-3 text-xs text-red-700 bg-red-50">المواد بالأحمر دون درجة النجاح.</p>
                        )}
                    </section>
                );
            })}
            <ContactSchool school={school} />
        </div>
    );
}
