import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, formatMoney, monthLabel } from '../../../lib/format';

/** What approved months still owe each employee; nothing is shown when nothing is owed. */
export default function Arrears() {
    const [people, setPeople] = useState([]);
    const [error, setError] = useState('');
    const load = () => {
        setError('');
        api.getSalaryArrears().then(setPeople).catch((err) => setError(errorText(err, 'تعذر تحميل متأخرات الرواتب')));
    };
    useEffect(load, []);
    if (error) return <LoadError message={error} onRetry={load} />;
    if (!people.length) return null;
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            <h2 className="font-bold text-gray-800">رواتب معتمدة لم تُصرف كاملة: {formatMoney(people.reduce((s, p) => s + Number(p.total), 0))} ج.س</h2>
            <p className="mt-1 text-sm text-gray-600">افتح كشف الشهر لتسجيل ما تصرفه منه.</p>
            <ul className="mt-2 divide-y divide-gray-100 text-sm">
                {people.map((p) => (
                    <li key={p.employee} className="py-2.5">
                        <span className="flex justify-between gap-3 font-bold text-gray-900"><span>{p.name}</span><span>{formatMoney(p.total)}</span></span>
                        <span className="flex flex-wrap gap-x-4 text-gray-600">
                            {p.months.map((m) => <Link key={m.run} to={`/dashboard/payroll/${m.run}`} className="text-primary-700 underline">{monthLabel(m.year, m.month)}: {formatMoney(m.owed)}</Link>)}
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
