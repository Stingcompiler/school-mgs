import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowRight, Ban, MessageCircle, Printer } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate, formatMoney } from '../../lib/format';
import { amountInWords } from '../../lib/amountWords';
import { whatsappLink } from '../../lib/schoolThemes';

/** A single receipt, laid out for printing. */
function ReceiptView() {
    const { schoolName, hasRole } = useAuth();
    const { id } = useParams();
    const location = useLocation();
    const [receipt, setReceipt] = useState(null);
    const [error, setError] = useState('');
    const [voidError, setVoidError] = useState('');
    const [voiding, setVoiding] = useState(false);
    const [asking, setAsking] = useState(false);

    // The receipt keeps its number; voiding marks it and reopens what it paid.
    const voidReceipt = async (reason) => {
        setVoiding(true);
        setVoidError('');
        try {
            const res = await api.voidPayment(receipt.payment, reason);
            setReceipt(res.receipt);
            setAsking(false);
        } catch (err) {
            setVoidError(errorText(err, 'تعذر إلغاء الإيصال'));
        } finally {
            setVoiding(false);
        }
    };

    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        setError('');
        api.getReceipt(id).then(setReceipt).catch((err) => setError(errorText(err, 'تعذر تحميل الإيصال')));
    }, [id, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
    if (!receipt) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    const Row = ({ label, value, strong }) => (
        <div className="flex justify-between py-2 border-b border-gray-100 print:border-gray-300">
            <span className="text-gray-600 print:text-black">{label}</span>
            <span className={strong ? 'font-bold text-gray-900' : 'font-medium text-gray-800'}>{value}</span>
        </div>
    );

    // A paper receipt entered on a later day shows both dates.
    const enteredLater = formatDate(receipt.created_at) !== formatDate(receipt.paid_at);
    // Many counters have no printer, and families keep receipts on WhatsApp.
    const contact = receipt.school_contact || {};
    const waBase = !receipt.voided_at && whatsappLink(receipt.parent_phone);
    const waText = [
        `إيصال رقم ${receipt.number} — ${schoolName}`,
        `الطالب: ${receipt.student_name} (${receipt.student_code})`,
        `المبلغ: ${formatMoney(receipt.amount)} ج.س — ${receipt.method_display}${receipt.reference ? ` ${receipt.reference}` : ''}`,
        `التاريخ: ${formatDate(receipt.paid_at)}`,
        `المتبقي لعام ${receipt.academic_year_name}: ${formatMoney(receipt.remaining_amount)} ج.س`,
        contact.portal_path && `يظهر الإيصال في بوابة أولياء الأمور: ${window.location.origin}${contact.portal_path}`,
    ].filter(Boolean).join('\n');

    return (
        <div className="max-w-xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                <Link to={`/dashboard/students/${receipt.student}`} className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800">
                    <ArrowRight className="w-5 h-5" /> ملف الطالب
                </Link>
                <div className="flex flex-wrap gap-2">
                    {receipt.family && (
                        <Link to={`/dashboard/receipts/family/${receipt.family}`} className="inline-flex items-center px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium">إيصال الإخوة معاً</Link>
                    )}
                    {hasRole('admin') && !receipt.voided_at && (
                        <button data-write onClick={() => { setVoidError(''); setAsking(true); }} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-50 text-red-700 font-medium">
                            <Ban className="w-4 h-4" /> إلغاء الإيصال
                        </button>
                    )}
                    {waBase && (
                        <a href={`${waBase}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-green-800 font-medium ring-1 ring-green-300">
                            <MessageCircle className="w-4 h-4" aria-hidden /> إرسال لولي الأمر
                        </a>
                    )}
                    <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium">
                        <Printer className="w-4 h-4" /> طباعة الإيصال
                    </button>
                </div>
            </div>

            <ConfirmDialog
                isOpen={asking}
                onClose={() => setAsking(false)}
                onConfirm={voidReceipt}
                busy={voiding}
                error={voidError}
                isDestructive
                title={`إلغاء الإيصال رقم ${receipt.number}`}
                message={`${receipt.student_name} · ${formatMoney(receipt.amount)} ج.س. يبقى الإيصال برقمه في السجل مختوماً «ملغى»، ويعود المبلغ مستحقاً على الطالب.`}
                reasonLabel="سبب الإلغاء (يُحفظ في السجل ويظهر على الإيصال)"
                confirmLabel={`إلغاء الإيصال رقم ${receipt.number}`}
            />

            {receipt.voided_at && (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
                    <p className="font-bold">إيصال ملغى</p>
                    <p className="mt-1">ألغاه {receipt.voided_by || '-'} بتاريخ {formatDate(receipt.voided_at)}. السبب: {receipt.void_reason}</p>
                    <p className="mt-1 text-red-700 print:hidden">لا يُحتسب المبلغ ضمن المحصّل، وعادت المطالبات التي سددها مستحقة على الطالب.</p>
                </div>
            )}

            {location.state?.alreadyRecorded && (
                <div role="status" className="p-4 rounded-xl bg-amber-50 text-amber-900 text-sm print:hidden">
                    هذه الدفعة سُجّلت في المحاولة السابقة قبل انقطاع الاتصال. هذا إيصالها، ولم تُسجَّل مرة ثانية.
                </div>
            )}

            {location.state?.unlocked && (
                <div className="p-4 rounded-xl bg-green-50 border border-green-100 text-green-700 font-medium print:hidden">
                    القسط الأول مسدد بالكامل: يُسلَّم الزي والكتب للطالب.
                </div>
            )}

            <div className="relative overflow-hidden bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-8 print:shadow-none print:border print:border-gray-800">
                {receipt.voided_at && (
                    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="-rotate-12 border-4 border-red-500/60 text-red-500/60 text-6xl font-extrabold px-8 py-2 rounded-2xl">ملغى</span>
                    </div>
                )}
                <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
                    <h1 className="text-xl font-bold">{schoolName}</h1>
                    {(contact.phone || contact.address) && (
                        <p className="text-sm text-gray-700 print:text-black">
                            {contact.address}{contact.address && contact.phone && ' · '}{contact.phone && <bdi dir="ltr">{contact.phone}</bdi>}
                        </p>
                    )}
                    <h2 className="text-lg font-bold mt-1">إيصال استلام مبلغ</h2>
                    <p className="text-sm text-gray-600 mt-2 print:text-black">رقم الإيصال: <bdi className="font-bold text-gray-900" dir="ltr">{receipt.number}</bdi></p>
                </div>

                <Row label="اسم الطالب" value={receipt.student_name} />
                <Row label="كود الطالب" value={receipt.student_code} />
                <Row label="العام الدراسي / الصف" value={`${receipt.academic_year_name} — ${receipt.grade_level_name}`} />
                <Row label="تاريخ الدفع" value={formatDate(receipt.paid_at)} />
                {enteredLater && <Row label="تاريخ الإدخال في النظام" value={formatDate(receipt.created_at)} />}
                {receipt.slip && <Row label="بدلاً من السند المؤقت رقم" value={<bdi dir="ltr">{receipt.slip}</bdi>} />}
                <Row label="طريقة الدفع" value={receipt.method_display + (receipt.reference ? ` (${receipt.reference})` : '')} />

                <div className="my-4 p-4 rounded-xl bg-primary-50 text-center print:bg-transparent print:border print:border-gray-400">
                    <p className="text-sm text-primary-700 print:text-black">مبلغ هذه الدفعة</p>
                    <p className="text-3xl font-bold text-primary-700 print:text-black">{formatMoney(receipt.amount)} ج.س</p>
                    <p className="mt-1 text-sm font-medium text-gray-800 print:text-black">{amountInWords(receipt.amount)}</p>
                </div>

                {receipt.allocations?.length > 0 && (
                    <div className="mb-4">
                        <p className="text-sm font-bold text-gray-700 mb-1">سُدد عن:</p>
                        {receipt.allocations.map((a, i) => (
                            <div key={i} className="flex justify-between text-sm py-1">
                                <span>{a.description}</span>
                                <span>{formatMoney(a.amount)}</span>
                            </div>
                        ))}
                    </div>
                )}

                <Row label="إجمالي المدفوع لهذا العام" value={`${formatMoney(receipt.total_paid)} ج.س`} />
                <Row label="المتبقي لهذا العام" value={`${formatMoney(receipt.remaining_amount)} ج.س`} strong />

                <div className="flex justify-between mt-10 text-sm text-gray-600 print:text-black">
                    <p>المستلم: {receipt.received_by || '-'}</p>
                    <p>التوقيع: ..................</p>
                </div>
            </div>
        </div>
    );
}

export default ReceiptView;
