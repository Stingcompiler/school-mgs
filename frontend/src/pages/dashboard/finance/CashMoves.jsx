import { useRef, useState } from 'react';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { newKey } from '../../../lib/attempt';
import { errorText, formatDateTime, formatMoney, parseNumber, smallInputClass } from '../../../lib/format';

const OUT = [['bank_out', 'إيداع في البنك'], ['owner_out', 'تسليم للمالك'], ['other_out', 'إخراج آخر']];
const IN = [['bank_in', 'سحب من البنك'], ['owner_in', 'استلام من المالك'], ['other_in', 'إدخال آخر']];

/** Cash moved between the box and the bank or the owner since the last count. */
export default function CashMoves({ moves, reload, onVoid }) {
    const { hasRole } = useAuth();
    const [kind, setKind] = useState('bank_out');
    const [amount, setAmount] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState(null);
    const attempt = useRef(newKey());

    const submit = async (e) => {
        e.preventDefault();
        const value = parseNumber(amount);
        if (!(value > 0)) { setMessage({ error: true, text: 'اكتب المبلغ بالأرقام.' }); return; }
        setBusy(true);
        setMessage(null);
        try {
            await api.moveCash({ kind, amount: value, note: note.trim(), attempt: attempt.current });
            attempt.current = newKey();
            setAmount('');
            setNote('');
            setMessage({ text: 'سُجّلت الحركة.' });
            await reload();
        } catch (err) {
            // Refused, so nothing was recorded; after a lost reply the key stays for the retry.
            if (err.status >= 400 && err.status < 500) attempt.current = newKey();
            setMessage({ error: true, text: errorText(err, 'تعذر تسجيل الحركة') });
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
            <h2 className="font-bold text-gray-800">إدخال وإخراج نقد</h2>
            <p className="mt-1 text-sm text-gray-600">ما أودعته في البنك أو سلّمته للمالك أو أضفته إلى الصندوق. ليس دخلاً ولا مصروفاً، فلا يظهر في الملخص المالي.</p>
            <form data-write onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-gray-600">الحركة
                    <select value={kind} onChange={(e) => setKind(e.target.value)} className={smallInputClass}>
                        <optgroup label="خرج من الصندوق">{OUT.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</optgroup>
                        <optgroup label="دخل الصندوق">{IN.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</optgroup>
                    </select>
                </label>
                <label className="text-sm text-gray-600">المبلغ (ج.س)
                    <input required inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} className={smallInputClass} />
                </label>
                <label className="text-sm text-gray-600 sm:col-span-2">الملاحظة
                    <input maxLength={300} required={kind.startsWith('other')} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: رقم إيصال الإيداع" className={`${smallInputClass} placeholder:text-gray-600`} />
                </label>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                    <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium hover:bg-gray-200 disabled:opacity-50">تسجيل الحركة</button>
                    <span role="status" className={`text-sm ${message?.error ? 'text-red-600' : 'text-green-700'}`}>{message?.text}</span>
                </div>
            </form>
            {moves.length > 0 && (
                <>
                    <h3 className="mt-5 text-sm font-bold text-gray-800">منذ آخر عدّ</h3>
                    <ul className="mt-1 divide-y divide-gray-100 text-sm">
                        {moves.map((m) => (
                            <li key={m.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
                                <span className={`min-w-0 text-gray-600 ${m.voided_at ? 'line-through' : ''}`}>
                                    <b className="text-gray-800">{m.kind_display}: {formatMoney(m.amount)} ج.س</b>
                                    <span className="block">{m.note && `${m.note} · `}<bdi>{m.created_by}</bdi> · <bdi>{formatDateTime(m.created_at)}</bdi></span>
                                </span>
                                {m.voided_at ? <span className="text-red-700">أُلغيت: {m.void_reason}</span>
                                    : hasRole('admin') && <button data-write type="button" onClick={() => onVoid(m)} aria-label={`إلغاء حركة ${m.kind_display} بمبلغ ${formatMoney(m.amount)}`} className="py-1 text-red-700 underline">إلغاء</button>}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </section>
    );
}
