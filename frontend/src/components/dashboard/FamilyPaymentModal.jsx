import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { newKey } from '../../lib/attempt';
import { PAYMENT_METHODS, countOf, errorText, formatMoney, inputClass, khartoumToday, parseNumber, smallInputClass } from '../../lib/format';
import { splitAmount } from '../../lib/splitAmount';
import LoadError from '../common/LoadError';
import { ErrorBox, Modal } from '../students/EnrollmentModals';
import AddFamilyStudent from './AddFamilyStudent';
import ArrivedChoice from './ArrivedChoice';

// Kept until the server answers, even if the window is closed (see PaymentModal).
const attempts = new Map();
const RECEIPTS = ['إيصال واحد', 'إيصالين', 'إيصالات', 'إيصالاً'];

/** One sum for several brothers and sisters: shared out oldest due first, then as the cashier corrects it. */
export default function FamilyPaymentModal({ studentId, onClose, onHeld }) {
    const navigate = useNavigate();
    const today = khartoumToday();
    const [family, setFamily] = useState(null);
    const [failed, setFailed] = useState('');
    const [lines, setLines] = useState([]);
    const [total, setTotal] = useState('');
    const [shares, setShares] = useState({}); // {enrollment: what is typed}
    const [form, setForm] = useState({ method: 'cash', reference: '', paid_on: today, notes: '' });
    const [arrived, setArrived] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [reused, setReused] = useState(null); // {text, sent}: the warning, and exactly what it was about
    const latest = useRef(0);
    const byHand = useRef(false); // the cashier changed a share: adding a student must not undo it
    const now = useRef(null);
    now.current = { total, lines }; // a student's lines arrive later, when these may have changed

    const load = () => {
        const request = ++latest.current;
        setFailed('');
        api.getFamilyOwing(studentId).then((r) => { if (request === latest.current) { setFamily(r); setLines(r.lines); } })
            .catch((err) => request === latest.current && setFailed(errorText(err, 'تعذر تحميل ما على الأسرة')));
    };
    useEffect(load, [studentId]);

    const spread = (value, list) => setShares(Object.fromEntries(
        Object.entries(splitAmount(value, list)).map(([id, n]) => [id, n ? String(n) : ''])));
    const add = (more) => {
        const { total: sum, lines: before } = now.current;
        const list = [...before, ...more.filter((l) => !before.some((x) => x.enrollment === l.enrollment))];
        setLines(list);
        if (!byHand.current) spread(sum, list);
    };

    const share = (l) => (shares[l.enrollment] ? parseNumber(shares[l.enrollment]) : 0);
    const amount = parseNumber(total);
    const owed = lines.reduce((sum, l) => sum + Number(l.remaining), 0);
    const given = lines.reduce((sum, l) => sum + share(l), 0);
    const left = Math.round((amount - given) * 100) / 100;
    const cash = form.method === 'cash';
    const waits = !cash && arrived === false;
    const count = lines.filter((l) => share(l) > 0).length;
    const wrong = lines.find((l) => !(share(l) >= 0) || share(l) > Number(l.remaining));

    const problem = () => {
        if (!(amount > 0)) return 'أدخل المبلغ بالأرقام، أكبر من صفر.';
        if (wrong) return `راجع نصيب ${wrong.name}: لا يزيد عن المتبقي عليه (${formatMoney(wrong.remaining)} ج.س).`;
        if (left) return left > 0 ? `بقي ${formatMoney(left)} ج.س لم يوزَّع على أحد.` : `وزّعت ${formatMoney(-left)} ج.س أكثر من المبلغ المدفوع.`;
        if (!cash && !form.reference.trim()) return 'أدخل رقم العملية لغير الدفع النقدي.';
        if (!cash && arrived === null) return 'اختر هل وصل المبلغ إلى حساب المدرسة أم لم تتأكدوا بعد.';
        return '';
    };
    const submit = async (e, override = false) => {
        e?.preventDefault();
        const found = problem();
        setError(found);
        if (found) return;
        const data = {
            lines: lines.filter((l) => share(l) > 0).map((l) => ({ enrollment_id: l.enrollment, amount: share(l) })),
            amount, method: form.method, reference: cash ? '' : form.reference.trim(), notes: form.notes,
            paid_on: form.paid_on && form.paid_on !== today ? form.paid_on : null, arrived: !waits,
        };
        const sent = JSON.stringify(data);
        if (!attempts.has(studentId)) attempts.set(studentId, newKey());
        setBusy(true);
        try {
            // «The same transfer» is accepted only for the very payment the warning was about.
            const res = await api.payForFamily({ ...data, attempt: attempts.get(studentId), allow_reused_reference: override && reused?.sent === sent });
            attempts.delete(studentId);
            if (waits) { onHeld?.(); return; }
            navigate(res.family ? `/dashboard/receipts/family/${res.family}` : `/dashboard/receipts/${res.receipts[0].id}`,
                { state: { unlockedNames: res.unlocked, alreadyRecorded: res.already_recorded } });
        } catch (err) {
            if (err.data?.attempt_used) attempts.delete(studentId);
            if (err.offline) setError('انقطع الاتصال قبل وصول الرد. أعد المحاولة من هنا عند عودته: إن كان المبلغ قد سُجّل فلن يُسجَّل مرتين.');
            else if (err.data?.reference_used) setReused({ text: errorText(err, ''), sent });
            else setError(errorText(err, 'تعذر تسجيل الدفعة'));
        } finally {
            setBusy(false);
        }
    };
    const set = (key) => (e) => { setReused(null); setForm((f) => ({ ...f, [key]: e.target.value })); };

    return (
        <Modal title="دفعة واحدة عن عدة أبناء" subtitle={family?.parent_name} onClose={onClose}>
            {failed ? <LoadError message={failed} onRetry={load} /> : !family ? <p role="status" className="text-gray-600">جارٍ التحميل…</p> : (
                <form onSubmit={submit} className="space-y-5">
                    <label className="block text-gray-700 font-medium">المبلغ المدفوع كله (ج.س)
                        <input inputMode="decimal" dir="ltr" required value={total} onChange={(e) => { setReused(null); setTotal(e.target.value); byHand.current = false; spread(e.target.value, lines); }} className={`${inputClass} mt-2`} />
                        <span aria-live="polite" className="mt-1 block text-sm font-normal text-gray-600">
                            {amount > 0 && <><bdi className="font-bold text-gray-900">{formatMoney(amount)} ج.س</bdi>{amount > owed ? <span className="text-red-700">، أكبر من المتبقي على الأسرة ({formatMoney(owed)})</span> : '.'} </>}
                            {!(amount > owed) && 'يُوزَّع على الأقدم استحقاقاً، ويمكنك تعديل نصيب كل ابن.'}
                        </span>
                    </label>

                    <fieldset>
                        <legend className="text-gray-700 font-medium">نصيب كل طالب</legend>
                        {lines.length === 0 && <p className="mt-2 text-sm text-gray-600">لا توجد مبالغ مستحقة على هذه الأسرة.</p>}
                        <ul className="mt-1 divide-y divide-gray-100">
                            {lines.map((l) => (
                                <li key={l.enrollment} className="py-2">
                                    <label className="flex items-center justify-between gap-3 text-sm">
                                        <span className="min-w-0">
                                            <b className="block text-gray-800">{l.name}</b>
                                            <span className="block text-gray-600">{l.class_name} · <bdi>{l.year}</bdi></span>
                                            <span className="block text-gray-600">المتبقي {formatMoney(l.remaining)}{Number(l.waiting) > 0 && <span className="text-amber-900"> · ينتظر التأكيد {formatMoney(l.waiting)}</span>}</span>
                                        </span>
                                        <span className="w-32 shrink-0">
                                            <input inputMode="decimal" dir="ltr" placeholder="0" aria-label={`نصيب ${l.name} لعام ${l.year}`} value={shares[l.enrollment] || ''}
                                                onChange={(e) => { setReused(null); byHand.current = true; setShares((s) => ({ ...s, [l.enrollment]: e.target.value })); }}
                                                className={`${smallInputClass} placeholder:text-gray-600`} />
                                        </span>
                                    </label>
                                </li>
                            ))}
                        </ul>
                        {amount > 0 && <p aria-live="polite" className={`text-sm font-medium ${left ? 'text-red-700' : 'text-green-700'}`}>{left > 0 ? `بقي بلا توزيع ${formatMoney(left)} ج.س` : left < 0 ? `الموزَّع أكثر من المدفوع بـ ${formatMoney(-left)} ج.س` : 'وُزّع المبلغ كله.'}</p>}
                        <AddFamilyStudent onAdd={add} />
                    </fieldset>

                    <div className="grid grid-cols-2 gap-3">
                        <label className="text-gray-700 font-medium">طريقة الدفع
                            <select value={form.method} onChange={(e) => { set('method')(e); setArrived(null); }} className={`${inputClass} mt-2`}>
                                {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                            </select>
                        </label>
                        {!cash && (
                            <label className="text-gray-700 font-medium">رقم العملية
                                <input dir="ltr" required maxLength={100} value={form.reference} onChange={set('reference')} className={`${inputClass} mt-2`} />
                            </label>
                        )}
                    </div>
                    {!cash && <ArrivedChoice value={arrived} onChange={(value) => { setReused(null); setArrived(value); }} receipts="إيصال لكل ابن" />}
                    <label className="block text-gray-700 font-medium">{waits ? 'تاريخ التحويل' : 'تاريخ الدفع'}
                        <input type="date" required max={today} value={form.paid_on} onChange={set('paid_on')} className={`${inputClass} mt-2`} />
                    </label>
                    <label className="block text-gray-700 font-medium">ملاحظات
                        <input maxLength={300} value={form.notes} onChange={set('notes')} className={`${inputClass} mt-2`} />
                    </label>

                    <ErrorBox error={error} />
                    {reused ? (
                        <div role="alert" className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                            <p>{reused.text}</p>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" disabled={busy} onClick={() => submit(null, true)} className="rounded-xl bg-primary-700 px-4 py-2 font-bold text-white disabled:opacity-50">نعم، هذا بقية التحويل نفسه</button>
                                <button type="button" onClick={() => setReused(null)} className="rounded-xl bg-white px-4 py-2 font-bold ring-1 ring-amber-300">تعديل رقم العملية</button>
                            </div>
                        </div>
                    ) : (
                        <button type="submit" disabled={busy || lines.length === 0} className="w-full py-3.5 rounded-xl bg-primary-700 text-white font-bold disabled:opacity-50">
                            {busy ? 'جارٍ التسجيل…' : waits ? 'حفظ التحويل بانتظار التأكيد' : count > 1 ? `تسجيل المبلغ وإصدار ${countOf(count, RECEIPTS)}` : 'تسجيل المبلغ وإصدار الإيصال'}
                        </button>
                    )}
                </form>
            )}
        </Modal>
    );
}
