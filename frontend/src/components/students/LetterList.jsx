import { Link } from 'react-router-dom';
import { formatDate } from '../../lib/format';

/** Issued papers, newest first; `withNames` when the list covers more than one student. */
export default function LetterList({ letters, withNames = false }) {
    return (
        <ul className="mt-2 divide-y divide-gray-100 text-sm">
            {letters.map((x) => (
                <li key={x.id} className="py-3 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 text-gray-600">
                        <Link to={`/dashboard/letters/${x.id}`} className="font-bold text-gray-800 hover:underline">
                            {x.kind_display} رقم <bdi>{x.number}</bdi>{withNames && `: ${x.student_name}`}
                        </Link>
                        <p>{withNames && `${x.class_name} · `}{x.addressed_to && `إلى ${x.addressed_to} · `}<bdi>{formatDate(x.issued_at)}</bdi> · <bdi>{x.issued_by}</bdi></p>
                    </div>
                    {x.voided_at && <span className="text-red-700">ملغاة: {x.void_reason}</span>}
                </li>
            ))}
        </ul>
    );
}
