import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, formatMoney } from '../../../lib/format';

const GROUPS = [
    ['عليهم متبقٍ', (s) => s.fee !== null && Number(s.remaining) > 0],
    ['لم يصدر لهم رسم', (s) => s.fee === null],
    ['سدّدوا', (s) => s.fee !== null && Number(s.remaining) <= 0],
];

/** A grade's students by where their exam fee stands, those to follow up first. */
export default function ExamFeeStudents({ grade, yearId }) {
    const [students, setStudents] = useState(null);
    const [failed, setFailed] = useState('');
    const load = () => {
        setFailed('');
        api.getExamFeeStudents(grade, yearId).then((r) => setStudents(r.students)).catch((err) => setFailed(errorText(err, 'تعذر تحميل الطلاب')));
    };
    useEffect(load, [grade, yearId]);

    if (failed) return <LoadError message={failed} onRetry={load} />;
    if (!students) return <p role="status" className="py-2 text-sm text-gray-600">جارٍ التحميل…</p>;
    return GROUPS.map(([label, fits]) => [label, students.filter(fits)]).filter(([, list]) => list.length > 0).map(([label, list]) => (
        <div key={label} className="mt-3 text-sm">
            <h4 className="font-bold text-gray-800">{label} ({list.length})</h4>
            <ul className="divide-y divide-gray-100">
                {list.map((s) => (
                    <li key={s.enrollment} className="py-2 flex flex-wrap justify-between gap-x-3">
                        <Link to={`/dashboard/students/${s.student}`} className="min-w-0 text-primary-700 underline">{s.name}</Link>
                        <span className="text-gray-600">
                            {s.fee !== null && (Number(s.remaining) > 0 ? <>المتبقي {formatMoney(s.remaining)} · </> : Number(s.fee) === 0 ? 'معفى · ' : <>دفع {formatMoney(s.paid)} · </>)}
                            <bdi dir="ltr">{s.parent_phone}</bdi>
                        </span>
                    </li>
                ))}
            </ul>
        </div>
    ));
}
