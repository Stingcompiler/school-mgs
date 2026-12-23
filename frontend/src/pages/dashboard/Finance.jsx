import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { AlertTriangle } from 'lucide-react';
import { errorText, formatMoney } from '../../lib/format';
import LoadError from '../../components/common/LoadError';
import ExportButton from '../../components/common/ExportButton';
import ReceiptsTab from './finance/ReceiptsTab';
import ArrearsFamilies from './finance/ArrearsFamilies';
import ExamFeesTab from './finance/ExamFeesTab';
import CashTab from './finance/CashTab';
import TransfersTab, { asTransfers } from './finance/TransfersTab';
import { useAuth } from '../../context/AuthContext';

function Finance() {
    const { schoolName, stageLimited } = useAuth();
    const [byFamily, setByFamily] = useState(false);
    // In the address, so links open a tab and going back keeps it.
    const [query, setQuery] = useSearchParams();
    const tab = ['transfers', 'arrears', 'exam', ...(stageLimited ? [] : ['cash'])].find((t) => t === query.get('tab')) || 'receipts';
    const setTab = (name) => setQuery({ tab: name }, { replace: true });
    const [waiting, setWaiting] = useState(0);
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [arrears, setArrears] = useState(null);
    const [grades, setGrades] = useState([]);
    const [gradeId, setGradeId] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const retry = () => setAttempt((n) => n + 1);

    useEffect(() => {
        api.getGradeLevels(true).then(setGrades).catch(() => {});
        api.getPendingTransfers().then((list) => setWaiting(asTransfers(list).length)).catch(() => {}); // the tab itself reports a failure
        setError('');
        api.getAcademicYears().then((y) => {
            setYears(y);
            const current = y.find((x) => x.is_current) || y[0];
            setYearId(current ? String(current.id) : '');
            if (!current) setLoading(false);
        }).catch((err) => {
            setError(errorText(err, 'تعذر تحميل الأعوام الدراسية'));
            setLoading(false);
        });
    }, [attempt]);

    const arrearsFilters = { year: yearId, ...(gradeId ? { grade: gradeId } : {}) };

    useEffect(() => {
        // The receipts tab loads its own (by day, method and search).
        if (!yearId || tab !== 'arrears') return;
        setLoading(true);
        setError('');
        // "Nothing owed" is drawn only from data that loaded.
        api.getArrears(arrearsFilters).then(setArrears)
            .catch((err) => setError(errorText(err, 'تعذر تحميل المتأخرات')))
            .finally(() => setLoading(false));
    }, [tab, yearId, gradeId, attempt]);


    const tabClass = (name) =>
        `px-4 py-2 rounded-xl font-medium transition-colors ${tab === name ? 'bg-primary-700 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`;

    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">المالية</h1>
                    <Link to="/dashboard/offline-payments" className="text-sm text-primary-700 underline">الدفع دون اتصال</Link>
                </div>
                {/* Waiting transfers are listed for every year, so none is left behind; the box has no year. */}
                {tab !== 'transfers' && tab !== 'cash' && <select
                    value={yearId}
                    onChange={(e) => setYearId(e.target.value)}
                    aria-label="العام الدراسي"
                    className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white outline-none focus:border-primary-500"
                >
                    {years.map((y) => (
                        <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (الحالي)' : ''}</option>
                    ))}
                </select>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <button className={tabClass('receipts')} onClick={() => setTab('receipts')}>الإيصالات</button>
                <button className={tabClass('transfers')} onClick={() => setTab('transfers')}>بانتظار التأكيد{waiting > 0 && ` (${waiting})`}</button>
                <button className={tabClass('arrears')} onClick={() => setTab('arrears')}>المتأخرات</button>
                <button className={tabClass('exam')} onClick={() => setTab('exam')}>رسوم الامتحان</button>
                {!stageLimited && <button className={tabClass('cash')} onClick={() => setTab('cash')}>عدّ النقد</button>}
                {tab === 'arrears' && (
                    <select
                        value={gradeId}
                        onChange={(e) => setGradeId(e.target.value)}
                        aria-label="الصف"
                        className="mr-auto px-4 py-2 rounded-xl border border-gray-200 bg-white outline-none focus:border-primary-500"
                    >
                        <option value="">كل الصفوف</option>
                        {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                )}
            </div>

            {tab === 'cash' ? <CashTab /> : tab === 'transfers' ? <TransfersTab onCount={setWaiting} /> : tab === 'receipts' && yearId ? <ReceiptsTab yearId={yearId} /> : tab === 'exam' && yearId ? <ExamFeesTab yearId={yearId} grades={grades} /> : error ? <LoadError message={error} onRetry={retry} /> : (
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-hidden">
                {loading ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
                    </div>
                ) : !yearId ? (
                    <p className="text-center text-gray-600 py-16">لا يوجد عام دراسي. أنشئه من الإعدادات.</p>
                ) : (
                    <>
                        <div className="p-6 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                            <h2 className="font-bold text-gray-800 flex items-center gap-2">
                                <AlertTriangle className="w-5 h-5 text-red-500" />
                                الطلاب المدينون ({arrears?.rows.length || 0}){gradeId && grades.find((g) => String(g.id) === gradeId) ? ` · ${grades.find((g) => String(g.id) === gradeId).name}` : ''}
                            </h2>
                            <p className="text-sm text-gray-600">
                                المتبقي: <span className="font-bold text-red-600">{formatMoney(arrears?.totals.remaining)}</span>
                                {' · '}متأخر السداد: <span className="font-bold text-red-700">{formatMoney(arrears?.totals.overdue)}</span>
                            </p>
                            {arrears?.rows.length > 0 && (
                                <div className="flex gap-1 rounded-xl bg-gray-100 p-1 text-sm" role="group" aria-label="طريقة العرض">
                                    {[[false, 'حسب الطالب'], [true, `حسب الأسرة (${arrears.families.length})`]].map(([value, label]) => (
                                        <button key={label} type="button" aria-pressed={byFamily === value} onClick={() => setByFamily(value)}
                                            className={`rounded-lg px-3 py-1 font-medium ${byFamily === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-700'}`}>{label}</button>
                                    ))}
                                </div>
                            )}
                            {arrears?.rows.length > 0 && <ExportButton load={() => api.download('/reports/arrears/', arrearsFilters)} />}
                        </div>
                        {arrears?.rows.length > 0 && byFamily ? (
                            <ArrearsFamilies families={arrears.families} schoolName={schoolName} year={arrears.year} onHeld={() => setTab('transfers')} />
                        ) : !arrears?.rows.length ? (
                            <p className="text-center text-gray-600 py-16">{gradeId ? 'لا توجد مبالغ مستحقة على هذا الصف' : 'لا توجد مبالغ مستحقة في هذا العام'}</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-gray-50 border-b border-gray-100">
                                        <tr>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">الطالب</th>
                                            <th className="hidden md:table-cell px-4 py-3 text-right text-sm font-medium text-gray-600">الصف</th>
                                            <th className="hidden md:table-cell px-4 py-3 text-right text-sm font-medium text-gray-600">هاتف ولي الأمر</th>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">المتبقي</th>
                                            <th className="px-4 py-3 text-right text-sm font-medium text-gray-600">منه متأخر</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {arrears.rows.map((row) => (
                                            <tr key={row.enrollment_id} className="hover:bg-gray-50">
                                                <td className="px-4 py-3">
                                                    <Link to={`/dashboard/students/${row.student_id}`} className="font-medium text-gray-800 hover:text-primary-700">{row.student_name}</Link>
                                                    <p className="text-xs text-gray-600">{row.student_code} · {row.status_display}<span className="md:hidden"> · {row.class_name}</span></p>
                                                    {/* On a phone the phone column is hidden: keep the number one tap away. */}
                                                    <a href={`tel:${row.parent_phone}`} className="md:hidden text-xs text-primary-700 underline"><bdi dir="ltr">{row.parent_phone}</bdi></a>
                                                </td>
                                                <td className="hidden md:table-cell px-4 py-3 text-sm text-gray-600">{row.class_name}</td>
                                                <td className="hidden md:table-cell px-4 py-3 text-sm text-gray-600 font-mono" dir="ltr">{row.parent_phone}</td>
                                                <td className="px-4 py-3 font-bold text-red-600">
                                                    {formatMoney(row.remaining)}
                                                    {Number(row.waiting) > 0 && <p className="text-xs font-normal text-amber-900">منه بانتظار التأكيد {formatMoney(row.waiting)}</p>}
                                                </td>
                                                <td className={`px-4 py-3 font-medium ${Number(row.overdue) > 0 ? 'text-red-700' : 'text-gray-600'}`}>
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
            )}
        </div>
    );
}

export default Finance;
