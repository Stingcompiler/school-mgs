import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Upload } from 'lucide-react';
import api from '../../../api';
import { errorText, formatDate, formatMoney } from '../../../lib/format';
import { asTransfers } from './TransfersTab';

// Every part of a split transfer carries the same number, so they share one status.
const GROUPS = [
    ['match', 'ظهرت في الكشف بالمبلغ نفسه', 'text-green-800'],
    ['differs', 'ظهر رقمها بمبلغ مختلف', 'text-red-700'],
    ['missing', 'لم يظهر رقمها في الملف', 'text-gray-800'],
    ['short', 'رقم العملية أقصر من أن يُبحث عنه', 'text-gray-800'],
];
const NOTES = {
    differs: 'راجع المبلغ المكتوب، وهل استُخدم الرقم نفسه لأكثر من دفعة.',
    missing: 'قد تكون خارج مدة الكشف أو لم تصل بعد. لا يغيّر النظام حالتها.',
    short: 'ابحث عنها بنفسك في الكشف.',
};
const namesOf = (t) => t.parts.map((p) => p.student_name).join('، ');

/** Compares the bank's statement file with the waiting transfers; the cashier confirms what matched. */
export default function BankMatch({ onConfirmed }) {
    const [result, setResult] = useState(null);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [picked, setPicked] = useState(new Set());
    const [done, setDone] = useState([]);

    const choose = async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        setBusy('read');
        setError('');
        setResult(null);
        setDone([]);
        setName(file.name);
        try {
            const found = await api.matchStatement(file);
            const transfers = asTransfers(found.transfers);
            setResult({ ...found, transfers });
            setPicked(new Set(transfers.filter((t) => t.status === 'match' && !(t.family_count > t.parts.length)).map((t) => t.id)));
        } catch (err) {
            setError(errorText(err, 'تعذرت قراءة الملف. اختره من جديد.'));
        } finally {
            setBusy('');
        }
    };

    // One at a time: each is its own payment and receipt, and what was confirmed stays so if the connection drops.
    const confirm = async () => {
        setBusy('confirm');
        setError('');
        const ready = result.transfers.filter((t) => picked.has(t.id));
        const confirmed = [];
        for (const t of ready) {
            try {
                confirmed.push({ ...t, result: await api.confirmTransfer(t.id) });
            } catch (err) {
                setError(`${namesOf(t)}: ${errorText(err, 'تعذر التأكيد')}`);
                if (err.offline) break;
            }
        }
        const gone = new Set(confirmed.map((t) => t.id));
        setResult((r) => ({ ...r, transfers: r.transfers.filter((t) => !gone.has(t.id)) }));
        setPicked((p) => new Set([...p].filter((id) => !gone.has(id))));
        setDone((d) => [...d, ...confirmed]);
        setBusy('');
        if (confirmed.length) onConfirmed();
    };
    const toggle = (id) => setPicked((p) => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next; });
    const sum = result ? result.transfers.filter((t) => picked.has(t.id)).reduce((s, t) => s + Number(t.amount), 0) : 0;

    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
            <h2 className="font-bold text-gray-800">مطابقة كشف البنك</h2>
            <p className="mt-1 text-sm text-gray-600">نزّل كشف حساب المدرسة من البنك بصيغة Excel أو CSV واختره هنا. نبحث في كل سطر عن رقم العملية والمبلغ، ولا نحفظ الملف.</p>
            <label className={`mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 focus-within:ring-2 focus-within:ring-primary-500 ${busy ? 'opacity-50' : 'hover:bg-gray-200'}`}>
                <Upload className="w-4 h-4" aria-hidden /> {busy === 'read' ? 'جارٍ القراءة…' : result ? 'اختيار كشف آخر' : 'اختيار ملف الكشف'}
                <input type="file" accept=".xlsx,.csv" onChange={choose} disabled={!!busy} className="sr-only" />
            </label>
            {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
            {done.length > 0 && (
                <div role="status" className="mt-3 rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800">
                    <p className="font-bold">أُكّدت وصدرت إيصالاتها:</p>
                    <ul>{done.map((t) => <li key={t.id}><Link to={t.result.family ? `/dashboard/receipts/family/${t.result.family}` : `/dashboard/receipts/${t.result.receipt.id}`} className="underline">{namesOf(t)}، {formatMoney(t.amount)} ج.س</Link></li>)}</ul>
                </div>
            )}
            {result && (
                <div className="mt-4 space-y-5 text-sm">
                    <p className="text-gray-600"><bdi>{name}</bdi>: {result.lines} سطر{result.start && <>، من <bdi>{formatDate(result.start)}</bdi> إلى <bdi>{formatDate(result.end)}</bdi></>}.</p>
                    {result.transfers.length === 0 && !done.length && <p className="text-gray-700">لا توجد تحويلات تنتظر التأكيد.</p>}
                    {GROUPS.map(([status, title, tone]) => {
                        const rows = result.transfers.filter((t) => t.status === status);
                        if (!rows.length) return null;
                        return (
                            <div key={status}>
                                <h3 className={`font-bold ${tone}`}>{title} ({rows.length})</h3>
                                {NOTES[status] && <p className="text-gray-600">{NOTES[status]}</p>}
                                <ul className="mt-1 divide-y divide-gray-100">
                                    {rows.map((t) => {
                                        const partial = t.family_count > t.parts.length;
                                        const text = (
                                            <span className="min-w-0 text-gray-700">
                                                <b className="text-gray-900">{namesOf(t)}</b> · {formatMoney(t.amount)} ج.س · رقم العملية <bdi dir="ltr">{t.reference}</bdi>
                                                {t.line && <span className="block break-words text-gray-600">السطر {t.line.number} في الكشف: <bdi>{t.line.text}</bdi></span>}
                                                {partial && <span className="block text-amber-900">يشمل إخوة في مرحلة أخرى، فيؤكده من يرى المراحل كلها.</span>}
                                            </span>
                                        );
                                        return (
                                            <li key={t.id} className="py-2.5">
                                                {status === 'match' && !partial
                                                    ? <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="mt-1" checked={picked.has(t.id)} onChange={() => toggle(t.id)} />{text}</label> : text}
                                            </li>
                                        );
                                    })}
                                </ul>
                                {status === 'match' && (
                                    <button data-write type="button" disabled={!!busy || !picked.size} onClick={confirm} className="mt-2 rounded-xl bg-primary-700 px-4 py-2 font-medium text-white disabled:opacity-50">
                                        {busy === 'confirm' ? 'جارٍ التأكيد…' : `تأكيد المحدد وإصدار الإيصالات (${formatMoney(sum)} ج.س)`}
                                    </button>
                                )}
                            </div>
                        );
                    })}
                    {result.unseen.length > 0 && (
                        <div>
                            <h3 className="font-bold text-red-700">مسجّلة على أنها وصلت، ولم يظهر رقمها في الكشف ({result.unseen.length})</h3>
                            <p className="text-gray-600">تواريخها ضمن مدة الكشف. راجع كل واحدة: قد يكون الرقم مكتوباً خطأً، أو دُفعت إلى حساب آخر للمدرسة، أو لم تصل.</p>
                            <ul className="mt-1 divide-y divide-gray-100">
                                {result.unseen.map((p) => (
                                    <li key={p.id} className="py-2.5 text-gray-700"><Link to={`/dashboard/receipts/${p.receipt}`} className="font-bold text-primary-700 underline">الإيصال <bdi>{p.number}</bdi></Link> · <b className="text-gray-900">{p.student_name}</b> · {formatMoney(p.amount)} ج.س · رقم العملية <bdi dir="ltr">{p.reference}</bdi> · <bdi>{formatDate(p.paid_on)}</bdi></li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            )}
        </section>
    );
}
