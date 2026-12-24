import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { errorText } from '../../lib/format';
import LoadError from '../../components/common/LoadError';
import SectionNav from '../../components/dashboard/SectionNav';
import ReceiptsTab from './finance/ReceiptsTab';
import ArrearsTab from './finance/ArrearsTab';
import ExamFeesTab from './finance/ExamFeesTab';
import CashTab from './finance/CashTab';
import TransfersTab, { asTransfers } from './finance/TransfersTab';
import { useAuth } from '../../context/AuthContext';

function Finance() {
    const { stageLimited } = useAuth();
    // In the address, so links open a tab and going back keeps it.
    const [query, setQuery] = useSearchParams();
    const tab = ['transfers', 'arrears', 'exam', ...(stageLimited ? [] : ['cash'])].find((t) => t === query.get('tab')) || 'receipts';
    const setTab = (name) => setQuery({ tab: name }, { replace: true });
    const [waiting, setWaiting] = useState(0);
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [grades, setGrades] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const retry = () => setAttempt((n) => n + 1);

    useEffect(() => {
        api.getGradeLevels(true).then(setGrades).catch(() => {});
        api.getPendingTransfers().then((list) => setWaiting(asTransfers(list).length)).catch(() => {}); // the tab itself reports a failure
        setError('');
        setLoading(true);
        api.getAcademicYears().then((y) => {
            setYears(y);
            const current = y.find((x) => x.is_current) || y[0];
            setYearId(current ? String(current.id) : '');
            setLoading(false);
        }).catch((err) => {
            setError(errorText(err, 'تعذر تحميل الأعوام الدراسية'));
            setLoading(false);
        });
    }, [attempt]);

    const tabs = [
        { key: 'receipts', label: 'الإيصالات' },
        { key: 'transfers', label: `بانتظار التأكيد${waiting > 0 ? ` (${waiting})` : ''}` },
        { key: 'arrears', label: 'المتأخرات' },
        { key: 'exam', label: 'رسوم الامتحان' },
        ...(stageLimited ? [] : [{ key: 'cash', label: 'عدّ النقد' }]),
    ];

    return (
        <div className="space-y-6">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">المالية</h1>
                    <Link to="/dashboard/offline-payments" className="text-sm text-primary-700 underline">الدفع دون اتصال</Link>
                </div>
                {/* Waiting transfers are listed for every year, so none is left behind; the box has no year. */}
                {tab !== 'transfers' && tab !== 'cash' && <select
                    value={yearId}
                    onChange={(e) => setYearId(e.target.value)}
                    aria-label="العام الدراسي"
                    className="min-w-0 px-3 sm:px-4 py-2.5 rounded-xl border border-gray-200 bg-white outline-none focus:border-primary-500"
                >
                    {years.map((y) => (
                        <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (الحالي)' : ''}</option>
                    ))}
                </select>}
            </div>

            <SectionNav label="أقسام المالية" tabs={tabs} value={tab} onChange={setTab} />

            {waiting > 0 && tab !== 'transfers' && (
                <button type="button" onClick={() => setTab('transfers')} className="sm:hidden text-sm font-bold text-primary-700 underline">
                    تحويلات بانتظار التأكيد: {waiting}
                </button>
            )}

            {tab === 'cash' ? <CashTab />
                : tab === 'transfers' ? <TransfersTab onCount={setWaiting} />
                    : error ? <LoadError message={error} onRetry={retry} />
                        : !loading && !yearId ? <p className="text-center text-gray-600 py-16">لا يوجد عام دراسي. أنشئه من الإعدادات.</p>
                            : !yearId ? (
                                <div role="status" aria-label="جارٍ التحميل" className="flex items-center justify-center h-64">
                                    <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
                                </div>
                            )
                                : tab === 'arrears' ? <ArrearsTab yearId={yearId} grades={grades} onHeld={() => setTab('transfers')} />
                                    : tab === 'exam' ? <ExamFeesTab yearId={yearId} grades={grades} />
                                        : <ReceiptsTab yearId={yearId} />}
        </div>
    );
}

export default Finance;
