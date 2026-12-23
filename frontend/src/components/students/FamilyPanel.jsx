import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import api from '../../api';
import LoadError from '../common/LoadError';
import FamilyPaymentModal from '../dashboard/FamilyPaymentModal';
import { errorText, formatMoney } from '../../lib/format';

/**
 * Brothers and sisters at this school (same parent phone), with what each
 * owes this year: one call to the father, one total. Shown only when the
 * student has siblings this account may see.
 */
export default function FamilyPanel({ studentId, onHeld }) {
    const [paying, setPaying] = useState(false);
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const latest = useRef(0);
    // A reply for the sibling opened before must not show on this student's page.
    const load = () => {
        const request = ++latest.current;
        setData(null);
        setError('');
        api.getStudentFamily(studentId)
            .then((d) => { if (request === latest.current) setData(d); })
            .catch((err) => { if (request === latest.current) setError(errorText(err, 'تعذر تحميل الأسرة')); });
    };
    useEffect(load, [studentId]);

    if (error) return <LoadError message={error} onRetry={load} />;
    if (!data || data.members.length < 2) return null;

    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4">
            <h2 className="font-bold text-gray-900 flex items-center gap-2">
                <Users className="w-5 h-5 text-primary-600" aria-hidden /> الأسرة
            </h2>
            <p className="mt-1 text-sm text-gray-600">
                {data.parent_name} · <bdi dir="ltr">{data.parent_phone}</bdi>
            </p>
            <ul className="mt-3 divide-y divide-gray-100 text-sm">
                {data.members.map((m) => (
                    <li key={m.id} className="flex items-baseline justify-between gap-3 py-2">
                        <span className="min-w-0">
                            {m.is_self ? <b className="text-gray-900">{m.name}</b>
                                : <Link to={`/dashboard/students/${m.id}`} className="font-medium text-primary-700 underline">{m.name}</Link>}
                            <span className="block text-gray-600">{m.grade || 'غير مقيد هذا العام'}</span>
                        </span>
                        <span className="shrink-0 font-bold text-gray-900">{formatMoney(m.remaining)} ج.س</span>
                    </li>
                ))}
            </ul>
            <p className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm font-bold">
                <span>المتبقي على الأسرة{data.year ? ` لعام ${data.year}` : ''}</span>
                <span className="text-red-700">{formatMoney(data.total_remaining)} ج.س</span>
            </p>
            <button data-write type="button" onClick={() => setPaying(true)} className="mt-3 w-full rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200">دفعة واحدة عن عدة أبناء</button>
            {paying && <FamilyPaymentModal studentId={studentId} onClose={() => setPaying(false)} onHeld={() => { setPaying(false); onHeld(); }} />}
        </section>
    );
}
