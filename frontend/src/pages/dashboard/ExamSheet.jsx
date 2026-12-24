import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowRight, Printer, Save, Send, CheckCircle2, Globe, RotateCcw, Undo2, History, RefreshCw, Trash2 } from 'lucide-react';
import api from '../../api';
import { pendingScores, readDraft, writeDraft } from '../../lib/offline';
import LoadError from '../../components/common/LoadError';
import ExportButton from '../../components/common/ExportButton';
import {
    ABSENT, EXEMPT, ExamEvents, ScoreChanges, SheetPrintHeader, SheetSignatures, cellText, keyOf, missingIn, parseCell, wasOf,
} from './exams/sheetParts';
import MarksTable from './exams/MarksTable';
import { useAuth } from '../../context/AuthContext';
import {
    EXAM_STATUS_STYLES, errorText, formatDate, parseNumber, smallInputClass,
} from '../../lib/format';

function ExamSheet() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasRole, readOnly } = useAuth();
    const isAdmin = hasRole('admin');
    const isStaff = hasRole('admin', 'academic');
    const isTeacher = hasRole('teacher');

    const [sheet, setSheet] = useState(null);
    const [values, setValues] = useState({});
    const [original, setOriginal] = useState({});
    // What the server held for each cell when the sheet was opened (or what is
    // already queued for it): sent as `was`, so a save made offline cannot
    // overwrite a correction someone made in the meantime.
    const [seen, setSeen] = useState({});
    const [saving, setSaving] = useState(false);
    const [toast, setToast] = useState(null);
    const [changes, setChanges] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [restored, setRestored] = useState(0);
    // '' = the whole grade, 'none' = students without a class, or a class id.
    const [params] = useSearchParams();
    const [section, setSection] = useState(params.get('section') || '');

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    // `first`: opening the sheet, where a failure replaces the page with a retry.
    const load = (first = false) => api.getExamSheet(id).then((data) => {
        const initial = {};
        const held = {};
        data.rows.forEach((row) => row.cells.forEach((cell) => {
            if (!cell.applies) return;
            const key = keyOf(row.enrollment, cell.exam_subject);
            initial[key] = cellText(cell);
            held[key] = cell.status ? { status: cell.status, score: cell.score } : null;
        }));
        // Scores entered offline and not sent yet show as entered.
        pendingScores(id).forEach((s) => {
            const key = keyOf(s.enrollment, s.exam_subject);
            if (key in initial) {
                initial[key] = cellText({ ...s, applies: true });
                held[key] = wasOf(s);
            }
        });
        // Scores typed here earlier and never saved (the user left the page).
        const typed = { ...initial };
        let back = 0;
        if (data.can_edit) {
            Object.entries(readDraft(id) || {}).forEach(([key, text]) => {
                if (key in typed && typed[key] !== text) { typed[key] = text; back += 1; }
            });
        }
        if (first) setRestored(back);
        setSheet(data);
        setValues(typed);
        setOriginal(initial);
        setSeen(held);
        setLoadError('');
    }).catch((err) => {
        const message = errorText(err, 'تعذر تحميل الامتحان');
        if (first) setLoadError(message); else notify('error', message);
    });

    useEffect(() => { setSheet(null); setLoadError(''); load(true); }, [id]);

    const subjectsById = useMemo(
        () => Object.fromEntries((sheet?.subjects || []).map((s) => [s.id, s])), [sheet],
    );
    const dirtyKeys = Object.keys(values).filter((k) => values[k] !== original[k]);
    const invalidKeys = new Set(Object.keys(values).filter((k) => {
        const subject = subjectsById[k.split('-')[1]];
        return subject && parseCell(values[k], subject.max_score).error;
    }));

    // Unsaved scores are kept on this device as they are typed, so leaving the
    // sheet (a link, a reload, a closed tab) never loses them.
    useEffect(() => {
        if (!sheet?.can_edit) return;
        writeDraft(id, Object.fromEntries(dirtyKeys.map((k) => [k, values[k]])));
    }, [values, original, sheet]);

    const dropDraft = () => { setValues(original); setRestored(0); };

    if (loadError) return <LoadError message={loadError} onRetry={() => load(true)} />;

    if (!sheet) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent" />
            </div>
        );
    }

    const { exam, subjects, rows, events } = sheet;
    const sections = [...new Map(rows.filter((r) => r.section).map((r) => [String(r.section), r.section_name]))]
        .sort((a, b) => a[1].localeCompare(b[1], 'ar'));
    const picked = sections.some(([key]) => key === section) || (section === 'none' && sections.length) ? section : '';
    const shown = picked ? rows.filter((r) => String(r.section || 'none') === picked) : rows;
    const sectionName = picked === 'none' ? 'بلا فصل' : picked && `فصل ${sections.find(([key]) => key === picked)[1]}`;
    const missing = picked ? missingIn(shown, subjects) : sheet.missing;
    // An expired subscription keeps the sheet readable and printable only.
    const editing = sheet.can_edit && !readOnly;
    const wasReopened = events.some((e) => e.action === 'reopened');

    const save = async () => {
        if (invalidKeys.size) {
            // The marked cell may be in a class that is filtered out.
            if (!shown.some((r) => r.cells.some((c) => invalidKeys.has(keyOf(r.enrollment, c.exam_subject))))) setSection('');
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
            return {
                enrollment, exam_subject: examSubject, status: parsed.status, score: parsed.score, reason,
                was: seen[k] ?? null,
            };
        });
        setSaving(true);
        try {
            const r = await api.saveScores(id, scores, exam.name);
            if (r.queued) {
                notify('success', `لا يوجد اتصال: حُفظت ${scores.length} درجة على هذا الجهاز وتُرسل تلقائياً عند عودة الاتصال.`);
                setOriginal(values);
                setSeen({ ...seen, ...Object.fromEntries(scores.map((s) => [keyOf(s.enrollment, s.exam_subject), wasOf(s)])) });
                setRestored(0);
            } else {
                notify('success', `تم حفظ ${r.saved} درجة`);
                setRestored(0);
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
            notify('success', { submit: 'أُرسل الامتحان للمراجعة', approve: 'اعتُمدت النتيجة', return: 'أُعيد الامتحان للرصد', publish: 'نُشرت النتيجة', reopen: 'أُعيد فتح الامتحان' }[action] || 'حُفظ');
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
        if (Number.isNaN(parseNumber(max)) || Number.isNaN(parseNumber(pass))) {
            notify('error', 'اكتب الدرجتين بالأرقام.');
            return;
        }
        try {
            await api.updateExamSubject(subject.id, { max_score: parseNumber(max), pass_score: parseNumber(pass) });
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

    return (
        <div className="space-y-6 print-landscape">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}

            <SheetPrintHeader schoolName={schoolName} exam={exam} section={sectionName} />

            <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
                <div>
                    <Link to="/dashboard/exams" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-primary-700 mb-2">
                        <ArrowRight className="w-4 h-4" /> الامتحانات
                    </Link>
                    <h1 className="text-2xl font-bold text-gray-800">{exam.name}</h1>
                    <p className="text-gray-600">
                        {exam.grade_name} · {exam.year_name} · {exam.kind_display}
                        {exam.exam_date && ` · ${formatDate(exam.exam_date)}`}
                    </p>
                    <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium ${EXAM_STATUS_STYLES[exam.status]}`}>
                        {exam.status_display}
                    </span>
                </div>
                <div className="flex flex-wrap gap-2">
                    {isStaff && exam.status === 'draft' && (
                        <button data-write onClick={() => transition('submit', { confirm: 'إرسال الامتحان للمراجعة؟ لن تُعدَّل الدرجات بعدها إلا بإعادته للرصد.' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl ring-1 ring-primary-700 text-primary-700 text-sm font-medium">
                            <Send className="w-4 h-4" /> إرسال للمراجعة
                        </button>
                    )}
                    {isAdmin && exam.status === 'submitted' && (
                        <>
                            <button data-write onClick={() => transition('approve', { confirm: 'اعتماد النتيجة؟' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                                <CheckCircle2 className="w-4 h-4" /> اعتماد
                            </button>
                            <button data-write onClick={() => transition('return', { askReason: 'سبب الإعادة للرصد (يظهر لمن يرصد):' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">
                                <Undo2 className="w-4 h-4" /> إعادة للرصد
                            </button>
                        </>
                    )}
                    {isAdmin && exam.status === 'approved' && (
                        <button data-write onClick={() => transition('publish', { confirm: 'نشر النتيجة؟ ستظهر في كشوف درجات الطلاب.' })} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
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
                    {/* The file holds what the server has: unsaved marks would be missing from it. */}
                    <ExportButton load={() => api.download(`/exams/${id}/`, picked ? { section: picked } : {})} disabled={dirtyKeys.length > 0}
                        title={dirtyKeys.length ? 'احفظ الدرجات أولاً' : undefined} />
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

            {editing && restored > 0 && dirtyKeys.length > 0 && (
                <div role="status" className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-xl bg-amber-50 text-amber-900 text-sm print:hidden">
                    <span>استُعيدت {restored === 1 ? 'درجة واحدة' : `${restored} درجات`} كتبتها على هذا الجهاز ولم تُحفظ بعد. اضغط «حفظ الدرجات» لإرسالها.</span>
                    <button type="button" onClick={dropDraft} className="rounded-xl bg-white px-3 py-1.5 font-bold ring-1 ring-amber-300">تجاهلها</button>
                </div>
            )}

            {sections.length > 0 && (
                <label className="block max-w-xs text-sm text-gray-600 print:hidden">الفصل
                    <select value={picked} onChange={(e) => setSection(e.target.value)} className={smallInputClass}>
                        <option value="">كل الفصول</option>
                        {sections.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                        {rows.some((r) => !r.section) && <option value="none">بلا فصل</option>}
                    </select>
                </label>
            )}

            {missing.total_missing > 0 && (
                <div className="p-4 bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm text-sm print:hidden">
                    <p className="font-medium text-gray-800 mb-1">لم يُرصد بعد: {missing.total_missing} درجة</p>
                    <p className="text-gray-600">
                        {missing.subjects.filter((m) => m.missing).map((m) => `${m.subject_name} (${m.missing})`).join('، ')}
                    </p>
                </div>
            )}

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-x-auto print:overflow-visible print:shadow-none">
                {rows.length === 0 ? (
                    <p className="p-10 text-center text-gray-600">لا يوجد طلاب مقيدون في هذا الصف لهذا العام.</p>
                ) : (
                    <MarksTable subjects={subjects} rows={shown} values={values} original={original} invalidKeys={invalidKeys}
                        editing={editing} showResults={!isTeacher} onType={(key, text) => setValues({ ...values, [key]: text })}
                        onEditSubject={isStaff && exam.status === 'draft' ? editMarks : null} />
                )}
            </div>

            {/* Always in reach: a sheet is several screens long on a phone. */}
            {editing && rows.length > 0 && (
                <div className="save-bar sticky bottom-0 z-20 flex flex-wrap items-center gap-3 rounded-t-2xl bg-white p-3 ring-1 ring-gray-200 shadow-md print:hidden">
                    <button type="button" data-write onClick={save} disabled={saving || !dirtyKeys.length} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">
                        <Save className="w-4 h-4" /> {saving ? 'جارٍ الحفظ…' : 'حفظ الدرجات'}
                    </button>
                    <span className="text-sm text-gray-700">
                        {!dirtyKeys.length ? 'لا توجد درجات غير محفوظة' : dirtyKeys.length === 1 ? 'درجة واحدة لم تُحفظ' : `لم تُحفظ: ${dirtyKeys.length}`}
                        {invalidKeys.size > 0 && <span className="text-red-700"> · صحّح الخانات الحمراء</span>}
                    </span>
                </div>
            )}

            {changes && <ScoreChanges changes={changes} />}
            {isStaff && <ExamEvents events={events} />}
            <SheetSignatures />
        </div>
    );
}

export default ExamSheet;
