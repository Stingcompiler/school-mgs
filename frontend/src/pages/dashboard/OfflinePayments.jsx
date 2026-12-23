/** Taking fees without a connection, and what waits on this device until the server records it. */
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw, Search } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import useOffline from '../../components/common/useOffline';
import PaymentModal from '../../components/dashboard/PaymentModal';
import { errorText, formatDateTime, formatMoney, normalizeArabic, smallInputClass } from '../../lib/format';
import { flush } from '../../lib/offline';
import { lessWaiting } from '../../lib/slips';
import RefusedSlips from './offline/RefusedSlips';

const SHOWN = 20;
/** A student of the kept list with their enrollments as the payment window reads them. */
const asOwed = (s) => s.enrollments.map((e) => ({ ...e, totals: { remaining: e.remaining } }));
const card = 'bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6';
const Slip = ({ s }) => <Link to={`/dashboard/offline-payments/${s.slip}`} className="font-bold text-primary-700 underline"><bdi dir="ltr">{s.slip}</bdi></Link>;

/** Find a student in the list this device keeps, and take a payment. */
function TakePayment({ online, slips }) {
    const navigate = useNavigate();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [q, setQ] = useState('');
    const [paying, setPaying] = useState(null);
    const load = () => {
        setFailed('');
        api.getOwing().then(setData).catch((err) => setFailed(err.offline
            ? 'لا يوجد اتصال، ولم تُحفظ قائمة الطلاب على هذا الجهاز بعد. تُحفظ وحدها حين تفتح النظام متصلاً. اكتب إيصالاً ورقياً الآن وأدخله عند عودة الاتصال.'
            : errorText(err, 'تعذر تحميل قائمة الطلاب')));
    };
    useEffect(load, [online]);

    if (failed && !data) return <LoadError message={failed} onRetry={load} />;
    if (!data) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;
    const key = normalizeArabic(q);
    const found = key.length > 1 ? data.students.filter((s) => s.key.includes(key)) : [];
    return (
        <section className={card}>
            <h2 className="font-bold text-gray-800">تسجيل دفعة</h2>
            <p className="mt-1 text-sm text-gray-600">
                {online ? 'أنت متصل: تُسجَّل الدفعة مباشرة ويصدر إيصالها.' : 'لا يوجد اتصال: تُحفظ الدفعة على هذا الجهاز بسند مؤقت.'}
                {' '}أرقام المتبقي كما كانت في <bdi>{formatDateTime(data.at)}</bdi>.
            </p>
            <div className="relative mt-3">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600" aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث عن طالب" placeholder="اسم الطالب أو كوده أو هاتف ولي الأمر"
                    className={`${smallInputClass} pr-9 placeholder:text-gray-600`} />
            </div>
            {key.length > 1 && (found.length === 0 ? <p className="mt-3 text-sm text-gray-600">لا يوجد طالب بهذا البحث عليه مبلغ مستحق.</p> : (
                <ul className="mt-2 divide-y divide-gray-100">
                    {found.slice(0, SHOWN).map((s) => (
                        <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                            <div className="min-w-0">
                                <p className="font-bold text-gray-900">{s.name}</p>
                                <p className="text-sm text-gray-600"><bdi>{s.student_code}</bdi> · {s.enrollments[0].grade_level_name} · المتبقي {formatMoney(asOwed(s).reduce((sum, e) => sum + Number(lessWaiting(e, slips).totals.remaining), 0))} ج.س</p>
                            </div>
                            <button data-write type="button" onClick={() => setPaying(s)} className="rounded-xl bg-primary-700 px-4 py-2 text-sm font-medium text-white">تسجيل دفعة</button>
                        </li>
                    ))}
                    {found.length > SHOWN && <li className="py-2 text-sm text-gray-600">اكتب اسماً أطول لتضييق البحث.</li>}
                </ul>
            ))}
            {paying && (
                <PaymentModal student={paying} enrollments={asOwed(paying)} onClose={() => setPaying(null)}
                    onSuccess={(r) => navigate(r.queued ? `/dashboard/offline-payments/${r.slip}` : r.receipt ? `/dashboard/receipts/${r.receipt.id}` : '/dashboard/finance?tab=transfers',
                        { state: { unlocked: r.uniform_unlocked, alreadyRecorded: r.already_recorded } })} />
            )}
        </section>
    );
}

export default function OfflinePayments() {
    const { online, slips, taken } = useOffline();
    const [sending, setSending] = useState(false);
    const waiting = slips.filter((s) => !s.error);
    const refused = slips.filter((s) => s.error);
    const send = async () => { setSending(true); await flush(api); setSending(false); };
    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-gray-800">الدفع دون اتصال</h1>
                <p className="text-sm text-gray-600">عند انقطاع الشبكة تُحفظ الدفعة على هذا الجهاز ويأخذ ولي الأمر سنداً برقم مؤقت. تُرسل وحدها عند عودة الاتصال، فيصدر إيصالها الرسمي.</p>
            </div>
            {refused.length > 0 && <RefusedSlips slips={refused} className={card} />}
            {waiting.length > 0 && (
                <section className={card}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-bold text-gray-800">بانتظار الإرسال: {formatMoney(waiting.reduce((sum, s) => sum + Number(s.amount), 0))} ج.س</h2>
                        {online && <button type="button" onClick={send} disabled={sending} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 disabled:opacity-50"><RefreshCw className="w-4 h-4" aria-hidden /> {sending ? 'جارٍ الإرسال…' : 'أرسل الآن'}</button>}
                    </div>
                    <p className="mt-1 text-sm text-gray-600">محفوظة على هذا الجهاز وحده. لا تمسح بيانات المتصفح، وادخل بحسابك هذا من الجهاز نفسه حتى تُرسل. إن أخطأت في مبلغ فألغِ إيصاله بعد الإرسال وسجّل الصحيح.</p>
                    <ul className="mt-2 divide-y divide-gray-100 text-sm">
                        {waiting.map((s) => (
                            <li key={s.id} className="py-3 text-gray-700">
                                <Slip s={s} /> · <b className="text-gray-900">{s.student?.name}</b> · {formatMoney(s.amount)} ج.س · <bdi>{formatDateTime(s.at)}</bdi>
                                {s.failed && <span className="block text-amber-900">تعذر إرسالها بسبب خطأ في الخادم، وتُعاد المحاولة كل دقيقة.</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            <TakePayment online={online} slips={slips} />
            {taken.length > 0 && (
                <section className={card}>
                    <h2 className="font-bold text-gray-800">سُجّلت في آخر أسبوعين</h2>
                    <ul className="mt-2 divide-y divide-gray-100 text-sm">
                        {taken.map((s) => (
                            <li key={s.slip} className="py-3 text-gray-700">
                                <Slip s={s} /> · <b className="text-gray-900">{s.student?.name}</b> · {formatMoney(s.amount)} ج.س ·{' '}
                                {s.receipt ? <Link to={`/dashboard/receipts/${s.receipt.id}`} className="text-primary-700 underline">الإيصال رقم <bdi>{s.receipt.number}</bdi></Link>
                                    : <Link to="/dashboard/finance?tab=transfers" className="text-primary-700 underline">تحويل بانتظار التأكيد</Link>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
