import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatMoney } from '../../lib/format';

/** A single receipt, laid out for printing. */
function ReceiptView() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const location = useLocation();
    const [receipt, setReceipt] = useState(null);
    const [error, setError] = useState('');

    useEffect(() => {
        api.getReceipt(id).then(setReceipt).catch(() => setError('تعذر تحميل الإيصال'));
    }, [id]);

    if (error) return <p className="text-center text-red-600 py-16">{error}</p>;
    if (!receipt) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    const Row = ({ label, value, strong }) => (
        <div className="flex justify-between py-2 border-b border-gray-100 print:border-gray-300">
            <span className="text-gray-500 print:text-black">{label}</span>
            <span className={strong ? 'font-bold text-gray-900' : 'font-medium text-gray-800'}>{value}</span>
        </div>
    );

    return (
        <div className="max-w-xl mx-auto space-y-4 animate-fadeIn">
            <div className="flex items-center justify-between print:hidden">
                <Link to={`/dashboard/students/${receipt.student}`} className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800">
                    <ArrowRight className="w-5 h-5" /> ملف الطالب
                </Link>
                <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl gradient-primary text-white font-medium">
                    <Printer className="w-4 h-4" /> طباعة الإيصال
                </button>
            </div>

            {location.state?.unlocked && (
                <div className="p-4 rounded-xl bg-green-50 border border-green-100 text-green-700 font-medium print:hidden">
                    🎉 القسط الأول مسدد بالكامل: يُسلَّم الزي والكتب للطالب.
                </div>
            )}

            <div className="bg-white rounded-2xl p-8 shadow-lg print:shadow-none print:border print:border-gray-800">
                <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
                    <h1 className="text-xl font-bold">{schoolName}</h1>
                    <h2 className="text-lg font-bold mt-1">إيصال استلام مبلغ</h2>
                    <p className="font-mono text-xs text-gray-500 mt-2 break-all">رقم الإيصال: {receipt.receipt_number}</p>
                </div>

                <Row label="اسم الطالب" value={receipt.student_name} />
                <Row label="كود الطالب" value={receipt.student_code} />
                <Row label="العام الدراسي / الصف" value={`${receipt.academic_year_name} — ${receipt.grade_level_name}`} />
                <Row label="تاريخ الدفع" value={formatDate(receipt.paid_at)} />
                <Row label="طريقة الدفع" value={receipt.method_display + (receipt.reference ? ` (${receipt.reference})` : '')} />

                <div className="my-4 p-4 rounded-xl bg-primary-50 text-center print:bg-transparent print:border print:border-gray-400">
                    <p className="text-sm text-primary-700 print:text-black">مبلغ هذه الدفعة</p>
                    <p className="text-3xl font-bold text-primary-700 print:text-black">{formatMoney(receipt.amount)} ج.س</p>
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
