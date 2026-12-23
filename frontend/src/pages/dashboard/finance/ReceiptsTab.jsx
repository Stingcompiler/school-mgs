import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Printer, Search } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import ExportButton from '../../../components/common/ExportButton';
import { PAYMENT_METHODS, countOf, errorText, khartoumToday, formatDate, formatMoney, smallInputClass } from '../../../lib/format';

const RECEIPTS = ['إيصال واحد', 'إيصالان', 'إيصالات', 'إيصالاً'];
/** Money received on one day and entered on another: say when it was entered. */
const enteredOn = (r) => (formatDate(r.created_at) === formatDate(r.paid_at) ? '' : ` (أُدخل ${formatDate(r.created_at)})`);
const PERIODS = [['today', 'اليوم'], ['month', 'هذا الشهر'], ['year', 'كل العام'], ['custom', 'فترة أخرى']];

/**
 * The year's receipts, opening on today's so the cashier can close the day:
 * totals by method (cash in the drawer, Bankak and bank to check against
 * the statements), voided receipts counted apart, and a search by receipt
 * number, transfer number or student.
 */
export default function ReceiptsTab({ yearId }) {
    const [period, setPeriod] = useState('today');
    const [range, setRange] = useState({ from: khartoumToday(), to: khartoumToday() });
    const [method, setMethod] = useState('');
    const [query, setQuery] = useState('');
    const [search, setSearch] = useState('');
    const [receipts, setReceipts] = useState(null);
    const [summary, setSummary] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    // Only the latest filters' answer is shown: a slow reply for an earlier
    // choice (cash, then Bankak) must not replace the totals of the current one.
    const latest = useRef(0);

    const params = () => {
        const today = khartoumToday();
        const p = { year: yearId };
        if (period === 'today') Object.assign(p, { from: today, to: today });
        if (period === 'month') Object.assign(p, { from: `${today.slice(0, 8)}01`, to: today });
        if (period === 'custom') {
            if (range.from) p.from = range.from;
            if (range.to) p.to = range.to;
        }
        if (method) p.method = method;
        if (search) p.q = search;
        return p;
    };

    useEffect(() => {
        if (!yearId) return;
        setReceipts(null);
        setSummary(null);
        setError('');
        const request = ++latest.current;
        const p = params();
        Promise.all([api.getReceipts(p), api.getReceiptSummary(p)])
            .then(([list, totals]) => {
                if (request !== latest.current) return;
                setReceipts(list);
                setSummary(totals);
            })
            .catch((err) => { if (request === latest.current) setError(errorText(err, 'تعذر تحميل الإيصالات')); });
    }, [yearId, period, range.from, range.to, method, search, attempt]);

    const chip = (key) => `px-3 py-1.5 rounded-xl text-sm font-medium ${period === key ? 'bg-primary-700 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`;
    const periodLabel = period === 'custom' ? `${range.from || '…'} — ${range.to || '…'}` : PERIODS.find(([k]) => k === period)[1];

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 print:hidden">
                {PERIODS.map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={period === key} className={chip(key)} onClick={() => setPeriod(key)}>{label}</button>
                ))}
                {period === 'custom' && (
                    <span className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
                        من <input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="من تاريخ" className={`${smallInputClass} w-auto`} />
                        إلى <input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="إلى تاريخ" className={`${smallInputClass} w-auto`} />
                    </span>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
                <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="طريقة الدفع" className={`${smallInputClass} w-auto`}>
                    <option value="">كل الطرق</option>
                    {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
                <form role="search" className="flex min-w-0 flex-1 basis-56 gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); }}>
                    <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="بحث في الإيصالات"
                        placeholder="رقم الإيصال أو العملية أو السند المؤقت، أو اسم الطالب" className={`${smallInputClass} min-w-0 flex-1`} />
                    <button type="submit" aria-label="بحث" className="rounded-xl bg-white px-3 ring-1 ring-gray-200"><Search className="w-4 h-4" /></button>
                </form>
            </div>

            {error ? <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} /> : (
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 overflow-hidden print:ring-0">
                {!receipts || !summary ? (
                    <div className="flex items-center justify-center h-48">
                        <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" />
                    </div>
                ) : (
                    <>
                        <div className="p-4 sm:p-6 border-b border-gray-100 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h2 className="font-bold text-gray-800 flex items-center gap-2">
                                    <FileText className="w-5 h-5 text-amber-600" aria-hidden />
                                    إيصالات {periodLabel}
                                </h2>
                                <div className="flex flex-wrap items-center gap-2 print:hidden">
                                    <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200">
                                        <Printer className="w-4 h-4" aria-hidden /> طباعة
                                    </button>
                                    <ExportButton load={() => api.download('/receipts/', params())} disabled={receipts.length === 0} />
                                </div>
                            </div>
                            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                                {summary.methods.map((m) => (
                                    <div key={m.method} className="flex justify-between gap-3 border-b border-gray-100 py-1">
                                        <dt className="text-gray-700">{m.label} <span className="text-gray-600">({countOf(m.count, RECEIPTS)})</span></dt>
                                        <dd className="font-bold text-gray-900">{formatMoney(m.amount)} ج.س</dd>
                                    </div>
                                ))}
                                <div className="flex justify-between gap-3 py-1 sm:col-span-2">
                                    <dt className="font-bold text-gray-800">المجموع ({countOf(summary.count, RECEIPTS)})</dt>
                                    <dd className="font-bold text-primary-700">{formatMoney(summary.total)} ج.س</dd>
                                </div>
                            </dl>
                            {Number(summary.exam) > 0 && <p className="text-sm text-gray-600">منه {formatMoney(summary.exam)} ج.س رسوم امتحان الشهادة، وليست من دخل المدرسة.</p>}
                            {summary.voided > 0 && <p className="text-sm text-red-700">الملغاة في هذه الفترة: {countOf(summary.voided, RECEIPTS)}، ولا تُحسب في المجموع.</p>}
                        </div>
                {receipts.length === 0 ? (
                    <p className="text-center text-gray-600 py-16">لا توجد إيصالات في هذه الفترة</p>
                ) : (
                    <div className="overflow-x-auto">
                        <ul className="divide-y divide-gray-200 md:hidden">
                            {receipts.map((r) => <li key={r.id} className="px-4 py-3">
                                <Link to={`/dashboard/receipts/${r.id}`} className="flex items-baseline justify-between gap-3 text-sm text-primary-700">
                                    <span className="min-w-0">إيصال رقم <bdi dir="ltr">{r.number}</bdi></span>
                                    <strong className="shrink-0">{formatMoney(r.amount)} ج.س</strong>
                                </Link>
                                <div className="mt-1 flex flex-wrap gap-x-2 text-sm text-gray-600">
                                    <Link to={`/dashboard/students/${r.student}`} className="underline">{r.student_name}</Link>
                                    <span>{r.method_display} · {formatDate(r.paid_at)}{enteredOn(r)}</span>
                                    {r.voided_at && <strong className="text-red-700">ملغى</strong>}
                                </div>
                            </li>)}
                        </ul>
                        <table className="hidden md:table w-full">
                            <thead className="bg-gray-50 border-b border-gray-100">
                                <tr>
                                    <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">رقم الإيصال</th>
                                    <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">الطالب</th>
                                    <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">مبلغ الدفعة</th>
                                    <th className="hidden md:table-cell px-4 py-3 text-right text-sm font-medium text-gray-600">الطريقة</th>
                                    <th className="hidden lg:table-cell px-4 py-3 text-right text-sm font-medium text-gray-600">المتبقي بعدها</th>
                                    <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">التاريخ</th>
                                    <th className="px-4 py-3"></th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {receipts.map((r) => (
                                    <tr key={r.id} className={r.voided_at ? 'bg-red-50/40' : 'hover:bg-gray-50'}>
                                        <td className="px-4 py-3 font-bold text-gray-900"><bdi dir="ltr">{r.number}</bdi></td>
                                        <td className="px-4 py-3">
                                            <Link to={`/dashboard/students/${r.student}`} className="font-medium text-gray-800 hover:text-primary-600">{r.student_name}</Link>
                                            <p className="text-xs text-gray-600 font-mono">{r.student_code}</p>
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`font-bold ${r.voided_at ? 'text-gray-600 line-through' : 'text-primary-600'}`}>{formatMoney(r.amount)}</span>
                                            {r.voided_at && <span className="mr-2 text-xs font-bold text-red-600">ملغى</span>}
                                        </td>
                                        <td className="hidden md:table-cell px-4 py-3 text-sm text-gray-600">
                                            {r.method_display}{r.reference ? ` · ${r.reference}` : ''}
                                        </td>
                                        <td className="hidden lg:table-cell px-4 py-3 text-sm text-gray-600">{formatMoney(r.remaining_amount)}</td>
                                        <td className="px-4 py-3 text-sm text-gray-600">{formatDate(r.paid_at)}{enteredOn(r)}</td>
                                        <td className="px-4 py-3">
                                            <Link to={`/dashboard/receipts/${r.id}`} aria-label="عرض الإيصال" className="p-2 rounded-lg hover:bg-gray-100 text-gray-600 inline-flex">
                                                <Printer className="w-4 h-4" />
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                    </>
                )}
            </div>
            )}
        </div>
    );
}
