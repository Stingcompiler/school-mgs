import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Printer, Save, Send, CheckCircle2, Globe, RotateCcw, Undo2, History, RefreshCw, Trash2 } from 'lucide-react';
import api from '../../api';
import { pendingScores } from '../../lib/offline';
import { useAuth } from '../../context/AuthContext';
import {
    EXAM_STATUS_STYLES, OUTCOME_LABELS, SPEC_LABELS, errorText, formatDate, formatMark,
} from '../../lib/format';

// Typing these in a cell records absent / exempt instead of a mark.
const ABSENT = 'غ';
const EXEMPT = 'م';

const keyOf = (enrollment, examSubject) => `${enrollment}-${examSubject}`;

function cellText(cell) {
    if (!cell || !cell.applies || !cell.status) return '';
    if (cell.status === 'absent') return ABSENT;
    if (cell.status === 'exempt') return EXEMPT;
    return formatMark(cell.score);
}

/** Parse a typed cell: null when valid and empty, else {status, score} or {error}. */
function parseCell(text, maxScore) {
    const value = (text || '').trim();
    if (value === '') return { status: 'present', score: '' };
    if (value === ABSENT || value === 'غائب') return { status: 'absent', score: null };
    if (value === EXEMPT || value === 'معفى') return { status: 'exempt', score: null };
    const number = Number(value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.'));
    if (Number.isNaN(number) || number < 0 || number > Number(maxScore)) return { error: true };
    return { status: 'present', score: number };
}

function ExamSheet() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasRole } = useAuth();
    const isAdmin = hasRole('admin');
    const isStaff = hasRole('admin', 'academic');
    const isTeacher = hasRole('teacher');

    const [sheet, setSheet] = useState(null);
    const [values, setValues] = useState({});
    const [original, setOriginal] = useState({});
    const [saving, setSaving] = useState(false);
    const [toast, setToast] = useState(null);
    const [changes, setChanges] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    const load = () => api.getExamSheet(id).then((data) => {
        const initial = {};
        data.rows.forEach((row) => row.cells.forEach((cell) => {
            if (cell.applies) initial[keyOf(row.enrollment, cell.exam_subject)] = cellText(cell);
        }));
        // Scores entered offline and not sent yet show as entered.
        pendingScores(id).forEach((s) => {
            const key = keyOf(s.enrollment, s.exam_subject);
            if (key in initial) initial[key] = cellText({ ...s, applies: true });
        });
        setSheet(data);
        setValues(initial);
        setOriginal(initial);
    }).catch((err) => notify('error', errorText(err, 'تعذر تحميل الامتحان')));

    useEffect(() => { load(); }, [id]);

    const subjectsById = useMemo(
        () => Object.fromEntries((sheet?.subjects || []).map((s) => [s.id, s])), [sheet],
    );
    const dirtyKeys = Object.keys(values).filter((k) => values[k] !== original[k]);
    const invalidKeys = new Set(Object.keys(values).filter((k) => {
        const subject = subjectsById[k.split('-')[1]];
        return subject && parseCell(values[k], subject.max_score).error;
    }));

    useEffect(() => {
        if (!dirtyKeys.length) return undefined;
        const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [dirtyKeys.length]);

    if (!sheet) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent" />
            </div>
        );
    }

    const { exam, subjects, rows, missing, events } = sheet;
    const editing = sheet.can_edit;
    const wasReopened = events.some((e) => e.action === 'reopened');

    const save = async () => {
        if (invalidKeys.size) {
            notify('error', 'صحّح الخانات المظللة بالأحمر: درجة خارج المدى أو قيمة غير مفهومة.');
            return;
        }
        let reason = '';
        const correctsOld = dirtyKeys.some((k) => original[k] !== '');
        if (wasReopened && correctsOld) {
            reason = window.prompt('سبب تعديل الدرجات بعد إعادة فتح الامتحان (يُحفظ في سجل التعديلات):') || '';
            if (!reason.trim()) return;
        }
        const scores = dirtyKeys.map((k) => {
            const [enrollment, examSubject] = k.split('-').map(Number);
            const parsed = parseCell(values[k], subjectsById[examSubject].max_score);
            return { enrollment, exam_subject: examSubject, status: parsed.status, score: parsed.score, reason };
        });
        setSaving(true);
        try {
            const r = await api.saveScores(id, scores);
            if (r.queued) {
                notify('success', `لا يوجد اتصال: حُفظت ${scores.length} درجة على هذا الجهاز وتُرسل تلقائياً عند عودة الاتصال.`);
                setOriginal(values);
            } else {
                notify('success', `تم حفظ ${r.saved} درجة`);
                await load();
            }
        } catch (err) {
            notify('error', errorText(err, 'تعذر حفظ الدرجات'));
        } finally {
            setSaving(false);
        }
    };

    const transition = async (action, { confirm, askReason } = {}) => {
        if (dirtyKeys.length) {
            notify('error', 'احفظ الدرجات المعدّلة أولاً.');
            return;
        }
        let reason = '';
        if (askReason) {
            reason = window.prompt(askReason) || '';
            if (!reason.trim()) return;
        } else if (confirm && !window.confirm(confirm)) {
            return;
        }
        try {
            await api.examTransition(id, action, reason);
            notify('success', 'تم');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر تنفيذ الإجراء'));
        }
    };

    const removeExam = async () => {
        if (!window.confirm(`حذف «${exam.name}»؟ لا يُحذف إلا امتحان لم تُرصد فيه درجات.`)) return;
        try {
            await api.deleteExam(id);
            navigate('/dashboard/exams');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحذف'));
        }
    };

    const syncSubjects = async () => {
        try {
            const r = await api.syncExamSubjects(id);
            notify('success', r.added ? `أُضيفت ${r.added} مادة` : 'مواد الامتحان مطابقة لمواد الصف');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر التحديث'));
        }
    };

    const editMarks = async (subject) => {
        if (!(isStaff && exam.status === 'draft')) return;
        const max = window.prompt(`الدرجة الكاملة لمادة ${subject.name} في هذا الامتحان:`, subject.max_score);
        if (max === null) return;
        const pass = window.prompt(`درجة النجاح لمادة ${subject.name}:`, subject.pass_score);
        if (pass === null) return;
        try {
            await api.updateExamSubject(subject.id, { max_score: Number(max), pass_score: Number(pass) });
            notify('success', 'تم تعديل درجات المادة');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر التعديل'));
        }
    };

    const showChanges = async () => {
        try {
            setChanges(await api.getExamChanges(id));
        } catch (err) {
            notify('error', errorText(err, 'تعذر تحميل السجل'));
        }
    };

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

    const showResults = !isTeacher;

    return (
        <div className="space-y-6">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}

            <div className="hidden print:block text-center mb-4">
                <h1 className="text-xl font-bold">{schoolName}</h1>
                <p>كشف نتيجة {exam.name} — {exam.grade_name} — {exam.year_name}</p>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
                <div>
                    <Link to="/dashboard/exams" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-primary-600 mb-2">
                        <ArrowRight className="w-4 h-4" /> الامتحانات
                    </Link>
                    <h1 className="text-2xl font-bold text-gray-800">{exam.name}</h1>
                    <p className="text-gray-500">
                        {exam.grade_name} · {exam.year_name} · {exam.kind_display}
                        {exam.exam_date && ` · ${formatDate(exam.exam_date)}`}
                    </p>
                    <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium ${EXAM_STATUS_STYLES[exam.status]}`}>
                        {exam.status_display}
                    </span>
                </div>
                <div className="flex flex-wrap gap-2">
                    {editing && (
                        <button data-write onClick={save} disabled={saving || !dirtyKeys.length} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl gradient-primary text-white text-sm font-medium disabled:opacity-50">
                            <Save className="w-4 h-4" /> {saving ? 'جاري الحفظ...' : `حفظ${dirtyKeys.length ? ` (${dirtyKeys.length})` : ''}`}
                        </button>
                    )}
                    {isStaff && exam.status === 'draft' && (
                        <button data-write onClick={() => transition('submit', { confirm: 'إرسال الامتحان للمراجعة؟ لن تُعدَّل الدرجات بعدها إلا بإعادته للرصد.' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-medium">
                            <Send className="w-4 h-4" /> إرسال للمراجعة
                        </button>
                    )}
                    {isAdmin && exam.status === 'submitted' && (
                        <>
                            <button data-write onClick={() => transition('approve', { confirm: 'اعتماد النتيجة؟' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 text-white text-sm font-medium">
                                <CheckCircle2 className="w-4 h-4" /> اعتماد
                            </button>
                            <button data-write onClick={() => transition('return', { askReason: 'سبب الإعادة للرصد (يظهر لمن يرصد):' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">
                                <Undo2 className="w-4 h-4" /> إعادة للرصد
                            </button>
                        </>
                    )}
                    {isAdmin && exam.status === 'approved' && (
                        <button data-write onClick={() => transition('publish', { confirm: 'نشر النتيجة؟ ستظهر في كشوف درجات الطلاب.' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-green-600 text-white text-sm font-medium">
                            <Globe className="w-4 h-4" /> نشر
                        </button>
                    )}
                    {isAdmin && ['approved', 'published'].includes(exam.status) && (
                        <button data-write onClick={() => transition('reopen', { askReason: 'سبب إعادة فتح الامتحان لتعديل الدرجات (يُحفظ في السجل):' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-50 text-red-600 text-sm font-medium">
                            <RotateCcw className="w-4 h-4" /> إعادة فتح
                        </button>
                    )}
                    {isStaff && exam.status === 'draft' && (
                        <button data-write onClick={syncSubjects} title="إضافة مواد أُسندت للصف بعد إنشاء الامتحان" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm">
                            <RefreshCw className="w-4 h-4" />
                        </button>
                    )}
                    {isStaff && (
                        <button onClick={showChanges} title="سجل تعديل الدرجات" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm">
                            <History className="w-4 h-4" />
                        </button>
                    )}
                    <button onClick={() => window.print()} title="طباعة" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm">
                        <Printer className="w-4 h-4" />
                    </button>
                    {isStaff && exam.status === 'draft' && (
                        <button data-write onClick={removeExam} title="حذف الامتحان" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 text-red-600 text-sm">
                            <Trash2 className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </div>

            {events[0]?.action === 'returned' && exam.status === 'draft' && (
                <div className="p-4 rounded-xl bg-amber-50 text-amber-800 text-sm print:hidden">
                    أُعيد للرصد: {events[0].reason} — {events[0].user}
                </div>
            )}

            {editing && (
                <div className="p-4 rounded-xl bg-blue-50 text-blue-800 text-sm print:hidden">
                    اكتب الدرجة في الخانة، أو <b>{ABSENT}</b> للغائب، أو <b>{EXEMPT}</b> للمعفى. Enter ينقلك للطالب التالي.
                    الغائب يُحسب راسباً في المادة، والمعفى لا يدخل في المجموع.
                </div>
            )}

            {missing.total_missing > 0 && (
                <div className="p-4 rounded-xl bg-white shadow text-sm print:hidden">
                    <p className="font-medium text-gray-800 mb-1">لم يُرصد بعد: {missing.total_missing} درجة</p>
                    <p className="text-gray-500">
                        {missing.subjects.filter((m) => m.missing).map((m) => `${m.subject_name} (${m.missing})`).join('، ')}
                    </p>
                </div>
            )}

            <div className="bg-white rounded-2xl shadow-lg overflow-x-auto print:shadow-none">
                {rows.length === 0 ? (
                    <p className="p-10 text-center text-gray-500">لا يوجد طلاب مقيدون في هذا الصف لهذا العام.</p>
                ) : (
                    <table className="w-full text-sm border-collapse">
                        <thead>
                            <tr className="bg-gray-50 text-gray-600">
                                <th className="sticky right-0 bg-gray-50 text-right font-medium p-3 min-w-[160px]">الطالب</th>
                                {subjects.map((s) => (
                                    <th
                                        key={s.id}
                                        onClick={() => editMarks(s)}
                                        className={`text-center font-medium p-3 min-w-[84px] ${isStaff && exam.status === 'draft' ? 'cursor-pointer hover:bg-gray-100' : ''}`}
                                        title={isStaff && exam.status === 'draft' ? 'اضغط لتعديل الدرجة الكاملة ودرجة النجاح' : undefined}
                                    >
                                        <div>{s.name}</div>
                                        <div className="text-xs text-gray-400 font-normal">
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
                                    </>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {rows.map((row, rowIndex) => (
                                <tr key={row.enrollment} className="hover:bg-gray-50/50">
                                    <td className="sticky right-0 bg-white p-3">
                                        <div className="font-medium text-gray-800">{row.student_name}</div>
                                        <div className="text-xs text-gray-400 font-mono">{row.student_code}</div>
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
                                                    onChange={(e) => setValues({ ...values, [key]: e.target.value })}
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
                                            <td className="p-3 text-center text-gray-700">{formatMark(row.total)}<span className="text-gray-400 text-xs"> / {formatMark(row.max_total)}</span></td>
                                            <td className="p-3 text-center font-medium">{row.percentage ? `${formatMark(row.percentage)}%` : '-'}</td>
                                            <td className={`p-3 text-center font-medium ${OUTCOME_LABELS[row.outcome].className}`} title={row.failed_subjects.join('، ')}>
                                                {OUTCOME_LABELS[row.outcome].label}
                                            </td>
                                            <td className="p-3 text-center text-gray-700">{row.rank ?? '-'}</td>
                                        </>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {changes && (
                <div className="bg-white rounded-2xl shadow-lg p-6 print:hidden">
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
            )}

            {isStaff && events.length > 0 && (
                <div className="bg-white rounded-2xl shadow-lg p-6 print:hidden">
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
            )}
        </div>
    );
}

export default ExamSheet;
