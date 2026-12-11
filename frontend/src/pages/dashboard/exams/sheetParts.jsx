import { formatDate, formatMark } from '../../../lib/format';

/* Pieces of the exam grade sheet (ExamSheet.jsx): reading cells, and its history panels. */

// Typing these in a cell records absent / exempt instead of a mark.
export const ABSENT = 'غ';
export const EXEMPT = 'م';

export const keyOf = (enrollment, examSubject) => `${enrollment}-${examSubject}`;

export function cellText(cell) {
    if (!cell || !cell.applies || !cell.status) return '';
    if (cell.status === 'absent') return ABSENT;
    if (cell.status === 'exempt') return EXEMPT;
    return formatMark(cell.score);
}

/** Parse a typed cell: null when valid and empty, else {status, score} or {error}. */
export function parseCell(text, maxScore) {
    const value = (text || '').trim();
    if (value === '') return { status: 'present', score: '' };
    if (value === ABSENT || value === 'غائب') return { status: 'absent', score: null };
    if (value === EXEMPT || value === 'معفى') return { status: 'exempt', score: null };
    const number = Number(value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.'));
    if (Number.isNaN(number) || number < 0 || number > Number(maxScore)) return { error: true };
    return { status: 'present', score: number };
}

/** Scores changed after they were first entered. */
export function ScoreChanges({ changes }) {
    return (
        <div className="bg-white rounded-2xl shadow-sm ring-1 ring-gray-200 p-6 print:hidden">
            <h2 className="font-bold text-gray-800 mb-3">سجل تعديل الدرجات</h2>
            {changes.length === 0 ? <p className="text-sm text-gray-500">لم تُعدَّل أي درجة بعد رصدها.</p> : (
                <div className="divide-y divide-gray-100 text-sm">
                    {changes.map((c, i) => (
                        <div key={i} className="py-2">
                            <span className="font-medium">{c.student_name}</span> — {c.subject_name}: {c.old ?? '-'} ← {c.new ?? '-'}
                            <span className="text-gray-500"> · {c.user} · {formatDate(c.changed_at)}{c.reason && ` · ${c.reason}`}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Submitted, returned, approved, published, reopened: who and when. */
export function ExamEvents({ events }) {
    if (!events.length) return null;
    return (
        <div className="bg-white rounded-2xl shadow-sm ring-1 ring-gray-200 p-6 print:hidden">
            <h2 className="font-bold text-gray-800 mb-3">مراحل الامتحان</h2>
            <div className="divide-y divide-gray-100 text-sm">
                {events.map((e, i) => (
                    <div key={i} className="py-2">
                        <span className="font-medium">{e.action_display}</span>
                        <span className="text-gray-500"> · {e.user || '-'} · {formatDate(e.created_at)}</span>
                        {e.reason && <span className="text-gray-700"> — {e.reason}</span>}
                    </div>
                ))}
            </div>
        </div>
    );
}
