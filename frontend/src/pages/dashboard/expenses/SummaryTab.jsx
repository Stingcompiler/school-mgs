/** Income against expenses for a period. */
import { useEffect, useState } from 'react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, formatMoney, monthLabel } from '../../../lib/format';
import { btn, Card } from './ui';

// ---------------------------------------------------------------- summary

export function SummaryTab() {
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
        api.getCashSummary({ year: yearId }).then(setData).catch((err) => setDataError(errorText(err, 'تعذر تحميل الملخص')));
    }, [yearId, attempt]);

    const t = data?.totals;
    const cards = t ? [
        { label: 'المحصّل من الرسوم', value: t.income, className: 'text-green-700' },
        { label: 'المصروفات', value: t.expenses, className: 'text-gray-800' },
        { label: 'الرواتب المصروفة', value: t.salaries, className: 'text-gray-800' },
        { label: 'السلف', value: t.advances, className: 'text-gray-800' },
        { label: 'الصافي', value: t.net, className: Number(t.net) < 0 ? 'text-red-700' : 'text-green-700' },
    ] : [];

    if (yearsError) return <LoadError message={yearsError} onRetry={loadYears} />;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <select value={yearId} onChange={(e) => setYearId(e.target.value)} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
                <button onClick={() => window.print()} className={`${btn} bg-gray-100 text-gray-700 print:hidden`}>طباعة</button>
                <p className="text-xs text-gray-600 basis-full">
                    على أساس نقدي: ما دخل الخزينة وما خرج منها فعلاً. الرواتب تُحسب في شهر صرفها، وخصم السلف لا يُحسب مرتين.
                </p>
            </div>
            {dataError ? <LoadError message={dataError} onRetry={() => setAttempt((n) => n + 1)} /> : !data ? (
                <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" /></div>
            ) : (
                <>
                    <div className="divide-y divide-gray-200 border-y border-gray-200">
                        {cards.map((c) => (
                            <div key={c.label} className="flex items-baseline justify-between gap-3 py-2">
                                <p className="text-sm text-gray-600">{c.label}</p>
                                <p className={`font-bold ${c.className}`}><span dir="ltr">{formatMoney(c.value)}</span> ج.س</p>
                            </div>
                        ))}
                    </div>
                    {(Number(data.exam.collected) > 0 || Number(data.exam.remitted) > 0) && (
                        <p className="text-sm text-gray-600">
                            خارج هذه الأرقام رسوم امتحان الشهادة: حُصّل {formatMoney(data.exam.collected)} ج.س، ووُرّد {formatMoney(data.exam.remitted)}، {Number(data.exam.held) < 0 ? 'ودفعت المدرسة من مالها' : 'وبقي لدى المدرسة'} {formatMoney(Math.abs(Number(data.exam.held)))}.
                        </p>
                    )}
                    <Card title="حسب الشهر">
                        {data.months.length === 0 ? <p className="text-gray-600 text-sm">لا توجد حركة في هذا العام.</p> : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-gray-600 border-b border-gray-100">
                                            <th className="text-right font-medium py-2">الشهر</th>
                                            <th className="text-right font-medium py-2">الداخل</th>
                                            <th className="text-right font-medium py-2">المصروفات</th>
                                            <th className="text-right font-medium py-2">الرواتب</th>
                                            <th className="text-right font-medium py-2">السلف</th>
                                            <th className="text-right font-medium py-2">الصافي</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {data.months.map((m) => (
                                            <tr key={m.month}>
                                                <td className="py-2 font-medium">{monthLabel(m.month)}</td>
                                                <td className="py-2 text-green-700">{formatMoney(m.income)}</td>
                                                <td className="py-2">{formatMoney(m.expenses)}</td>
                                                <td className="py-2">{formatMoney(m.salaries)}</td>
                                                <td className="py-2">{formatMoney(m.advances)}</td>
                                                <td className={`py-2 font-bold ${Number(m.net) < 0 ? 'text-gray-800' : 'text-green-700'}`}><span dir="ltr">{formatMoney(m.net)}</span></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                    {data.by_category.length > 0 && (
                        <Card title="المصروفات حسب البند">
                            <div className="space-y-2">
                                {data.by_category.map((c) => {
                                    const share = Number(t.expenses) ? (Number(c.total) / Number(t.expenses)) * 100 : 0;
                                    return (
                                        <div key={c.name} className="text-sm">
                                            <div className="flex justify-between mb-1"><span>{c.name}</span><span className="font-medium">{formatMoney(c.total)} ج.س</span></div>
                                            <div className="h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-primary-500" style={{ width: `${share}%` }} /></div>
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                    )}
                </>
            )}
        </div>
    );
}
