import { useState } from 'react';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { errorText, formatDate, formatMoney } from '../../../lib/format';

/** Every amount handed over of this month's salaries; one entered by mistake is voided, not deleted. */
export default function PaymentsList({ payments, canVoid, onVoid }) {
    const [asking, setAsking] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const confirm = async (reason) => {
        setBusy(true);
        setError('');
        try {
            await onVoid(asking.id, reason);
            setAsking(null);
        } catch (err) {
            setError(errorText(err, 'تعذر الإلغاء. أعد المحاولة.'));
        } finally {
            setBusy(false);
        }
    };
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
            <h2 className="font-bold text-gray-800">ما صُرف من هذا الكشف</h2>
            <ul className="mt-2 divide-y divide-gray-100 text-sm">
                {payments.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                        <span className="text-gray-600">
                            <b className="text-gray-900">{p.employee_name}</b> · <span className={p.voided_at ? 'line-through' : 'text-gray-800'}>{formatMoney(p.amount)} ج.س</span> · {p.method_display} · <bdi>{formatDate(p.paid_on)}</bdi>{p.created_by && <> · سجّله <bdi>{p.created_by}</bdi></>}
                            {p.voided_at && <span className="block text-red-700">أُلغي: {p.void_reason}</span>}
                        </span>
                        {canVoid && !p.voided_at && (
                            <button data-write type="button" onClick={() => { setError(''); setAsking(p); }} className="rounded-xl bg-gray-100 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-200">إلغاء</button>
                        )}
                    </li>
                ))}
            </ul>
            <ConfirmDialog isOpen={!!asking} onClose={() => setAsking(null)} onConfirm={confirm} busy={busy} error={error} isDestructive
                title="إلغاء صرف" confirmLabel="إلغاء الصرف" reasonLabel="السبب"
                message={asking ? `${asking.employee_name}: ${formatMoney(asking.amount)} ج.س. يعود المبلغ متبقياً له، ويُحفظ السجل مع السبب.` : ''} />
        </section>
    );
}
