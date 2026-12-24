import { useEffect, useId, useRef, useState } from 'react';
import { X, AlertCircle } from 'lucide-react';
import api from '../../api';
import LoadError from '../common/LoadError';
import JoinedOnField from './JoinedOnField';
import { CLOSE_DECISIONS, FEE_KINDS, SPEC_LABELS, errorText, formatMoney, inputClass, parseNumber } from '../../lib/format';

export function Modal({ title, subtitle, onClose, children }) {
    const id = useId();
    useEffect(() => {
        const onKey = (e) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 backdrop-in">
            <div role="dialog" aria-modal="true" aria-labelledby={id} className="bg-white rounded-2xl shadow-lg w-full max-w-md dialog-in max-h-[95vh] overflow-y-auto">
                <div className="flex items-center justify-between p-6 border-b border-gray-100">
                    <div>
                        <h2 id={id} className="font-bold text-gray-800">{title}</h2>
                        {subtitle && <p className="text-sm text-gray-600">{subtitle}</p>}
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100" aria-label="إغلاق">
                        <X className="w-5 h-5" />
                    </button>
                </div>
                <div className="p-6">{children}</div>
            </div>
        </div>
    );
}

/** What went wrong, placed just above the button that was pressed: at the top of a long form on a phone nobody sees it. */
export function ErrorBox({ error }) {
    const box = useRef(null);
    useEffect(() => { if (error) box.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
    if (!error) return null;
    return (
        <div ref={box} role="alert" className="p-4 rounded-xl bg-red-50 border border-red-100 flex items-center gap-3 text-red-700">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <span>{error}</span>
        </div>
    );
}

function SubmitButton({ loading, error, children }) {
    return (
        <>
            <ErrorBox error={error} />
            <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-primary-700 text-white font-bold hover:opacity-90 disabled:opacity-50"
            >
                {loading ? 'جارٍ الحفظ…' : children}
            </button>
        </>
    );
}

// Without the years, "the student is enrolled in every year" would be false.
function useYearsAndGrades() {
    const [years, setYears] = useState([]);
    const [grades, setGrades] = useState([]);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        setFailed(false);
        Promise.all([api.getAcademicYears(), api.getGradeLevels(true)])
            .then(([y, g]) => { setYears(y); setGrades(g); })
            .catch(() => setFailed(true));
    }, [attempt]);
    return { years, grades, failed, retry: () => setAttempt((n) => n + 1) };
}

/** End-of-year decision for an enrollment: promote, repeat, graduate, transfer, withdraw. */
export function CloseEnrollmentModal({ enrollment, onClose, onDone }) {
    const { years, grades, failed, retry } = useYearsAndGrades();
    const laterYears = years.filter((y) => y.start_date > (years.find((x) => x.id === enrollment.academic_year)?.start_date || ''));
    const [decision, setDecision] = useState('promoted');
    const [nextYear, setNextYear] = useState('');
    const [gradeLevel, setGradeLevel] = useState('');
    const [notes, setNotes] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const needsYear = CLOSE_DECISIONS.find((d) => d.value === decision)?.needsYear;

    useEffect(() => {
        if (!nextYear && laterYears.length) setNextYear(String(laterYears[laterYears.length - 1].id));
    }, [laterYears, nextYear]);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            await api.closeEnrollment(enrollment.id, {
                decision,
                next_year: needsYear ? Number(nextYear) || null : null,
                grade_level: needsYear && gradeLevel ? Number(gradeLevel) : null,
                notes,
            });
            onDone();
        } catch (err) {
            setError(errorText(err, 'تعذر حفظ القرار'));
        } finally {
            setLoading(false);
        }
    };

    if (failed) {
        return (
            <Modal title="قرار نهاية العام" subtitle={`${enrollment.academic_year_name} — ${enrollment.grade_level_name}`} onClose={onClose}>
                <LoadError message="تعذر تحميل الأعوام والصفوف" onRetry={retry} />
            </Modal>
        );
    }

    return (
        <Modal title="قرار نهاية العام" subtitle={`${enrollment.academic_year_name} — ${enrollment.grade_level_name}`} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <div>
                    <label htmlFor="enr-1" className="block text-gray-700 font-medium mb-2">القرار</label>
                    <select id="enr-1" value={decision} onChange={(e) => setDecision(e.target.value)} className={inputClass}>
                        {CLOSE_DECISIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                    </select>
                </div>
                {needsYear && (
                    <>
                        <div>
                            <label className="block text-gray-700 font-medium mb-2">القيد في العام</label>
                            {laterYears.length === 0 ? (
                                <p className="text-sm text-amber-700 bg-amber-50 p-3 rounded-xl">
                                    لا يوجد عام دراسي لاحق. أنشئه من الإعدادات أولاً.
                                </p>
                            ) : (
                                <select value={nextYear} onChange={(e) => setNextYear(e.target.value)} className={inputClass}>
                                    {laterYears.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                                </select>
                            )}
                        </div>
                        <div>
                            <label htmlFor="enr-2" className="block text-gray-700 font-medium mb-2">الصف في العام الجديد</label>
                            <select id="enr-2" value={gradeLevel} onChange={(e) => setGradeLevel(e.target.value)} className={inputClass}>
                                <option value="">{decision === 'repeated' ? 'نفس الصف' : 'الصف التالي تلقائياً'}</option>
                                {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                            </select>
                        </div>
                    </>
                )}
                <div>
                    <label htmlFor="enr-3" className="block text-gray-700 font-medium mb-2">ملاحظات</label>
                    <input id="enr-3" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} placeholder="اختياري" />
                </div>
                <p className="text-xs text-gray-600">
                    تبقى رسوم هذا العام ومدفوعاته وإيصالاته كما هي، ويمكن تحصيل المتبقي منها لاحقاً.
                </p>
                <SubmitButton loading={loading} error={error}>حفظ القرار</SubmitButton>
            </form>
        </Modal>
    );
}

/** Enroll a student who has no enrollment in a year (e.g. returning after a gap). */
export function NewEnrollmentModal({ student, onClose, onDone }) {
    const { years, grades, failed, retry } = useYearsAndGrades();
    const [year, setYear] = useState('');
    const [grade, setGrade] = useState('');
    const [spec, setSpec] = useState('Gen');
    const [joinedOn, setJoinedOn] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const taken = new Set(student.enrollments.map((e) => e.academic_year));
    const freeYears = years.filter((y) => !taken.has(y.id));
    const selectedGrade = grades.find((g) => g.id === Number(grade));

    useEffect(() => {
        if (!year && freeYears.length) setYear(String((freeYears.find((y) => y.is_current) || freeYears[0]).id));
        if (!grade && grades.length) setGrade(String(grades[0].id));
    }, [freeYears, grades, year, grade]);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            await api.createEnrollment({
                student: student.id,
                academic_year: Number(year),
                grade_level: Number(grade),
                specialization: selectedGrade?.has_specialization ? spec : 'Gen',
                joined_on: joinedOn || null,
            });
            onDone();
        } catch (err) {
            setError(errorText(err, 'تعذر القيد'));
        } finally {
            setLoading(false);
        }
    };

    if (failed) {
        return (
            <Modal title="قيد في عام دراسي" subtitle={student.name} onClose={onClose}>
                <LoadError message="تعذر تحميل الأعوام والصفوف" onRetry={retry} />
            </Modal>
        );
    }

    return (
        <Modal title="قيد في عام دراسي" subtitle={student.name} onClose={onClose}>
            {freeYears.length === 0 ? (
                <p className="text-gray-600">الطالب مقيد في كل الأعوام المسجلة.</p>
            ) : (
                <form onSubmit={submit} className="space-y-4">
                    <div>
                        <label htmlFor="enr-4" className="block text-gray-700 font-medium mb-2">العام الدراسي</label>
                        <select id="enr-4" value={year} onChange={(e) => { setYear(e.target.value); setJoinedOn(''); }} className={inputClass}>
                            {freeYears.map((y) => <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (الحالي)' : ''}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="enr-5" className="block text-gray-700 font-medium mb-2">الصف</label>
                        <select id="enr-5" value={grade} onChange={(e) => setGrade(e.target.value)} className={inputClass}>
                            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                    </div>
                    {selectedGrade?.has_specialization && (
                        <div>
                            <label htmlFor="enr-6" className="block text-gray-700 font-medium mb-2">التخصص</label>
                            <select id="enr-6" value={spec} onChange={(e) => setSpec(e.target.value)} className={inputClass}>
                                {Object.entries(SPEC_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                            </select>
                        </div>
                    )}
                    <JoinedOnField year={freeYears.find((y) => y.id === Number(year))} value={joinedOn} onChange={setJoinedOn} />
                    <p className="text-xs text-gray-600">تُنشأ المطالبات المالية تلقائياً من خطة رسوم الصف لهذا العام إن وُجدت.</p>
                    <SubmitButton loading={loading} error={error}>قيد الطالب</SubmitButton>
                </form>
            )}
        </Modal>
    );
}

/** Add an extra charge (books, transport...) to an enrollment. */
export function AddChargeModal({ enrollment, onClose, onDone }) {
    const [form, setForm] = useState({ kind: 'books', description: '', amount: '', due_date: '' });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            await api.createCharge({
                enrollment: enrollment.id,
                kind: form.kind,
                description: form.description || FEE_KINDS.find((k) => k.value === form.kind)?.label,
                amount: Number(form.amount),
                due_date: form.due_date || null,
            });
            onDone();
        } catch (err) {
            setError(errorText(err, 'تعذر إضافة المطالبة'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal title="إضافة مطالبة" subtitle={`${enrollment.academic_year_name} — ${enrollment.grade_level_name}`} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <div>
                    <label htmlFor="enr-7" className="block text-gray-700 font-medium mb-2">النوع</label>
                    <select id="enr-7" value={form.kind} onChange={set('kind')} className={inputClass}>
                        {FEE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor="enr-8" className="block text-gray-700 font-medium mb-2">الوصف</label>
                    <input id="enr-8" value={form.description} onChange={set('description')} className={inputClass} placeholder="مثال: كتب الفصل الأول" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label htmlFor="enr-9" className="block text-gray-700 font-medium mb-2">المبلغ</label>
                        <input id="enr-9" type="text" inputMode="decimal" min="1" step="0.01" required value={form.amount} onChange={set('amount')} className={inputClass} />
                    </div>
                    <div>
                        <label htmlFor="enr-10" className="block text-gray-700 font-medium mb-2">تاريخ الاستحقاق</label>
                        <input id="enr-10" type="date" value={form.due_date} onChange={set('due_date')} className={inputClass} />
                    </div>
                </div>
                <SubmitButton loading={loading} error={error}>إضافة</SubmitButton>
            </form>
        </Modal>
    );
}

/** Admin-only: discount/exemption on a charge, with a mandatory reason. */
export function DiscountModal({ charge, onClose, onDone }) {
    const [discount, setDiscount] = useState(Number(charge.discount) || '');
    const [reason, setReason] = useState(charge.discount_reason || '');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const maxDiscount = Number(charge.amount) - Number(charge.paid);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        const value = discount === '' ? 0 : parseNumber(discount);
        if (Number.isNaN(value) || value < 0) {
            setError('أدخل الخصم بالأرقام');
            return;
        }
        setLoading(true);
        try {
            await api.updateCharge(charge.id, { discount: value, discount_reason: reason });
            onDone();
        } catch (err) {
            setError(errorText(err, 'تعذر حفظ الخصم'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal title="خصم أو إعفاء" subtitle={`${charge.description} — ${formatMoney(charge.amount)} ج.س`} onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <div>
                    <label htmlFor="enr-11" className="block text-gray-700 font-medium mb-2">قيمة الخصم (ج.س)</label>
                    <input id="enr-11" type="text" inputMode="decimal" min="0" step="0.01" max={maxDiscount} value={discount}
                        onChange={(e) => setDiscount(e.target.value)} className={inputClass} />
                    <p className="text-xs text-gray-600 mt-1">الحد الأقصى {formatMoney(maxDiscount)} (لا يقل الصافي عن المسدد).</p>
                </div>
                <div>
                    <label htmlFor="enr-12" className="block text-gray-700 font-medium mb-2">السبب *</label>
                    <input id="enr-12" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}
                        placeholder="مثال: منحة أخوة، إعفاء أبناء العاملين" required={Number(discount) > 0} />
                </div>
                <SubmitButton loading={loading} error={error}>حفظ</SubmitButton>
            </form>
        </Modal>
    );
}
