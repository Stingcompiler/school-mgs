import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { MessageCircle, Printer } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { amountInWords } from '../../lib/amountWords';
import { errorText, formatDate, formatMoney } from '../../lib/format';
import { whatsappLink } from '../../lib/schoolThemes';

/** The receipts of one sum paid for several brothers and sisters, on one printed page. */
export default function FamilyReceipt() {
    const { schoolName } = useAuth();
    const { key } = useParams();
    const { state } = useLocation();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const load = () => {
        setData(null);
        setError('');
        api.getFamilyReceipts(key).then(setData).catch((err) => setError(errorText(err, 'تعذر تحميل الإيصالات')));
    };
    useEffect(load, [key]);

    if (error) return <LoadError message={error} onRetry={load} />;
    if (!data) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;

    const { receipts, total, hidden } = data;
    const first = receipts[0];
    const contact = first.school_contact || {};
    const live = receipts.filter((r) => !r.voided_at);
    const how = <>{first.method_display}{first.reference && <> (<bdi>{first.reference}</bdi>)</>}</>;
    const wa = live.length > 0 && whatsappLink(first.parent_phone);
    const text = [
        `إيصال ${schoolName}`,
        ...live.map((r) => `إيصال رقم ${r.number}: ${r.student_name}، ${formatMoney(r.amount)} ج.س، والمتبقي لعام ${r.academic_year_name}: ${formatMoney(r.remaining_amount)} ج.س`),
        `المجموع: ${formatMoney(total)} ج.س — ${first.method_display}${first.reference ? ` ${first.reference}` : ''}`,
        `التاريخ: ${formatDate(first.paid_at)}`,
    ].join('\n');

    return (
        <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
                {wa && (
                    <a href={`${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-green-800 font-medium ring-1 ring-green-300">
                        <MessageCircle className="w-4 h-4" aria-hidden /> إرسال لولي الأمر
                    </a>
                )}
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium">
                    <Printer className="w-4 h-4" aria-hidden /> طباعة
                </button>
            </div>
            {state?.alreadyRecorded && <p role="status" className="p-4 rounded-xl bg-amber-50 text-amber-900 text-sm print:hidden">سُجّل هذا المبلغ في المحاولة السابقة قبل انقطاع الاتصال. هذه إيصالاته، ولم يُسجَّل مرة ثانية.</p>}
            {state?.unlockedNames?.length > 0 && <p className="p-4 rounded-xl bg-green-50 text-green-800 text-sm print:hidden">القسط الأول مسدد بالكامل، فيُسلَّم الزي والكتب إلى: {state.unlockedNames.join('، ')}.</p>}
            {hidden > 0 && <p className="p-4 rounded-xl bg-amber-50 text-amber-900 text-sm">يشمل هذا المبلغ إخوة في مرحلة أخرى لا تظهر لك إيصالاتهم، فالمجموع هنا ليس المبلغ كله.</p>}

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-8 print:shadow-none print:border print:border-gray-800">
                <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
                    <h1 className="text-xl font-bold">{schoolName}</h1>
                    {(contact.phone || contact.address) && <p className="text-sm text-gray-700 print:text-black">{contact.address}{contact.address && contact.phone && ' · '}{contact.phone && <bdi dir="ltr">{contact.phone}</bdi>}</p>}
                    <h2 className="text-lg font-bold mt-1">إيصال استلام مبلغ عن عدة أبناء</h2>
                    <p className="mt-1 text-sm text-gray-700 print:text-black"><bdi>{formatDate(first.paid_at)}</bdi> · {how}</p>
                </div>
                <ul className="divide-y divide-gray-200">
                    {receipts.map((r) => (
                        <li key={r.id} className="py-3">
                            <div className="flex items-baseline justify-between gap-3">
                                <b className="min-w-0 text-gray-900">{r.student_name}</b>
                                <b className={`shrink-0 text-gray-900 ${r.voided_at ? 'line-through' : ''}`}>{formatMoney(r.amount)} ج.س</b>
                            </div>
                            <p className="text-sm text-gray-700 print:text-black">إيصال رقم <Link to={`/dashboard/receipts/${r.id}`} className="font-bold text-primary-700 underline print:text-black print:no-underline"><bdi>{r.number}</bdi></Link> · {r.grade_level_name} · <bdi>{r.academic_year_name}</bdi></p>
                            {r.voided_at ? <p className="text-sm text-red-700">ملغى: {r.void_reason}</p> : <>
                                <p className="text-sm text-gray-700 print:text-black">سُدد عن: {r.allocations.map((a) => `${a.description} ${formatMoney(a.amount)}`).join('، ')}</p>
                                <p className="text-sm text-gray-700 print:text-black">المتبقي لهذا العام: {formatMoney(r.remaining_amount)} ج.س</p>
                            </>}
                        </li>
                    ))}
                </ul>
                <div className="border-t-2 border-gray-800 pt-3">
                    <p className="flex justify-between gap-3 text-lg font-bold text-gray-900"><span>المجموع</span><span>{formatMoney(total)} ج.س</span></p>
                    {Number(total) > 0 && <p className="text-sm text-gray-800 print:text-black">{amountInWords(total)}</p>}
                </div>
                <div className="flex justify-between mt-10 text-sm text-gray-600 print:text-black">
                    <p>المستلم: {first.received_by || '-'}</p><p>التوقيع: ..................</p>
                </div>
            </div>
        </div>
    );
}
