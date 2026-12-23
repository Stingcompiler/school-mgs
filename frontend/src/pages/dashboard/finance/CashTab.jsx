/** Counting the cash box: what is in it against what the books say, with every count kept. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ExportButton from '../../../components/common/ExportButton';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { errorText, formatDateTime, formatMoney, parseNumber, smallInputClass } from '../../../lib/format';
import useOffline from '../../../components/common/useOffline';
import { OWNER_SCHOOL_KEY } from '../../../api';
import CashMoves from './CashMoves';

const LINES = [
    ['fees', 'رسوم نقدية', 1], ['moved_in', 'أُدخل إلى الصندوق', 1], ['expenses', 'مصروفات نقدية', -1],
    ['salaries', 'رواتب نقدية', -1], ['advances', 'سلف نقدية', -1], ['exam_fees', 'توريد رسوم الامتحان', -1],
    ['moved_out', 'أُخرج من الصندوق', -1],
];
// A minus stays beside its number in right-to-left text.
const Amount = ({ value }) => <bdi dir="ltr">{formatMoney(value)}</bdi>;

function Difference({ value }) {
    const n = Number(value);
    if (n === 0) return <span className="font-bold text-green-700">مطابق</span>;
    return <span className={`font-bold ${n < 0 ? 'text-red-700' : 'text-amber-900'}`}>{n < 0 ? 'عجز' : 'زيادة'} {formatMoney(Math.abs(n))} ج.س</span>;
}

/** How the expected amount came about; lines with nothing are left out. */
function Breakdown({ opening, moved, expected }) {
    return (
        <dl className="text-sm text-gray-700 divide-y divide-gray-100">
            <div className="py-1.5 flex justify-between gap-3"><dt>العدّ السابق</dt><dd><Amount value={opening} /></dd></div>
            {LINES.filter(([key]) => Number(moved[key])).map(([key, label, sign]) => (
                <div key={key} className="py-1.5 flex justify-between gap-3">
                    <dt>{label}{Number(moved[key]) < 0 && ' (بعد إلغاء إدخالات سابقة)'}</dt><dd><Amount value={sign * Number(moved[key])} /></dd>
                </div>
            ))}
            <div className="py-1.5 flex justify-between gap-3 font-bold text-gray-800"><dt>المتوقع في الصندوق</dt><dd><Amount value={expected} /></dd></div>
        </dl>
    );
}

