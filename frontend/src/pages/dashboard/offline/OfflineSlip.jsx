import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import useOffline from '../../../components/common/useOffline';
import { amountInWords } from '../../../lib/amountWords';
import { PAYMENT_METHODS, formatDate, formatMoney } from '../../../lib/format';

const Row = ({ label, value }) => (
    <div className="flex justify-between gap-4 py-2 border-b border-gray-100 print:border-gray-300">
        <span className="text-gray-600 print:text-black">{label}</span>
        <span className="font-medium text-gray-800 text-left">{value}</span>
    </div>
);

/** The paper a family takes when the money is received without a connection. It says itself that it is not a receipt. */
export default function OfflineSlip() {
    const { slip: number } = useParams();
    const { slips, taken } = useOffline();
    const s = slips.find((x) => x.slip === number) || taken.find((x) => x.slip === number);
    const back = (
        <Link to="/dashboard/offline-payments" className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800 print:hidden">
            <ArrowRight className="w-5 h-5" /> الدفع دون اتصال
        </Link>
    );
    if (!s) {
        return <div className="space-y-4">{back}<p className="text-gray-700">السند <bdi dir="ltr">{number}</bdi> ليس على هذا الجهاز. إن كان قد سُجّل فابحث برقمه في إيصالات المالية.</p></div>;
    }
    return (
        <div className="max-w-xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                {back}
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium">
                    <Printer className="w-4 h-4" aria-hidden /> طباعة السند
                </button>
            </div>
            <div role="status" className={`rounded-xl p-4 text-sm print:hidden ${s.sent_at ? 'bg-green-50 text-green-800' : s.error ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900'}`}>
                {s.sent_at ? (s.receipt ? <>سُجّلت هذه الدفعة. <Link to={`/dashboard/receipts/${s.receipt.id}`} className="font-bold underline">افتح الإيصال الرسمي رقم <bdi>{s.receipt.number}</bdi></Link></>
                    : <>سُجّل التحويل، وهو <Link to="/dashboard/finance?tab=transfers" className="font-bold underline">بانتظار التأكيد</Link>.</>)
                    : s.error ? <>لم يقبل الخادم هذه الدفعة: {s.error} <Link to="/dashboard/offline-payments" className="font-bold underline">راجعها</Link></>
                        : 'حُفظت على هذا الجهاز وتُرسل وحدها عند عودة الاتصال. اطبع السند، أو اكتب رقمه لولي الأمر إن لم تكن لديك طابعة.'}
            </div>
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-8 print:shadow-none print:border print:border-gray-800">
                <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
                    <h1 className="text-xl font-bold">{s.school}</h1>
                    <h2 className="text-lg font-bold mt-1">سند استلام مؤقت</h2>
                    <p className="text-sm text-gray-700 print:text-black">ليس إيصالاً رسمياً. يصدر الإيصال برقمه بعد عودة الاتصال.</p>
                    <p className="text-sm text-gray-600 mt-2 print:text-black">الرقم المؤقت: <bdi className="font-bold text-gray-900" dir="ltr">{s.slip}</bdi></p>
                </div>
                <Row label="اسم الطالب" value={s.student?.name} />
                <Row label="كود الطالب" value={s.student?.code} />
                <Row label="العام الدراسي / الصف" value={`${s.year} — ${s.grade}`} />
                <Row label="تاريخ الدفع" value={formatDate(s.paid_on)} />
                <Row label="طريقة الدفع" value={<>{PAYMENT_METHODS.find((m) => m.value === s.method)?.label}{s.reference && <> (<bdi dir="ltr">{s.reference}</bdi>)</>}</>} />
                <div className="my-4 p-4 rounded-xl bg-primary-50 text-center print:bg-transparent print:border print:border-gray-400">
                    <p className="text-sm text-primary-700 print:text-black">المبلغ</p>
                    <p className="text-3xl font-bold text-primary-700 print:text-black">{formatMoney(s.amount)} ج.س</p>
                    <p className="mt-1 text-sm font-medium text-gray-800 print:text-black">{amountInWords(s.amount)}</p>
                </div>
                {s.held && <p className="text-sm font-bold text-gray-800">لم تتأكد المدرسة بعد من وصول هذا التحويل إلى حسابها.</p>}
                <p className="mt-2 text-sm text-gray-700 print:text-black">احتفظ بهذا السند واستبدله بالإيصال الرسمي من المدرسة.</p>
                <div className="flex justify-between mt-10 text-sm text-gray-600 print:text-black">
                    <p>المستلم: {s.cashier || '-'}</p>
                    <p>التوقيع: ..................</p>
                </div>
            </div>
        </div>
    );
}
