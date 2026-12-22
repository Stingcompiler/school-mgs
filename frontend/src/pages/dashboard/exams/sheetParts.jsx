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

/** A score as the server holds it once saved (null: the cell is empty); sent as `was`. */
export const wasOf = (s) => (s.status === 'present' && (s.score === '' || s.score == null)
    ? null : { status: s.status, score: s.score === '' ? null : s.score });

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

/** The scores still to be entered for these rows, shaped like the sheet's own `missing`. */
export function missingIn(rows, subjects) {
    const counts = subjects.map((s) => ({
        subject_name: s.name,
        missing: rows.filter((r) => r.cells.some((c) => c.exam_subject === s.id && c.applies && !c.status)).length,
    }));
    return { subjects: counts, total_missing: counts.reduce((sum, s) => sum + s.missing, 0) };
}

/** Scores changed after they were first entered. */
export function ScoreChanges({ changes }) {
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 print:hidden">
            <h2 className="font-bold text-gray-800 mb-3">سجل تعديل الدرجات</h2>
            {changes.length === 0 ? <p className="text-sm text-gray-600">لم تُعدَّل أي درجة بعد رصدها.</p> : (
                <div className="divide-y divide-gray-100 text-sm">
                    {changes.map((c, i) => (
                        <div key={i} className="py-2">
                            <span className="font-medium">{c.student_name}</span> — {c.subject_name}: {c.old ?? '-'} ← {c.new ?? '-'}
                            <span className="text-gray-600"> · {c.user} · {formatDate(c.changed_at)}{c.reason && ` · ${c.reason}`}</span>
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
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 print:hidden">
            <h2 className="font-bold text-gray-800 mb-3">مراحل الامتحان</h2>
            <div className="divide-y divide-gray-100 text-sm">
                {events.map((e, i) => (
                    <div key={i} className="py-2">
                        <span className="font-medium">{e.action_display}</span>
                        <span className="text-gray-600"> · {e.user || '-'} · {formatDate(e.created_at)}</span>
                        {e.reason && <span className="text-gray-700"> — {e.reason}</span>}
                    </div>
                ))}
            </div>
        </div>
    );
}

/** Printed above the sheet: school, exam and whether it is final. */
export function SheetPrintHeader({ schoolName, exam, section }) {
    return (
        <div className="hidden print:block text-center mb-4">
            <h1 className="text-xl font-bold">{schoolName}</h1>
            <p>كشف نتيجة {exam.name} — {exam.grade_name}{section && ` — ${section}`} — {exam.year_name}</p>
            {/* A sheet still being entered or reviewed must not pass for the final result. */}
            {['approved', 'published'].includes(exam.status)
                ? <p className="text-sm">الحالة: {exam.status_display}</p>
                : <p className="mt-2 inline-block border-2 border-black px-3 py-1 font-bold">مسودة — غير معتمد</p>}
        </div>
    );
}

/** Printed under the sheet. */
export function SheetSignatures() {
    return (
        <div className="hidden print:grid grid-cols-3 gap-8 pt-10 text-sm">
            <p>المعلم: ..................</p>
            <p>وكيل الشؤون الأكاديمية: ..................</p>
            <p>مدير المدرسة: ..................</p>
        </div>
    );
}