export default function CashTab() {
    const { hasRole } = useAuth();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [counted, setCounted] = useState('');
    const [compared, setCompared] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState(null);
    const [voiding, setVoiding] = useState(null); // {type: 'count' | 'move', record}
    const [voidError, setVoidError] = useState('');

    const unsent = useOffline().slips.filter((s) => s.method === 'cash' && s.school_id === localStorage.getItem(OWNER_SCHOOL_KEY))
        .reduce((sum, s) => sum + Number(s.amount), 0);
    const load = async () => setData(await api.getCash());
    const open = () => { setFailed(''); load().catch((err) => setFailed(errorText(err, 'تعذر تحميل عدّ النقد'))); };
    useEffect(open, []);

    if (failed) return <LoadError message={failed} onRetry={open} />;
    if (!data) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;

    const { last, moved, expected, counts } = data;
    const value = parseNumber(counted);
    const difference = Math.round((value - Number(expected)) * 100) / 100;
    const attemptTo = async (work, fallback) => {
        setBusy(true);
        setMessage(null);
        try {
            await work();
        } catch (err) {
            if (err.data?.changed) setCompared(false);
            setMessage({ error: true, text: errorText(err, fallback) });
        } finally {
            setBusy(false);
        }
    };
    const save = () => attemptTo(async () => {
        await api.countCash({ counted: value, expected, note: note.trim() });
        setCounted('');
        setNote('');
        setCompared(false);
        setMessage({ text: 'حُفظ العدّ.' });
        await load();
    }, 'تعذر حفظ العدّ');
    const submit = (e) => {
        e.preventDefault();
        if (!(value >= 0)) { setMessage({ error: true, text: 'اكتب المبلغ بالأرقام.' }); return; }
        if (!last || compared) { save(); return; }
        // Compared with the books as they are now, not as they were when the page opened.
        attemptTo(async () => { await load(); setCompared(true); }, 'تعذرت المقارنة');
    };
    const voidIt = async (reason) => {
        setBusy(true);
        setVoidError('');
        try {
            await (voiding.type === 'count' ? api.voidCashCount : api.voidCashMove).call(api, voiding.record.id, reason);
            setVoiding(null);
            setCompared(false);
            await load();
        } catch (err) {
            setVoidError(errorText(err, 'تعذر الإلغاء'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="space-y-6">
            <ConfirmDialog isOpen={!!voiding} onClose={() => setVoiding(null)} onConfirm={voidIt} busy={busy} error={voidError} isDestructive reasonLabel="سبب الإلغاء"
                title={voiding?.type === 'count' ? 'إلغاء آخر عدّ؟' : 'إلغاء هذه الحركة؟'} confirmLabel={voiding?.type === 'count' ? 'إلغاء العدّ' : 'إلغاء الحركة'}
                message={voiding?.type === 'count' ? 'يبقى العدّ في السجل ملغى مع السبب، ويُحسب المتوقع من العدّ الذي قبله.' : 'تبقى الحركة في السجل ملغاة مع السبب، ويتغير المتوقع في الصندوق.'} />

            <div className="grid gap-6 lg:grid-cols-2 items-start">
                <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                    <h2 className="font-bold text-gray-800">عدّ النقد</h2>
                    <p className="mt-1 text-sm text-gray-600">
                        {last ? <>آخر عدّ: <Amount value={last.counted} /> ج.س، <bdi>{last.counted_by}</bdi>، <bdi>{formatDateTime(last.counted_at)}</bdi>.</>
                            : 'لم يُعدّ النقد من قبل. اكتب ما في الصندوق الآن ليكون نقطة البداية، ويُحسب الفرق من العدّ التالي.'}
                    </p>
                    {unsent > 0 && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">على هذا الجهاز <Amount value={unsent} /> ج.س نقداً بسندات مؤقتة لم تُسجَّل بعد، فلا تدخل في المتوقع. <Link to="/dashboard/offline-payments" className="font-bold underline">أرسلها أولاً</Link></p>}
                    <form data-write onSubmit={submit} className="mt-3 space-y-3">
                        <label className="block text-sm text-gray-600">النقد الموجود في الصندوق الآن (ج.س)
                            <input required inputMode="decimal" dir="ltr" value={counted} onChange={(e) => { setCounted(e.target.value); setCompared(false); }} className={smallInputClass} />
                        </label>
                        {compared && (
                            <div className="space-y-3">
                                <Breakdown opening={last.counted} moved={moved} expected={expected} />
                                <p className="flex justify-between gap-3 text-gray-800">الفرق <Difference value={difference} /></p>
                                {Number(expected) < 0 && <p className="text-sm text-amber-900">المتوقع أقل من صفر: خرج نقد لم يُسجَّل دخوله. سجّل مثلاً ما سُحب من البنك في «إدخال وإخراج نقد»، ثم قارن من جديد.</p>}
                                <label className="block text-sm text-gray-600">{difference ? 'سبب الفرق (مطلوب)' : 'ملاحظة'}
                                    <input maxLength={300} required={difference !== 0} value={note} onChange={(e) => setNote(e.target.value)}
                                        placeholder={difference ? 'اكتب «غير معروف» إن لم تجده' : ''} className={`${smallInputClass} placeholder:text-gray-600`} />
                                </label>
                            </div>
                        )}
                        <div className="flex flex-wrap items-center gap-3">
                            <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">
                                {busy ? 'لحظة…' : !last ? 'حفظ نقطة البداية' : compared ? 'حفظ العدّ' : 'مقارنة بالدفاتر'}
                            </button>
                            <span role="status" className={`text-sm ${message?.error ? 'text-red-600' : 'text-green-700'}`}>{message?.text}</span>
                        </div>
                    </form>
                    {last && <p className="mt-4 pt-3 border-t border-gray-100 text-sm text-gray-600">رسوم بغير النقد منذ آخر عدّ: <Amount value={moved.transfers} /> ج.س. ليست في الصندوق، فلا تدخل في العدّ.</p>}
                </section>
                <CashMoves moves={data.moves} onVoid={(record) => { setVoidError(''); setVoiding({ type: 'move', record }); }}
                    reload={async () => { setCompared(false); await load(); }} />
            </div>

            {counts.length > 0 && (
                <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="font-bold text-gray-800">سجل العدّ</h2>
                        <ExportButton load={() => api.download('/cash/')} />
                    </div>
                    <ul className="mt-2 divide-y divide-gray-100 text-sm">
                        {counts.map((c) => (
                            <li key={c.id} className="py-3">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="text-gray-600">
                                        <p className="font-bold text-gray-800"><bdi>{formatDateTime(c.counted_at)}</bdi> · <bdi>{c.counted_by}</bdi></p>
                                        <p>المعدود <Amount value={c.counted} />{c.expected !== null && <> · المتوقع <Amount value={c.expected} /></>}</p>
                                        {c.note && <p>{c.note}</p>}
                                        {c.voided_at && <p className="text-red-700">ملغى: {c.void_reason} · <bdi>{c.voided_by}</bdi></p>}
                                    </div>
                                    <div className="flex items-center gap-3">
                                        {!c.voided_at && (c.expected === null ? <span className="text-gray-600">نقطة البداية</span> : <Difference value={c.difference} />)}
                                        {c.id === last?.id && hasRole('admin') && <button data-write type="button" onClick={() => { setVoidError(''); setVoiding({ type: 'count', record: c }); }} className="py-1 text-red-700 underline">إلغاء العدّ</button>}
                                    </div>
                                </div>
                                {c.moved && (
                                    <details className="mt-1 max-w-md">
                                        <summary className="cursor-pointer py-1 text-primary-700">كيف حُسب المتوقع</summary>
                                        <Breakdown opening={c.opening} moved={c.moved} expected={c.expected} />
                                    </details>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
