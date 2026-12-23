import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../../api';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import PaymentModal from '../../../components/dashboard/PaymentModal';
import { errorText, formatDateTime, formatMoney } from '../../../lib/format';
import { discard, settle } from '../../../lib/offline';

/**
 * Money was taken but the server did not accept it as written (the balance
 * changed meanwhile, or the transfer number is used). Someone corrects it and
 * records it under the same slip, or gives the money back and drops the slip
 * with a reason the owner sees.
 */
export default function RefusedSlips({ slips, className }) {
    const navigate = useNavigate();
    const [fixing, setFixing] = useState(null); // {slip, student}
    const [dropping, setDropping] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const open = async (slip) => {
        setBusy(true);
        setError('');
        try {
            setFixing({ slip, student: await api.getStudent(slip.student.id) });
        } catch (err) {
            setError(errorText(err, 'تعذر تحميل ملف الطالب'));
        } finally {
            setBusy(false);
        }
    };
    const drop = async (reason) => {
        setBusy(true);
        setError('');
        try {
            await api.dropSlip({ slip: dropping.slip, amount: dropping.amount, enrollment_id: dropping.enrollment_id, reason });
            discard(dropping.id);
            setDropping(null);
        } catch (err) {
            setError(errorText(err, 'تعذر حذف السند'));
        } finally {
            setBusy(false);
        }
    };
    const recorded = (result) => {
        if (result.queued) { setFixing(null); return; } // waits again under its number
        settle(fixing.slip, result);
        navigate(result.receipt ? `/dashboard/receipts/${result.receipt.id}` : '/dashboard/finance?tab=transfers');
    };

    return (
        <section className={className}>
            <h2 className="font-bold text-red-800">دفعات لم يقبلها الخادم</h2>
            <p className="mt-1 text-sm text-gray-600">استُلم مالها وصدر لها سند مؤقت، لكنها غير مسجّلة في النظام. راجع السبب ثم سجّلها، أو ردّ المال واحذف السند.</p>
            {error && !dropping && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
            <ul className="mt-2 divide-y divide-gray-100 text-sm">
                {slips.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 text-gray-700">
                            <p><bdi dir="ltr" className="font-bold">{s.slip}</bdi> · <b className="text-gray-900">{s.student?.name}</b> · {formatMoney(s.amount)} ج.س · <bdi>{formatDateTime(s.at)}</bdi></p>
                            <p className="text-red-700">{s.error}</p>
                        </div>
                        <div className="flex gap-2">
                            <button data-write type="button" disabled={busy} onClick={() => open(s)} className="rounded-xl bg-primary-700 px-4 py-2 font-medium text-white disabled:opacity-50">راجع وسجّل</button>
                            <button data-write type="button" disabled={busy} onClick={() => { setError(''); setDropping(s); }} className="rounded-xl bg-red-50 px-4 py-2 font-medium text-red-700 disabled:opacity-50">حذف السند</button>
                        </div>
                    </li>
                ))}
            </ul>
            {fixing && <PaymentModal student={fixing.student} enrollments={fixing.student.enrollments || []} fix={fixing.slip} onClose={() => setFixing(null)} onSuccess={recorded} />}
            <ConfirmDialog isOpen={!!dropping} onClose={() => setDropping(null)} onConfirm={drop} busy={busy} error={error} isDestructive
                title={`حذف السند المؤقت ${dropping?.slip}؟`} confirmLabel="حذف السند"
                message={`${dropping?.student?.name || ''} · ${formatMoney(dropping?.amount)} ج.س. لن تُسجَّل هذه الدفعة. احذف السند إن رددت المال أو سجّلتها بإيصال آخر. يظهر الحذف وسببه للمالك في سجل التعديلات.`}
                reasonLabel="السبب" />
        </section>
    );
}
