import { useMemo, useState } from 'react';
import { X, CreditCard, AlertCircle } from 'lucide-react';
import api from '../../api';
import { PAYMENT_METHODS, errorText, formatMoney, inputClass, parseNumber } from '../../lib/format';

/**
 * Records a payment against one enrollment (one academic year). The amount
 * may cover part of an installment or several; the server allocates it to
 * the chosen charge first, then to the oldest due.
 */
function PaymentModal({ student, enrollments, initialEnrollmentId, onClose, onSuccess }) {
    const payable = useMemo(
        () => enrollments.filter((e) => Number(e.totals.remaining) > 0),
        [enrollments]
    );
    const [enrollmentId, setEnrollmentId] = useState(
        payable.find((e) => e.id === initialEnrollmentId)?.id ?? payable[0]?.id ?? null
    );
    const enrollment = payable.find((e) => e.id === Number(enrollmentId));
    const openCharges = (enrollment?.charges || []).filter((c) => Number(c.remaining) > 0);

    const [chargeId, setChargeId] = useState('');
    const [amount, setAmount] = useState(openCharges[0]?.remaining ? Number(openCharges[0].remaining) : '');
    const [method, setMethod] = useState('cash');
    const [reference, setReference] = useState('');
    const [notes, setNotes] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const remaining = Number(enrollment?.totals.remaining || 0);

    const selectEnrollment = (id) => {
        setEnrollmentId(Number(id));
        setChargeId('');
        const e = payable.find((x) => x.id === Number(id));
        const first = (e?.charges || []).find((c) => Number(c.remaining) > 0);
        setAmount(first ? Number(first.remaining) : '');
    };

    const selectCharge = (id) => {
        setChargeId(id);
        const c = openCharges.find((x) => x.id === Number(id));
        if (c) setAmount(Number(c.remaining));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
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
        setLoading(true);
        try {
            const result = await api.createPayment({
                enrollment_id: enrollment.id,
                amount: value,
                method,
                reference: reference.trim(),
                notes,
                charge_id: chargeId ? Number(chargeId) : null,
            });
            onSuccess(result);
        } catch (err) {
            setError(errorText(err, 'فشل تسجيل الدفعة'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 backdrop-in">
            <div className="bg-white rounded-2xl w-full max-w-md dialog-in max-h-[95vh] overflow-y-auto">
                <div className="flex items-center justify-between p-6 border-b border-gray-100">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-primary-700 flex items-center justify-center">
                            <CreditCard className="w-5 h-5 text-white" />
                        </div>
                        <div>
                            <h2 className="font-bold text-gray-800">تسجيل دفعة</h2>
                            <p className="text-sm text-gray-500">{student.name}</p>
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
                            <p className="font-bold text-green-700">لا توجد مبالغ مستحقة ✓</p>
                            <p className="text-gray-500 mt-2">جميع مطالبات هذا الطالب مسددة</p>
                        </div>
                    ) : (
                        <>
                            {payable.length > 1 && (
                                <div>
                                    <label className="block text-gray-700 font-medium mb-2">العام الدراسي</label>
                                    <select value={enrollmentId ?? ''} onChange={(e) => selectEnrollment(e.target.value)} className={inputClass}>
                                        {payable.map((e) => (
                                            <option key={e.id} value={e.id}>
                                                {e.academic_year_name} — {e.grade_level_name} (متبقي {formatMoney(e.totals.remaining)})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="p-4 rounded-xl bg-gray-50 flex justify-between text-sm">
                                <span className="text-gray-500">المتبقي على {enrollment?.academic_year_name}</span>
                                <span className="font-bold text-red-500">{formatMoney(remaining)} ج.س</span>
                            </div>

                            <div>
                                <label className="block text-gray-700 font-medium mb-2">تُسدد عن</label>
                                <select value={chargeId} onChange={(e) => selectCharge(e.target.value)} className={inputClass}>
                                    <option value="">الأقدم استحقاقاً أولاً</option>
                                    {openCharges.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.description} (متبقي {formatMoney(c.remaining)})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-gray-700 font-medium mb-2">المبلغ (ج.س)</label>
                                <input
                                    type="text" inputMode="decimal"
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    min="1"
                                    step="0.01"
                                    max={remaining}
                                    required
                                    className={inputClass}
                                />
                                <p className="text-xs text-gray-500 mt-1">يمكن دفع جزء من القسط؛ يبقى الباقي مستحقاً.</p>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-gray-700 font-medium mb-2">طريقة الدفع</label>
                                    <select value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
                                        {PAYMENT_METHODS.map((m) => (
                                            <option key={m.value} value={m.value}>{m.label}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-gray-700 font-medium mb-2">
                                        رقم العملية {method !== 'cash' && <span className="text-red-500">*</span>}
                                    </label>
                                    <input
                                        type="text"
                                        value={reference}
                                        onChange={(e) => setReference(e.target.value)}
                                        disabled={method === 'cash'}
                                        className={`${inputClass} disabled:bg-gray-50`}
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-gray-700 font-medium mb-2">ملاحظات</label>
                                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} placeholder="اختياري" />
                            </div>

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full py-3.5 rounded-xl bg-primary-700 text-white font-bold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {loading ? 'جاري التسجيل...' : 'تسجيل الدفعة وإصدار الإيصال'}
                            </button>
                        </>
                    )}
                </form>
            </div>
        </div>
    );
}

export default PaymentModal;
