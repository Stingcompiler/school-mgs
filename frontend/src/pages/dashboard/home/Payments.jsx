import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { STUDENTS, countOf, formatDate, formatMoney } from '../../../lib/format';

/** The year's last payments, each opening its receipt. */
export function RecentPayments({ finance }) {
    return (
        <div className="bg-white rounded-2xl p-4 sm:p-6 ring-1 ring-gray-200">
            <h2 className="font-bold text-gray-800 mb-4">آخر المدفوعات</h2>
            {finance.recent_payments.length > 0 ? (
                <div className="divide-y divide-gray-200">
                    {finance.recent_payments.map((payment) => (
                        <Link
                            key={payment.id}
                            to={payment.receipt_id ? `/dashboard/receipts/${payment.receipt_id}` : `/dashboard/students/${payment.student_id}`}
                            className="flex items-center justify-between py-3 gap-4 hover:bg-gray-50"
                        >
                            <div>
                                <p className="font-medium text-gray-800">{payment.student_name}</p>
                                <p className="text-sm text-gray-600">
                                    {payment.method_display} · {formatDate(payment.paid_at)}
                                </p>
                                {payment.receipt_id && <p className="mt-1 text-sm text-primary-700 underline">رقم الإيصال: <bdi dir="ltr">{payment.receipt_no}</bdi></p>}
                            </div>
                            <p className="font-bold text-gray-900 whitespace-nowrap">{formatMoney(payment.amount)} ج.س</p>
                        </Link>
                    ))}
                </div>
            ) : (
                <div className="text-center py-8 text-gray-600">لم تُسجّل دفعات لهذا العام بعد</div>
            )}
        </div>
    );
}

/**
 * Who owes the most this year (overdue first, as the arrears report sorts it),
 * so the accountant can call the family or take the payment.
 */
export function TopArrears({ yearId }) {
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState(false);
    const load = () => {
        setFailed(false);
        api.getArrears(yearId ? { year: yearId } : {}).then(setData).catch(() => setFailed(true));
    };
    useEffect(load, [yearId]);
    if (failed) return <LoadError message="تعذر تحميل المتأخرات" onRetry={load} />;
    if (!data) return null;
    const rows = data.rows.slice(0, 5);
    return (
        <div className="bg-white rounded-2xl p-4 sm:p-6 ring-1 ring-gray-200">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                <h2 className="font-bold text-gray-800">أعلى المتأخرات</h2>
                {data.rows.length > 0 && (
                    <span className="text-sm text-gray-600">
                        {countOf(data.rows.length, STUDENTS)} · متأخر <span className="font-bold text-red-700">{formatMoney(data.totals.overdue)} ج.س</span>
                    </span>
                )}
            </div>
            {rows.length === 0 ? (
                <p className="py-6 text-center text-gray-600">لا توجد مبالغ متبقية على الطلاب لهذا العام.</p>
            ) : (
                <div className="divide-y divide-gray-200">
                    {rows.map((r) => (
                        <Link key={r.enrollment_id} to={`/dashboard/students/${r.student_id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-gray-50">
                            <div className="min-w-0">
                                <p className="font-medium text-gray-800">{r.student_name}</p>
                                <p className="text-sm text-gray-600">{r.grade_level_name} · <bdi dir="ltr">{r.parent_phone}</bdi></p>
                            </div>
                            <div className="text-left whitespace-nowrap">
                                <p className="font-bold text-gray-900">{formatMoney(r.remaining)} ج.س</p>
                                {Number(r.overdue) > 0 && <p className="text-sm text-red-700">متأخر {formatMoney(r.overdue)}</p>}
                            </div>
                        </Link>
                    ))}
                </div>
            )}
            <Link to="/dashboard/finance?tab=arrears" className="inline-flex pt-3 text-sm font-bold text-primary-700 underline">تقرير المتأخرات كاملاً</Link>
        </div>
    );
}
