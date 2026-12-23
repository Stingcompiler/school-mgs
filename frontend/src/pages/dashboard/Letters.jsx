/** Every transfer certificate and enrolment letter of a year, with the list of transferred students in Excel. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import api from '../../api';
import ExportButton from '../../components/common/ExportButton';
import LoadError from '../../components/common/LoadError';
import LetterList from '../../components/students/LetterList';
import { errorText, smallInputClass } from '../../lib/format';

export default function Letters() {
    const [years, setYears] = useState([]);
    const [year, setYear] = useState(''); // '' = the current year
    const [kind, setKind] = useState('');
    const [letters, setLetters] = useState(null);
    const [failed, setFailed] = useState('');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => { api.getAcademicYears().then(setYears).catch(() => {}); }, []);
    useEffect(() => {
        let live = true;
        setLetters(null);
        setFailed('');
        api.getLetters(year ? { year } : {}).then((rows) => live && setLetters(rows))
            .catch((err) => live && setFailed(errorText(err, 'تعذر تحميل السجل')));
        return () => { live = false; };
    }, [year, attempt]);

    const shown = (letters || []).filter((x) => !kind || x.kind === kind);

    return (
        <div className="space-y-6">
            <div>
                <Link to="/dashboard/students" className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800"><ArrowRight className="w-5 h-5" aria-hidden /> الطلاب</Link>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-bold text-gray-800">شهادات النقل والقيد</h1>
                    <ExportButton load={() => api.download('/letters/', year ? { year } : {})} />
                </div>
                <p className="mt-1 text-gray-600">تصدر الورقة من ملف الطالب. في ملف Excel قائمة المحوَّلين هذا العام، ومنهم من لم تصدر له شهادة.</p>
            </div>
            <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                <div className="grid gap-3 sm:grid-cols-2 max-w-md">
                    <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="العام الدراسي" className={smallInputClass}>
                        <option value="">العام الحالي</option>
                        {years.filter((y) => !y.is_current).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                    </select>
                    <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="نوع الورقة" className={smallInputClass}>
                        <option value="">كل الأوراق</option>
                        <option value="transfer">شهادات النقل</option>
                        <option value="enrolment">خطابات القيد</option>
                    </select>
                </div>
                {failed ? <LoadError message={failed} onRetry={() => setAttempt((n) => n + 1)} />
                    : !letters ? <p role="status" className="mt-4 text-gray-600">جارٍ التحميل…</p>
                        : shown.length ? <LetterList letters={shown} withNames />
                            : <p className="mt-4 text-gray-600">لم يصدر شيء في هذا العام.</p>}
            </section>
        </div>
    );
}
