import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import useOffline from '../common/useOffline';
import { formatMoney } from '../../lib/format';

/** This student's payments still on this device: the balance on the page does not count them yet. */
export default function WaitingSlips({ studentId, onSent }) {
    const mine = useOffline().slips.filter((s) => s.student?.id === studentId);
    const before = useRef(mine.length);
    useEffect(() => {
        if (mine.length < before.current) onSent();
        before.current = mine.length;
    }, [mine.length]);
    if (!mine.length) return null;
    return (
        <div role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 print:hidden">
            <p>على هذا الجهاز دفعات لهذا الطالب لم تُسجَّل في الخادم بعد، فلا تدخل في المتبقي:</p>
            <ul className="mt-1 space-y-1">
                {mine.map((s) => (
                    <li key={s.id}><Link to={`/dashboard/offline-payments/${s.slip}`} className="font-bold underline">السند المؤقت <bdi dir="ltr">{s.slip}</bdi></Link>: {formatMoney(s.amount)} ج.س{s.error && '، ولم يقبله الخادم'}</li>
                ))}
            </ul>
        </div>
    );
}
