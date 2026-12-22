import { STATUS_LABELS, countsText, days } from '../../lib/attendance';
import { formatDate } from '../../lib/format';

/** One student's attendance this year: the counts, then the latest days away or late. */
export default function AttendanceSummary({ data, showToday = false }) {
    if (!data) return null;
    return (
        <div className="text-sm text-gray-700">
            {showToday && data.today && <p className="font-bold">الحضور اليوم: {STATUS_LABELS[data.today]}</p>}
            <p>الحضور هذا العام: {countsText(data) || 'لا غياب ولا تأخر'} (من {days(data.recorded)} سُجّل فيها الحضور)</p>
            {data.last.length > 0 && (
                <details className="mt-1 print:hidden">
                    <summary className="cursor-pointer py-1 text-primary-700">آخر أيام الغياب والتأخر</summary>
                    <ul className="mt-1 space-y-1">
                        {data.last.map((d) => <li key={d.date}><bdi>{formatDate(d.date)}</bdi>: {STATUS_LABELS[d.status]}</li>)}
                    </ul>
                </details>
            )}
        </div>
    );
}
