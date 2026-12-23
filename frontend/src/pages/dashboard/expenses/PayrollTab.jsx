/** Monthly payroll runs. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { MONTHS, PAYROLL_STATUS_STYLES, errorText, formatMoney, monthLabel, smallInputClass } from '../../../lib/format';
import Arrears from '../payroll/Arrears';
import { btn, Card } from './ui';

// ---------------------------------------------------------------- payroll

export function PayrollTab({ notify }) {
    const now = new Date();
    const [runs, setRuns] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [period, setPeriod] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });

    const load = () => {
        setLoadError('');
        return api.getPayrollRuns().then(setRuns).catch((err) => setLoadError(errorText(err, 'تعذر تحميل الكشوف')));
    };
    useEffect(() => { load(); }, []);

    const create = async (e) => {
        e.preventDefault();
        try {
            await api.createPayrollRun(Number(period.year), Number(period.month));
            notify('success', 'أُنشئ كشف الرواتب من الموظفين النشطين');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الكشف'));
        }
    };

    return (
        <div className="space-y-6">
        <Arrears />
        <Card title="كشوف الرواتب">
            <form onSubmit={create} className="flex flex-wrap gap-3 items-end mb-4">
                <label className="text-sm text-gray-600">الشهر
                    <select value={period.month} onChange={(e) => setPeriod({ ...period, month: e.target.value })} className={smallInputClass}>
                        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                    </select>
                </label>
                <label className="text-sm text-gray-600">السنة
                    <input type="text" inputMode="numeric" min="2000" value={period.year} onChange={(e) => setPeriod({ ...period, year: e.target.value })} className={`${smallInputClass} w-28`} />
                </label>
                <button type="submit" className={`${btn} bg-primary-700 text-white`}><Plus className="w-4 h-4" /> كشف جديد</button>
            </form>
            {loadError ? <LoadError message={loadError} onRetry={load} /> : !runs ? null : runs.length === 0 ? <p className="text-center text-gray-600 py-8">لا توجد كشوف بعد.</p> : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-gray-600 border-b border-gray-100">
                                <th className="text-right font-medium py-2">الشهر</th>
                                <th className="text-right font-medium py-2">الموظفون</th>
                                <th className="text-right font-medium py-2">صافي الرواتب</th>
                                <th className="text-right font-medium py-2">الحالة</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {runs.map((r) => (
                                <tr key={r.id} className="hover:bg-gray-50">
                                    <td className="py-3">
                                        <Link to={`/dashboard/payroll/${r.id}`} className="font-medium text-primary-700 hover:underline">{monthLabel(r.year, r.month)}</Link>
                                    </td>
                                    <td className="py-3">{r.totals.employees}</td>
                                    <td className="py-3 font-medium">{formatMoney(r.totals.net)} ج.س</td>
                                    <td className="py-3">
                                        <span className={`px-3 py-1 rounded-full text-xs font-medium ${PAYROLL_STATUS_STYLES[r.status]}`}>{r.status_display}</span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </Card>
        </div>
    );
}
