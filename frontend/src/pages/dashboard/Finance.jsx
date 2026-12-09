import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { FileText, AlertTriangle, Printer } from 'lucide-react';
import { formatDate, formatMoney } from '../../lib/format';

function Finance() {
    const [tab, setTab] = useState('receipts');
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [receipts, setReceipts] = useState([]);
    const [arrears, setArrears] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        api.getAcademicYears().then((y) => {
            setYears(y);
            const current = y.find((x) => x.is_current) || y[0];
            setYearId(current ? String(current.id) : '');
            if (!current) setLoading(false);
        }).catch(() => {
            setError('تعذر تحميل الأعوام الدراسية');
            setLoading(false);
        });
    }, []);

    useEffect(() => {
        if (!yearId) return;
        setLoading(true);
        setError('');
        const load = tab === 'receipts'
            ? api.getReceipts({ year: yearId }).then(setReceipts)
            : api.getArrears({ year: yearId }).then(setArrears);
        load.catch(() => setError('تعذر تحميل البيانات')).finally(() => setLoading(false));
    }, [tab, yearId]);

    const collected = receipts.reduce((sum, r) => sum + Number(r.amount), 0);

    const tabClass = (name) =>
        `px-4 py-2 rounded-xl font-medium transition-colors ${tab === name ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`;

    return (
        <div className="space-y-6 animate-fadeIn">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">المالية</h1>
                    <p className="text-gray-500">الإيصالات والمتأخرات حسب العام الدراسي</p>
                </div>
                <select
                    value={yearId}
                    onChange={(e) => setYearId(e.target.value)}
                    aria-label="العام الدراسي"
                    className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white outline-none focus:border-primary-500"
                >
                    {years.map((y) => (
                        <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (الحالي)' : ''}</option>
                    ))}
                </select>
            </div>

            <div className="flex gap-2">
                <button className={tabClass('receipts')} onClick={() => setTab('receipts')}>الإيصالات</button>
                <button className={tabClass('arrears')} onClick={() => setTab('arrears')}>المتأخرات</button>
            </div>

            {error && <div className="p-4 rounded-xl bg-red-50 text-red-600">{error}</div>}

            <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
                {loading ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
                    </div>
                ) : !yearId ? (
                    <p className="text-center text-gray-500 py-16">لا يوجد عام دراسي. أنشئه من الإعدادات.</p>
                ) : tab === 'receipts' ? (
                    <>
                        <div className="p-6 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                            <h2 className="font-bold text-gray-800 flex items-center gap-2">
                                <FileText className="w-5 h-5 text-amber-600" />
                                الإيصالات ({receipts.length})
                            </h2>
                            <p className="text-sm text-gray-600">المجموع: <span className="font-bold text-primary-700">{formatMoney(collected)} ج.س</span></p>
                        </div>
                        {receipts.length === 0 ? (
                            <p className="text-center text-gray-500 py-16">لا توجد إيصالات في هذا العام</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-gray-50 border-b border-gray-100">
                                        <tr>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-500">الطالب</th>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-500">مبلغ الدفعة</th>
                                            <th className="hidden md:table-cell px-4 py-3 text-right text-sm font-medium text-gray-500">الطريقة</th>
                                            <th className="hidden lg:table-cell px-4 py-3 text-right text-sm font-medium text-gray-500">المتبقي بعدها</th>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-500">التاريخ</th>
                                            <th className="px-4 py-3"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {receipts.map((r) => (
                                            <tr key={r.id} className="hover:bg-gray-50">
                                                <td className="px-4 py-3">
                                                    <Link to={`/dashboard/students/${r.student}`} className="font-medium text-gray-800 hover:text-primary-600">{r.student_name}</Link>
                                                    <p className="text-xs text-gray-500 font-mono">{r.student_code}</p>
                                                </td>
                                                <td className="px-4 py-3 font-bold text-primary-600">{formatMoney(r.amount)}</td>
                                                <td className="hidden md:table-cell px-4 py-3 text-sm text-gray-600">
                                                    {r.method_display}{r.reference ? ` · ${r.reference}` : ''}
                                                </td>
                                                <td className="hidden lg:table-cell px-4 py-3 text-sm text-gray-600">{formatMoney(r.remaining_amount)}</td>
                                                <td className="px-4 py-3 text-sm text-gray-500">{formatDate(r.paid_at)}</td>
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
                ) : (
                    <>
                        <div className="p-6 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                            <h2 className="font-bold text-gray-800 flex items-center gap-2">
                                <AlertTriangle className="w-5 h-5 text-red-500" />
                                الطلاب المدينون ({arrears?.rows.length || 0})
                            </h2>
                            <p className="text-sm text-gray-600">
                                المتبقي: <span className="font-bold text-red-600">{formatMoney(arrears?.totals.remaining)}</span>
                                {' · '}متأخر السداد: <span className="font-bold text-red-700">{formatMoney(arrears?.totals.overdue)}</span>
                            </p>
                        </div>
                        {!arrears?.rows.length ? (
                            <p className="text-center text-gray-500 py-16">لا توجد مبالغ مستحقة في هذا العام ✓</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-gray-50 border-b border-gray-100">
                                        <tr>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-500">الطالب</th>
                                            <th className="hidden md:table-cell px-4 py-3 text-right text-sm font-medium text-gray-500">الصف</th>
                                            <th className="hidden md:table-cell px-4 py-3 text-right text-sm font-medium text-gray-500">هاتف ولي الأمر</th>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-500">المتبقي</th>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-500">منه متأخر</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {arrears.rows.map((row) => (
                                            <tr key={row.enrollment_id} className="hover:bg-gray-50">
                                                <td className="px-4 py-3">
                                                    <Link to={`/dashboard/students/${row.student_id}`} className="font-medium text-gray-800 hover:text-primary-600">{row.student_name}</Link>
                                                    <p className="text-xs text-gray-500">{row.student_code} · {row.status_display}</p>
                                                </td>
                                                <td className="hidden md:table-cell px-4 py-3 text-sm text-gray-600">{row.grade_level_name}</td>
                                                <td className="hidden md:table-cell px-4 py-3 text-sm text-gray-600 font-mono" dir="ltr">{row.parent_phone}</td>
                                                <td className="px-4 py-3 font-bold text-red-600">{formatMoney(row.remaining)}</td>
                                                <td className={`px-4 py-3 font-medium ${Number(row.overdue) > 0 ? 'text-red-700' : 'text-gray-400'}`}>
                                                    {Number(row.overdue) > 0 ? formatMoney(row.overdue) : '-'}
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
        </div>
    );
}

export default Finance;
