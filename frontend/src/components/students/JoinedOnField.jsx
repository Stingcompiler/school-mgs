import { useEffect, useId, useState } from 'react';
import api from '../../api';
import { inputClass, khartoumToday } from '../../lib/format';

/** For a student who came after the year began. Left unticked, nothing is recorded and the whole year is billed. */
export default function JoinedOnField({ year, value, onChange }) {
    const id = useId();
    const [byMonth, setByMonth] = useState(null); // unknown until loaded: say nothing about the fees
    useEffect(() => { api.getLateJoiners().then((r) => setByMonth(r.by_month)).catch(() => {}); }, []);

    const today = khartoumToday();
    if (!year || year.start_date >= today) return null;
    return (
        <div>
            <label className="flex items-center gap-2 text-gray-700 font-medium">
                <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked ? (today > year.end_date ? year.end_date : today) : '')} />
                التحق بعد بداية العام
            </label>
            {value && (
                <div className="mt-2">
                    <label htmlFor={id} className="block text-sm text-gray-600 mb-1">تاريخ الالتحاق</label>
                    <input id={id} type="date" required min={year.start_date} max={year.end_date} value={value} onChange={(e) => e.target.value && onChange(e.target.value)} className={inputClass} />
                    {byMonth !== null && (
                        <p className="mt-1 text-sm text-gray-600">
                            {byMonth ? 'تُحسب الرسوم الدراسية عن الأشهر الباقية، ومنها شهر الالتحاق.' : 'تُحسب رسوم العام كاملة.'} ولا يستحق قسط قبل هذا التاريخ.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
