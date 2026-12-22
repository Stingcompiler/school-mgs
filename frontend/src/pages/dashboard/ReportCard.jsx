import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { OUTCOME_LABELS, formatDate, formatMark } from '../../lib/format';

function scoreText(subject) {
    if (subject.status === 'absent') return 'غائب';
    if (subject.status === 'exempt') return 'معفى';
    return subject.score ?? '-';
}

/** A student's published results for one year, laid out for printing. */
function ReportCard() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const [params, setParams] = useSearchParams();
    const [card, setCard] = useState(null);
    const [years, setYears] = useState([]);
    const [error, setError] = useState('');
    const year = params.get('year') || '';

    useEffect(() => {
        api.getStudent(id).then((student) => {
            setYears((student.enrollments || []).map((e) => ({ id: e.academic_year, name: e.academic_year_name })));
        }).catch(() => {});
    }, [id]);

    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        setCard(null);
        setError('');
        api.getReportCard(id, year).then(setCard).catch(() => setError('تعذر تحميل كشف الدرجات. أعد تحميل الصفحة.'));
    }, [id, year, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
    if (!card) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent" />
            </div>
        );
    }

    return (
        <div className="max-w-3xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <Link to={`/dashboard/students/${id}`} className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800">
                    <ArrowRight className="w-5 h-5" /> ملف الطالب
                </Link>
                <div className="flex gap-2">
                    {years.length > 1 && (
                        <select value={year} onChange={(e) => setParams(e.target.value ? { year: e.target.value } : {})} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                            <option value="">العام الحالي</option>
                            {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                        </select>
                    )}
                    <button onClick={() => window.print()} disabled={!card.exams.length} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">
                        <Printer className="w-5 h-5" /> طباعة
                    </button>
                </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-8 print:shadow-none print:p-0 space-y-6">
                <div className="text-center border-b border-gray-200 pb-4">
                    <h1 className="text-xl font-bold text-gray-900">{schoolName}</h1>
                    <p className="text-gray-600 mt-1">كشف درجات الطالب</p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                    <div><p className="text-gray-600">الطالب</p><p className="font-bold text-gray-900">{card.student.name}</p></div>
                    <div><p className="text-gray-600">الكود</p><p className="font-bold text-gray-900 font-mono">{card.student.code}</p></div>
                    <div><p className="text-gray-600">العام الدراسي</p><p className="font-bold text-gray-900">{card.year || '-'}</p></div>
                    <div>
                        <p className="text-gray-600">الصف</p>
                        <p className="font-bold text-gray-900">{card.grade || '-'}{card.specialization && ` — ${card.specialization}`}</p>
                    </div>
                </div>

                {card.exams.length === 0 && (
                    <p className="text-center text-gray-600 py-8">لا توجد نتائج منشورة لهذا الطالب في هذا العام.</p>
                )}

                {card.exams.map((exam) => (
                    <div key={exam.id} className="print:break-inside-avoid">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                            <h2 className="font-bold text-gray-800">{exam.name}</h2>
                            <span className="text-sm text-gray-600">{exam.kind_display}{exam.exam_date && ` · ${formatDate(exam.exam_date)}`}</span>
                        </div>
                        <table className="w-full text-sm border border-gray-200">
                            <thead className="bg-gray-50 print:bg-transparent">
                                <tr>
                                    <th className="text-right p-2 border-b border-gray-200">المادة</th>
                                    <th className="text-center p-2 border-b border-gray-200">الدرجة الكاملة</th>
                                    <th className="text-center p-2 border-b border-gray-200">درجة النجاح</th>
                                    <th className="text-center p-2 border-b border-gray-200">درجة الطالب</th>
                                </tr>
                            </thead>
                            <tbody>
                                {exam.subjects.map((s) => (
                                    <tr key={s.name} className="border-b border-gray-100">
                                        <td className="p-2">{s.name}</td>
                                        <td className="p-2 text-center">{s.max_score}</td>
                                        <td className="p-2 text-center">{s.pass_score}</td>
                                        <td className={`p-2 text-center font-medium ${s.passed === false ? 'text-red-600 print:underline' : ''}`}>{scoreText(s)}</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot className="bg-gray-50 print:bg-transparent font-medium">
                                <tr>
                                    <td className="p-2">المجموع</td>
                                    <td className="p-2 text-center">{exam.max_total}</td>
                                    <td className="p-2" />
                                    <td className="p-2 text-center">{exam.total}</td>
                                </tr>
                            </tfoot>
                        </table>
                        <div className="flex flex-wrap gap-6 mt-2 text-sm">
                            <span>النسبة: <b>{exam.percentage ? `${formatMark(exam.percentage)}%` : '-'}</b></span>
                            <span>النتيجة: <b className={OUTCOME_LABELS[exam.outcome].className}>{OUTCOME_LABELS[exam.outcome].label}</b></span>
                            {exam.rank && <span>الترتيب: <b>{exam.rank}</b> من {exam.class_size}</span>}
                            {exam.section_rank && <span>الترتيب في الفصل: <b>{exam.section_rank}</b> من {exam.section_size}</span>}
                            {exam.failed_subjects.length > 0 && <span className="text-red-600">مواد الرسوب: {exam.failed_subjects.join('، ')}</span>}
                        </div>
                    </div>
                ))}

                {card.exams.length > 0 && (
                    <div className="grid grid-cols-2 gap-8 pt-8 text-sm text-gray-600">
                        <p>توقيع ولي الأمر: ..................</p>
                        <p>توقيع مدير المدرسة: ..................</p>
                    </div>
                )}
            </div>
        </div>
    );
}

export default ReportCard;
