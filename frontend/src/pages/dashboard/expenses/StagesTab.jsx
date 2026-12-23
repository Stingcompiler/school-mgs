/** Spending per stage. */
import { useEffect, useState } from 'react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { errorText, formatMoney } from '../../../lib/format';
import { btn, Card } from './ui';

// ------------------------------------------------------------------- page

// ------------------------------------------------------------ by stage

export function StagesTab() {
    const { isOwner } = useAuth();
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [data, setData] = useState(null);
    const [yearsError, setYearsError] = useState('');
    const [dataError, setDataError] = useState('');
    const [attempt, setAttempt] = useState(0);

    const loadYears = () => {
        setYearsError('');
        api.getAcademicYears().then((y) => {
            setYears(y);
            const current = y.find((x) => x.is_current) || y[0];
            if (current) setYearId(String(current.id));
        }).catch((err) => setYearsError(errorText(err, 'تعذر تحميل الأعوام الدراسية')));
    };
    useEffect(loadYears, []);
    useEffect(() => {
        if (!yearId) return;
        setData(null);
        setDataError('');
        api.getStageReport({ year: yearId }).then(setData).catch((err) => setDataError(errorText(err, 'تعذر تحميل التقرير')));
    }, [yearId, attempt]);

    const cols = [
        ['students', 'الطلاب'], ['billed', 'المستحق'], ['collected', 'المحصّل'], ['outstanding', 'المتبقي'],
        ['expenses', 'المصروفات'], ['salaries', 'الرواتب'], ['advances', 'السلف'], ['net', 'الصافي'],
    ];
    const cell = (row, key) => {
        if (row[key] === undefined) return <span className="text-gray-300">—</span>;
        if (key === 'students') return row[key];
        return <span dir="ltr" className={key === 'net' && Number(row[key]) < 0 ? 'text-red-600' : ''}>{formatMoney(row[key])}</span>;
    };
    const general = data?.general;

    if (yearsError) return <LoadError message={yearsError} onRetry={loadYears} />;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <select value={yearId} onChange={(e) => setYearId(e.target.value)} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
                <button onClick={() => window.print()} className={`${btn} bg-gray-100 text-gray-700 print:hidden`}>طباعة</button>
                <p className="text-xs text-gray-600 basis-full">
                    الرسوم عن طلاب العام الدراسي، والمصروفات والرواتب والسلف خلال مدته. ما سُجّل «عاماً للمدرسة» يظهر في سطر وحده ولا يُوزَّع على المراحل.
                </p>
            </div>
            {dataError ? <LoadError message={dataError} onRetry={() => setAttempt((n) => n + 1)} /> : !data ? (
                <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" /></div>
            ) : (
                <Card title={`حسب المرحلة · ${data.year}`}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-gray-600 border-b border-gray-100">
                                    <th className="text-right font-medium py-2">المرحلة</th>
                                    {cols.map(([k, l]) => <th key={k} className="text-right font-medium py-2">{l}</th>)}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {data.stages.map((r) => (
                                    <tr key={r.id}>
                                        <td className="py-2 font-medium">{r.name}</td>
                                        {cols.map(([k]) => <td key={k} className="py-2">{cell(r, k)}</td>)}
                                    </tr>
                                ))}
                                {general && (
                                    <tr className="text-gray-600">
                                        <td className="py-2 font-medium">عام للمدرسة</td>
                                        {cols.map(([k]) => <td key={k} className="py-2">{cell(general, k)}</td>)}
                                    </tr>
                                )}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-gray-200 font-bold text-gray-800">
                                    <td className="py-2">{general ? 'إجمالي المدرسة' : 'الإجمالي'}</td>
                                    {cols.map(([k]) => <td key={k} className="py-2">{cell(data.totals, k)}</td>)}
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    <p className="text-xs text-gray-600 mt-3">لا تدخل رسوم امتحان الشهادة في هذه الأرقام؛ تجدها في المالية.</p>
                    {isOwner && !general && (
                        <p className="text-xs text-gray-600 mt-3">هذا تقرير مرحلة واحدة. لإجمالي المدرسة اختر «كل المراحل» أعلى الصفحة.</p>
                    )}
                </Card>
            )}
        </div>
    );
}
