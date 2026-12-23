import { useEffect, useRef, useState } from 'react';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { newKey } from '../../../lib/attempt';
import { PAYMENT_METHODS, errorText, formatMoney, khartoumToday, parseNumber, smallInputClass } from '../../../lib/format';

/** Record what was handed over of a month's salaries: everything left, or a part for each employee. */
export default function PaySalaries({ isOpen, onClose, onPay, title, lines }) {
    const owing = lines.filter((l) => Number(l.owed) > 0);
    const [amounts, setAmounts] = useState({});
    const [method, setMethod] = useState('cash');
    const [paidOn, setPaidOn] = useState(khartoumToday());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const key = useRef('');

    const share = (part) => setAmounts(Object.fromEntries(owing.map((l) => [l.id, part ? String(Math.floor(Number(l.owed) * part)) : ''])));
    useEffect(() => {
        if (!isOpen) return;
        key.current = newKey();
        setAmounts(Object.fromEntries(owing.map((l) => [l.id, String(Number(l.owed))])));
        setMethod('cash');
        setPaidOn(khartoumToday());
        setError('');
    }, [isOpen]);

    const typed = owing.map((l) => ({ line: l.id, name: l.employee_name, owed: Number(l.owed), amount: amounts[l.id] ? parseNumber(amounts[l.id]) : 0 }));
    const total = typed.reduce((sum, a) => sum + (a.amount || 0), 0);
    const confirm = async () => {
        const wrong = typed.find((a) => Number.isNaN(a.amount) || a.amount < 0 || a.amount > a.owed);
        if (wrong) { setError(`${wrong.name}: اكتب مبلغاً لا يتجاوز ${formatMoney(wrong.owed)}.`); return; }
        if (owing.length && !total) { setError('اكتب مبلغاً لموظف واحد على الأقل.'); return; }
        setBusy(true);
        setError('');
        try {
            await onPay({
                method, paid_on: paidOn, attempt: key.current,
                amounts: owing.length ? typed.filter((a) => a.amount > 0).map(({ line, amount }) => ({ line, amount })) : null,
            });
            onClose();
        } catch (err) {
            setError(errorText(err, 'تعذر التسجيل. أعد المحاولة.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <ConfirmDialog isOpen={isOpen} onClose={onClose} onConfirm={confirm} busy={busy} error={error} title="تسجيل صرف الرواتب"
            message={`${title}. اكتب ما سلّمته لكل موظف. ما يبقى يُحسب متأخرات له، ويُقفل الكشف حين يُصرف كاملاً.`}
            confirmLabel={`تسجيل صرف ${formatMoney(total)} ج.س`}>
            <div className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="تعبئة المبالغ">
                    {[['كل المتبقي', 1], ['نصفه', 0.5], ['مسح', 0]].map(([label, part]) => (
                        <button key={label} type="button" onClick={() => share(part)} className="rounded-xl bg-gray-100 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-200">{label}</button>
                    ))}
                </div>
                <ul className="max-h-60 divide-y divide-gray-100 overflow-y-auto rounded-xl ring-1 ring-gray-200">
                    {owing.map((l) => (
                        <li key={l.id}>
                            <label className="flex items-center justify-between gap-3 px-3 py-2">
                                <span className="min-w-0"><span className="block font-medium text-gray-800">{l.employee_name}</span><span className="text-gray-600">المتبقي {formatMoney(l.owed)}</span></span>
                                <span className="w-32 shrink-0"><input type="text" inputMode="decimal" value={amounts[l.id] ?? ''} onChange={(e) => setAmounts({ ...amounts, [l.id]: e.target.value })} className={smallInputClass} /></span>
                            </label>
                        </li>
                    ))}
                </ul>
                <fieldset>
                    <legend className="block text-gray-700 font-medium mb-2">طريقة الصرف</legend>
                    <div className="flex flex-wrap gap-2">
                        {PAYMENT_METHODS.map((m) => (
                            <label key={m.value} className={`cursor-pointer rounded-xl px-3 py-2 ring-1 ${method === m.value ? 'bg-primary-50 ring-primary-600 font-bold text-primary-800' : 'ring-gray-300 text-gray-700'}`}>
                                <input type="radio" name="pay-method" value={m.value} checked={method === m.value} onChange={() => setMethod(m.value)} className="sr-only" />
                                {m.label}
                            </label>
                        ))}
                    </div>
                </fieldset>
                <label className="block text-gray-700 font-medium">تاريخ الصرف
                    <input type="date" value={paidOn} max={khartoumToday()} onChange={(e) => setPaidOn(e.target.value)} className={`${smallInputClass} mt-1`} />
                </label>
            </div>
        </ConfirmDialog>
    );
}
