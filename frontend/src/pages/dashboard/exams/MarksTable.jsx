import { OUTCOME_LABELS, SPEC_LABELS, formatMark } from '../../../lib/format';
import { keyOf } from './sheetParts';

/** The grid of an exam sheet: a row per student, a cell per subject, then totals and ranks. */
export default function MarksTable({
    subjects, rows, values, original, invalidKeys, editing, showResults, onType, onEditSubject,
}) {
    const subjectsById = Object.fromEntries(subjects.map((s) => [s.id, s]));
    const bySection = rows.some((r) => r.section);

    // Enter / arrow keys move between cells like a spreadsheet.
    const onKeyDown = (e, rowIndex, colIndex) => {
        const moves = { Enter: [1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0] };
        const move = moves[e.key];
        if (!move) return;
        e.preventDefault();
        let r = rowIndex + move[0];
        while (r >= 0 && r < rows.length) {
            const next = document.querySelector(`[data-cell="${r}-${colIndex}"]`);
            if (next) { next.focus(); next.select(); return; }
            r += move[0];
        }
    };

    return (
        <table className="w-full text-sm border-collapse">
            <thead>
                <tr className="bg-gray-50 text-gray-600">
                    <th className="sticky right-0 bg-gray-50 text-right font-medium p-3 min-w-[160px]">الطالب</th>
                    {subjects.map((s) => (
                        <th
                            key={s.id}
                            onClick={() => onEditSubject?.(s)}
                            className={`text-center font-medium p-3 min-w-[84px] ${onEditSubject ? 'cursor-pointer hover:bg-gray-100' : ''}`}
                            title={onEditSubject ? 'اضغط لتعديل الدرجة الكاملة ودرجة النجاح' : undefined}
                        >
                            <div>{s.name}</div>
                            <div className="text-xs text-gray-600 font-normal">
                                {s.max_score} / نجاح {s.pass_score}
                                {s.specialization && ` · ${SPEC_LABELS[s.specialization]}`}
                            </div>
                        </th>
                    ))}
                    {showResults && (
                        <>
                            <th className="text-center font-medium p-3">المجموع</th>
                            <th className="text-center font-medium p-3">النسبة</th>
                            <th className="text-center font-medium p-3">النتيجة</th>
                            <th className="text-center font-medium p-3">الترتيب</th>
                            {bySection && <th className="text-center font-medium p-3">الترتيب في الفصل</th>}
                        </>
                    )}
                </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
                {rows.map((row, rowIndex) => (
                    <tr key={row.enrollment} className="hover:bg-gray-50/50">
                        <td className="sticky right-0 bg-white p-3">
                            <div className="font-medium text-gray-800">{row.student_name}</div>
                            <div className="text-xs text-gray-600 font-mono">{row.student_code}{bySection && row.section_name && <span className="font-sans"> · فصل {row.section_name}</span>}</div>
                        </td>
                        {row.cells.map((cell, colIndex) => {
                            if (!cell.applies) {
                                return <td key={cell.exam_subject} className="p-2 text-center text-gray-300">—</td>;
                            }
                            const key = keyOf(row.enrollment, cell.exam_subject);
                            const canType = editing && subjectsById[cell.exam_subject]?.editable;
                            const failed = cell.passed === false && values[key] === original[key];
                            if (!canType) {
                                return (
                                    <td key={cell.exam_subject} className={`p-2 text-center ${failed ? 'text-red-600 font-medium' : 'text-gray-800'}`}>
                                        {values[key] || <span className="text-gray-300">·</span>}
                                    </td>
                                );
                            }
                            return (
                                <td key={cell.exam_subject} className="p-1 text-center">
                                    <input
                                        data-cell={`${rowIndex}-${colIndex}`}
                                        value={values[key] ?? ''}
                                        onChange={(e) => onType(key, e.target.value)}
                                        onKeyDown={(e) => onKeyDown(e, rowIndex, colIndex)}
                                        inputMode="decimal"
                                        aria-label={`${row.student_name} — ${subjectsById[cell.exam_subject].name}`}
                                        className={`w-16 px-2 py-1.5 text-center rounded-lg border outline-none focus:ring-2 focus:ring-primary-500/30 ${
                                            invalidKeys.has(key) ? 'border-red-400 bg-red-50'
                                                : values[key] !== original[key] ? 'border-amber-400 bg-amber-50'
                                                    : failed ? 'border-gray-200 text-red-600' : 'border-gray-200'
                                        }`}
                                    />
                                </td>
                            );
                        })}
                        {showResults && (
                            <>
                                <td className="p-3 text-center text-gray-700">{formatMark(row.total)}<span className="text-gray-600 text-xs"> / {formatMark(row.max_total)}</span></td>
                                <td className="p-3 text-center font-medium">{row.percentage ? `${formatMark(row.percentage)}%` : '-'}</td>
                                <td className={`p-3 text-center font-medium ${OUTCOME_LABELS[row.outcome].className}`} title={row.failed_subjects.join('، ')}>
                                    {OUTCOME_LABELS[row.outcome].label}
                                </td>
                                <td className="p-3 text-center text-gray-700">{row.rank ?? '-'}</td>
                                {bySection && <td className="p-3 text-center text-gray-700">{row.section_rank ?? '-'}</td>}
                            </>
                        )}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
