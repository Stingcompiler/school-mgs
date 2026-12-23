import { useMemo, useState } from 'react';
import { X, CreditCard, AlertCircle } from 'lucide-react';
import api from '../../api';
import { PAYMENT_METHODS, errorText, formatMoney, khartoumToday, inputClass, parseNumber } from '../../lib/format';
import useDialog from '../common/useDialog';
import ArrivedChoice from './ArrivedChoice';
import { newKey } from '../../lib/attempt';
import { waitingSlips } from '../../lib/offline';
import { lessWaiting } from '../../lib/slips';
import { useAuth } from '../../context/AuthContext';
import useOffline from '../common/useOffline';

// One key per payment attempt and enrollment. It is kept until the server
// answers, even if the window is closed: a retry after a lost reply then
// finds the receipt already issued instead of recording the money twice.
const attempts = new Map();
const attemptKey = (enrollmentId) => {
    if (!attempts.has(enrollmentId)) attempts.set(enrollmentId, newKey());
    return attempts.get(enrollmentId);
};

/**
 * Records a payment against one enrollment (one academic year). The amount
 * may cover part of an installment or several; the server allocates it to
 * the chosen charge first, then to the oldest due. Without a connection it
 * is kept on this device under a temporary number (result.queued).
 * `fix`: a slip the server refused, to correct and record under its number.
 */
