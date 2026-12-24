/** Who still owes money this year, by student or by family, with a search: the accountant answers a call by name or phone. */
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, Search } from 'lucide-react';
import api from '../../../api';
import ExportButton from '../../../components/common/ExportButton';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { errorText, formatMoney, normalizeArabic, smallInputClass, toLatinDigits } from '../../../lib/format';
import ArrearsFamilies from './ArrearsFamilies';

const SHOWN = 50;

const digits = (text) => toLatinDigits(String(text || '')).replace(/\D/g, '');

/** Rows whose name, code or either guardian's phone holds what was typed. */
function finder(typed) {
    const words = normalizeArabic(typed);
    // 0912… and +249912… are one number: compared without the first 0 or the country's code.
    const number = /^[\d\s+()-]+$/.test(toLatinDigits(typed)) ? digits(typed).replace(/^0+/, '').replace(/^249/, '') : '';
    return (row) => !words
        || normalizeArabic(row.student_name).includes(words)
        || normalizeArabic(row.student_code).includes(words)
        || (number.length >= 3 && [row.parent_phone, row.parent2_phone].some((phone) => digits(phone).includes(number)));
}

export default function ArrearsTab({ yearId, grades, onHeld }) {
    const { schoolName } = useAuth();
    const navigate = useNavigate();
    const { search, state } = useLocation();
    // Kept with this page in the browser's history, not in the address (it may
    // hold a name): coming back from a student finds the same list.
    const [view, setView] = useState({ typed: '', grade: '', byFamily: false, ...state?.arrears });
    const change = (part) => { setView((v) => ({ ...v, ...part })); setCount(SHOWN); };
    const [count, setCount] = useState(SHOWN);
    const [report, setReport] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        const timer = setTimeout(() => navigate({ search }, { replace: true, state: { arrears: view } }), 300);
        return () => clearTimeout(timer);
    }, [view]);

    const filters = { year: yearId, ...(view.grade ? { grade: view.grade } : {}) };
    useEffect(() => {
        let live = true;
        setReport(null);
        setError('');
        api.getArrears(filters).then((r) => live && setReport(r))
            .catch((err) => live && setError(errorText(err, 'تعذر تحميل المتأخرات')));
        return () => { live = false; };
    }, [yearId, view.grade, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;

    const matches = finder(view.typed.trim());
    const rows = (report?.rows || []).filter(matches);
    const families = (report?.families || []).filter((f) => f.students.some((s) => matches({ ...s, parent_phone: f.parent_phone, parent2_phone: f.parent2_phone })));
    const list = view.byFamily ? families : rows;
    const gradeName = grades.find((g) => String(g.id) === view.grade)?.name;

    return (
        <>
            <div className="flex gap-2">
                <label className="relative block min-w-0 flex-1 max-w-md">
                    <Search className="absolute right-3 top-1/2 w-4 h-4 -translate-y-1/2 text-gray-600" aria-hidden />
                    <input type="search" value={view.typed} onChange={(e) => change({ typed: e.target.value })} aria-label="بحث في المتأخرات"
                        placeholder="الاسم أو الكود أو الهاتف" className={`${smallInputClass} h-full pr-9 placeholder:text-gray-600`} />
                </label>
                <select value={view.grade} onChange={(e) => change({ grade: e.target.value })} aria-label="الصف" className={`${smallInputClass} !w-auto max-w-[45%] shrink-0`}>
                    <option value="">كل الصفوف</option>
                    {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-hidden">
                {!report ? (
                    <div role="status" aria-label="جارٍ التحميل" className="flex items-center justify-center h-64">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
                    </div>
                ) : (
                    <>
                        <div className="p-4 sm:p-6 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
                            <h2 className="font-bold text-gray-800 flex items-center gap-2">
                                <AlertTriangle className="w-5 h-5 text-red-500" />
                                الطلاب المدينون ({report.rows.length}){gradeName ? ` · ${gradeName}` : ''}
                            </h2>
                            <p className="text-sm text-gray-600">
                                المتبقي: <span className="font-bold text-red-600">{formatMoney(report.totals.remaining)}</span>
                                {' · '}متأخر السداد: <span className="font-bold text-red-700">{formatMoney(report.totals.overdue)}</span>
                            </p>
                            {report.rows.length > 0 && (
                                <>
                                    <div className="flex gap-1 rounded-xl bg-gray-100 p-1 text-sm" role="group" aria-label="طريقة العرض">
                                        {[[false, 'حسب الطالب'], [true, `حسب الأسرة (${report.families.length})`]].map(([value, label]) => (
                                            <button key={label} type="button" aria-pressed={view.byFamily === value} onClick={() => change({ byFamily: value })}
                                                className={`rounded-lg px-3 py-1 font-medium ${view.byFamily === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-700'}`}>{label}</button>
                                        ))}
                                    </div>
                                    {/* The file is the whole list, so it is not offered beside a searched one. */}
                                    {!view.typed.trim() && <ExportButton load={() => api.download('/reports/arrears/', filters)} />}
                                </>
                            )}
                            {view.typed.trim() && <p role="status" className="w-full text-sm text-gray-700">نتائج البحث: {list.length}</p>}
                        </div>
                        {list.length === 0 ? (
                            <p className="px-4 text-center text-gray-600 py-16">
                                {report.rows.length ? 'لا يوجد بين المدينين من يطابق البحث.' : view.grade ? 'لا توجد مبالغ مستحقة على هذا الصف' : 'لا توجد مبالغ مستحقة في هذا العام'}
                            </p>
                        ) : view.byFamily ? (
                            <ArrearsFamilies families={list.slice(0, count)} schoolName={schoolName} year={report.year} onHeld={onHeld} />
                        ) : <Students rows={list.slice(0, count)} />}
                        {list.length > count && (
                            <button type="button" onClick={() => setCount((n) => n + SHOWN)} className="w-full border-t border-gray-100 py-3 text-sm font-bold text-primary-700">
                                عرض المزيد (بقي {list.length - count})
                            </button>
                        )}
                    </>
                )}
            </div>
        </>
    );
}

function Students({ rows }) {
    return (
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
                    {rows.map((row) => (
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
    );
}