function PaymentModal({ student, enrollments, initialEnrollmentId, onClose, onSuccess, fix = null }) {
    const { user, schoolName } = useAuth();
    const { online } = useOffline();
    const payable = useMemo(
        () => enrollments.map((e) => lessWaiting(e, waitingSlips())).filter((e) => Number(e.totals.remaining) > 0),
        [enrollments]
    );
    const [enrollmentId, setEnrollmentId] = useState(
        payable.find((e) => e.id === (fix?.enrollment_id ?? initialEnrollmentId))?.id ?? payable[0]?.id ?? null
    );
    const enrollment = payable.find((e) => e.id === Number(enrollmentId));
    const openCharges = (enrollment?.charges || []).filter((c) => Number(c.remaining) > 0);

    const [chargeId, setChargeId] = useState('');
    const [amount, setAmount] = useState(fix?.amount ?? (openCharges[0]?.remaining ? Number(openCharges[0].remaining) : ''));
    const [method, setMethod] = useState(fix?.method || 'cash');
    const [reference, setReference] = useState(fix?.reference || '');
    // Whether the transfer was seen in the school's account; asked every time, never assumed.
    const [arrived, setArrived] = useState(null);
    const [notes, setNotes] = useState(fix?.notes || '');
    const [today] = useState(khartoumToday);
    const [paidOn, setPaidOn] = useState(fix?.paid_on || today);
    // A slip keeps the key it was first sent with, whichever year it ends up on.
    const [keyName] = useState(() => {
        if (fix && !attempts.has(fix.id)) attempts.set(fix.id, fix.attempt);
        return fix?.id;
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    // The server's note that this Bankak/bank number was used before; the
    // cashier either fixes the number or confirms one transfer for several students.
    const [reused, setReused] = useState('');
    const dialog = useDialog(true, onClose, loading);
    // The exact transfer the warning was about: the override applies to it only.
    const [reviewed, setReviewed] = useState(null);
    // Any change to what will be recorded makes the warning (and its override) stale.
    const resetWarning = () => { setReused(''); setReviewed(null); };

    const remaining = Number(enrollment?.totals.remaining || 0);

    const selectEnrollment = (id) => {
        resetWarning();
        setEnrollmentId(Number(id));
        setChargeId('');
        const e = payable.find((x) => x.id === Number(id));
        const first = (e?.charges || []).find((c) => Number(c.remaining) > 0);
        setAmount(first ? Number(first.remaining) : '');
    };

    const selectCharge = (id) => {
        resetWarning();
        setChargeId(id);
        const c = openCharges.find((x) => x.id === Number(id));
        if (c) setAmount(Number(c.remaining));
    };

    const typed = parseNumber(amount);
    const amountOk = !Number.isNaN(typed) && typed > 0;

    const selectMethod = (value) => {
        resetWarning();
        setMethod(value);
        setArrived(null);
        if (value === 'cash') setReference('');  // cash has no transfer number
    };

    const waits = method !== 'cash' && arrived === false;

    const handleSubmit = async (e, allowReused = false) => {
        e?.preventDefault();
        setError('');
        if (!enrollment) return;
        const value = parseNumber(amount);
        if (Number.isNaN(value) || value <= 0) {
            setError('أدخل المبلغ بالأرقام، أكبر من صفر');
            return;
        }
        if (value > remaining) {
            setError(`المبلغ أكبر من المتبقي (${formatMoney(remaining)} ج.س)`);
            return;
        }
        if (method !== 'cash' && !reference.trim()) {
            setError('أدخل رقم العملية لغير الدفع النقدي');
            return;
        }
        if (method !== 'cash' && arrived === null) {
            setError('اختر هل وصل المبلغ إلى حساب المدرسة أم لم تتأكدوا بعد');
            return;
        }
        const ref = method === 'cash' ? '' : reference.trim();
        const payment = { enrollmentId: enrollment.id, amount: value, method, ref, chargeId, arrived };
        // The override is sent only for the very payment the cashier reviewed.
        const override = allowReused && method !== 'cash' && reviewed
            && JSON.stringify(reviewed) === JSON.stringify(payment);
        setLoading(true);
        try {
            const data = {
                enrollment_id: enrollment.id,
                amount: value,
                method,
                reference: ref,
                notes,
                charge_id: chargeId ? Number(chargeId) : null,
                allow_reused_reference: Boolean(override),
                paid_on: paidOn && paidOn !== today ? paidOn : null,
                attempt: attemptKey(keyName || enrollment.id),
                ...(fix && { slip: fix.slip }),
            };
            const about = {
                label: student.name, link: `/dashboard/students/${student.id}`,
                paper: {
                    student: { id: student.id, name: student.name, code: student.student_code }, school: schoolName,
                    year: enrollment.academic_year_name, grade: enrollment.grade_level_name, cashier: user?.first_name || user?.username,
                },
            };
            const result = await (waits ? api.holdTransfer(data, about) : api.createPayment(data, about));
            attempts.delete(keyName || enrollment.id);
            onSuccess(result);
        } catch (err) {
            // The earlier payment is known now; pressing again records another one.
            if (err.data?.attempt_used) attempts.delete(keyName || enrollment.id);
            if (err.data?.reference_used) { setReused(errorText(err, '')); setReviewed(payment); }
            else setError(errorText(err, 'تعذر تسجيل الدفعة'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 backdrop-in">
            <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pay-title" className="bg-white rounded-2xl shadow-lg w-full max-w-md dialog-in max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
                <div className="flex items-center justify-between p-6 border-b border-gray-100">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary-700 flex items-center justify-center">
                            <CreditCard className="w-5 h-5 text-white" />
                        </div>
                        <div>
                            <h2 id="pay-title" className="font-bold text-gray-800">تسجيل دفعة</h2>
                            <p className="text-sm text-gray-600">{student.name}</p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 transition-colors" aria-label="إغلاق">
                        <X className="w-5 h-5" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-5">
                    {error && (
                        <div className="p-4 rounded-xl bg-red-50 border border-red-100 flex items-center gap-3 text-red-600">
                            <AlertCircle className="w-5 h-5 flex-shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    {payable.length === 0 ? (
                        <div className="text-center py-8">
                            <p className="font-bold text-green-700">لا توجد مبالغ مستحقة</p>
                            <p className="text-gray-600 mt-2">جميع مطالبات هذا الطالب مسددة</p>
                        </div>
                    ) : (
                        <>
                            {payable.length > 1 && (
                                <div>
                                    <label htmlFor="pay-year" className="block text-gray-700 font-medium mb-2">العام الدراسي</label>
                                    <select id="pay-year" value={enrollmentId ?? ''} onChange={(e) => selectEnrollment(e.target.value)} className={inputClass}>
                                        {payable.map((e) => (
                                            <option key={e.id} value={e.id}>
                                                {e.academic_year_name} — {e.grade_level_name} (متبقي {formatMoney(e.totals.remaining)})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="p-4 rounded-xl bg-gray-50 flex justify-between text-sm">
                                <span className="text-gray-600">المتبقي على {enrollment?.academic_year_name}</span>
                                <span className="font-bold text-red-500">{formatMoney(remaining)} ج.س</span>
                            </div>
                            {enrollment?.held > 0 && <p className="text-sm text-gray-600">بعد خصم {formatMoney(enrollment.held)} ج.س محفوظة على هذا الجهاز ولم تُرسل بعد.</p>}
                            {!online && (
                                <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                                    لا يوجد اتصال. تُحفظ الدفعة على هذا الجهاز بسند مؤقت، ويصدر إيصالها الرسمي برقمه عند عودة الاتصال. لا تمسح بيانات المتصفح قبل ذلك.
                                </p>
                            )}

                            <div>
                                <label htmlFor="pay-charge" className="block text-gray-700 font-medium mb-2">تُسدد عن</label>
                                <select id="pay-charge" value={chargeId} onChange={(e) => selectCharge(e.target.value)} className={inputClass}>
                                    <option value="">الأقدم استحقاقاً أولاً</option>
                                    {openCharges.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.description} (متبقي {formatMoney(c.remaining)})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label htmlFor="pay-amount" className="block text-gray-700 font-medium mb-2">المبلغ (ج.س)</label>
                                <input
                                    id="pay-amount"
                                    type="text" inputMode="decimal" dir="ltr"
                                    value={amount}
                                    onChange={(e) => { resetWarning(); setAmount(e.target.value); }}
                                    required
                                    aria-describedby="pay-amount-read"
                                    className={inputClass}
                                />
                                {/* Large amounts: 150000 and 1500000 look alike while typing. */}
                                <p id="pay-amount-read" aria-live="polite" className="mt-1 text-sm">
                                    {amount === '' ? <span className="text-gray-600">يمكن دفع جزء من القسط؛ يبقى الباقي مستحقاً.</span>
                                        : amountOk ? <>المبلغ: <bdi className="font-bold text-gray-900">{formatMoney(typed)} ج.س</bdi>
                                            {typed > remaining && <span className="text-red-700"> — أكبر من المتبقي</span>}</>
                                            : <span className="text-red-700">اكتب المبلغ بالأرقام.</span>}
                                </p>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label htmlFor="pay-method" className="block text-gray-700 font-medium mb-2">طريقة الدفع</label>
                                    <select id="pay-method" value={method} onChange={(e) => selectMethod(e.target.value)} className={inputClass}>
                                        {PAYMENT_METHODS.map((m) => (
                                            <option key={m.value} value={m.value}>{m.label}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label htmlFor="pay-reference" className="block text-gray-700 font-medium mb-2">
                                        رقم العملية {method !== 'cash' && <span className="text-red-500">*</span>}
                                    </label>
                                    <input
                                        id="pay-reference"
                                        type="text" dir="ltr"
                                        value={reference}
                                        onChange={(e) => { setReference(e.target.value); resetWarning(); }}
                                        disabled={method === 'cash'}
                                        className={`${inputClass} disabled:bg-gray-50`}
                                    />
                                </div>
                            </div>

                            {method !== 'cash' && (
                                <ArrivedChoice value={arrived} onChange={(value) => { resetWarning(); setArrived(value); }} />
                            )}

                            <div>
                                <label htmlFor="pay-date" className="block text-gray-700 font-medium mb-2">تاريخ الدفع</label>
                                <input id="pay-date" type="date" max={today} required value={paidOn} onChange={(e) => setPaidOn(e.target.value)}
                                    aria-describedby="pay-date-note" className={inputClass} />
                                <p id="pay-date-note" className="mt-1 text-sm text-gray-600">
                                    {waits ? 'اليوم الذي حُوّل فيه المبلغ، كما في الإشعار.' : paidOn === today ? 'غيّره إن كنت تُدخل إيصالاً ورقياً كُتب في يوم سابق.'
                                        : 'تُحسب الدفعة ضمن إيصالات ذلك اليوم، ويظهر على الإيصال تاريخ إدخالها أيضاً.'}
                                </p>
                            </div>

                            <div>
                                <label htmlFor="pay-notes" className="block text-gray-700 font-medium mb-2">ملاحظات</label>
                                <input id="pay-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} placeholder="اختياري" />
                            </div>

                            {reused ? (
                                <div role="alert" className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                                    <p>{reused}</p>
                                    <div className="flex flex-wrap gap-2">
                                        <button type="button" disabled={loading} onClick={() => handleSubmit(null, true)}
                                            className="rounded-xl bg-primary-700 px-4 py-2 font-bold text-white disabled:opacity-50">
                                            نعم، التحويل نفسه لأكثر من طالب
                                        </button>
                                        <button type="button" onClick={() => { setReused(''); document.getElementById('pay-reference')?.focus(); }}
                                            className="rounded-xl bg-white px-4 py-2 font-bold ring-1 ring-amber-300">
                                            تعديل رقم العملية
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <button
                                    type="submit"
                                    disabled={loading}
                                    className="w-full py-3.5 rounded-xl bg-primary-700 text-white font-bold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {loading ? 'جارٍ التسجيل...'
                                        : !online ? `حفظ ${amountOk ? `${formatMoney(typed)} ج.س ` : ''}بسند مؤقت`
                                        : waits ? 'حفظ التحويل بانتظار التأكيد'
                                        : amountOk ? `تسجيل ${formatMoney(typed)} ج.س وإصدار الإيصال` : 'تسجيل الدفعة وإصدار الإيصال'}
                                </button>
                            )}
                        </>
                    )}
                </form>
            </div>
        </div>
    );
}

export default PaymentModal;
