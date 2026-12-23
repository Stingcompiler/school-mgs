/** The school's figures for a year, for whoever asks the school for its statistics: on screen, on paper and in Excel. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import api from '../../api';
import ExportButton from '../../components/common/ExportButton';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate, smallInputClass } from '../../lib/format';

const COLUMNS = [
    ['classes', 'الفصول'], ['boys', 'بنون'], ['girls', 'بنات'], ['unknown', 'الجنس غير مسجل'], ['total', 'المجموع'],
    ['new', 'جدد'], ['repeating', 'معيدون'], ['transferred', 'محوَّلون'], ['withdrawn', 'منسحبون'],
];
const cell = 'px-2 py-2 text-center';
const card = 'bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:p-0 print:shadow-none print:ring-0';

function Row({ name, row, columns, strong }) {
    return (
        <tr className={`border-b border-gray-200 ${strong ? 'bg-gray-50 font-bold text-gray-900' : 'text-gray-700'}`}>
            <th scope="row" className={`px-2 py-2 text-right ${strong ? 'font-bold' : 'font-medium'}`}>{name}</th>
            {columns.map(([key]) => <td key={key} className={cell}>{row[key] ?? '-'}</td>)}
        </tr>
    );
}

function Head({ first, columns }) {
    return (
        <thead><tr className="border-b border-gray-300 text-gray-600">
            <th scope="col" className="px-2 py-2 text-right font-medium">{first}</th>
            {columns.map(([key, label]) => <th key={key} scope="col" className={`${cell} font-medium`}>{label}</th>)}
        </tr></thead>
    );
}

function Pairs({ title, rows }) {
    return (
        <div className="break-inside-avoid">
            <h2 className="font-bold text-gray-800">{title}</h2>
            <dl className="mt-2 divide-y divide-gray-200 text-sm">
                {rows.map(([name, value]) => <div key={name} className="flex justify-between gap-4 py-2"><dt className="text-gray-600">{name}</dt><dd className="font-bold text-gray-900">{value}</dd></div>)}
            </dl>
        </div>
    );
}

export default function Statistics() {
    const { schoolName } = useAuth();
    const [years, setYears] = useState([]);
    const [year, setYear] = useState(''); // '' = the current year
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [attempt, setAttempt] = useState(0);
    const params = year ? { year } : {};

    useEffect(() => { api.getAcademicYears().then(setYears).catch(() => {}); }, []);
    useEffect(() => {
        let live = true;
        setData(null);
        setFailed('');
        api.getStatistics(year ? { year } : {}).then((d) => live && setData(d))
            .catch((err) => live && setFailed(errorText(err, 'تعذر حساب الإحصاء')));
        return () => { live = false; };
    }, [year, attempt]);

    const grades = data ? data.stages.flatMap((s) => s.grades) : [];
    const known = [...new Set(grades.flatMap((g) => g.ages.map((a) => a.age)))].sort((a, b) => (a === null) - (b === null) || a - b);
    const ages = known.map((age) => [String(age), age === null ? 'غير مسجل' : age]);
    const incomplete = data && (data.missing.gender || data.missing.birth_date || data.missing.id_number);

    return (
        <div className="space-y-6 print-landscape">
            <div className="print:hidden">
                <Link to="/dashboard/students" className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800"><ArrowRight className="w-5 h-5" aria-hidden /> الطلاب</Link>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-2xl font-bold text-gray-800">إحصاء المدرسة</h1>
                    <div className="flex flex-wrap gap-2">
                        <div className="w-40">
                            <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="العام الدراسي" className={smallInputClass}>
                                <option value="">العام الحالي</option>
                                {years.filter((y) => !y.is_current).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                            </select>
                        </div>
                        <button type="button" onClick={() => window.print()} disabled={!data} className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50"><Printer className="h-5 w-5" aria-hidden /> طباعة</button>
                        <ExportButton load={() => api.download('/statistics/', params)} disabled={!data} />
                    </div>
                </div>
                <p className="mt-1 text-gray-600">أرقام تعينك على ملء استمارات الإحصاء التي تُطلب من المدرسة. ليست استمارة رسمية من الوزارة.</p>
            </div>
            {failed ? <LoadError message={failed} onRetry={() => setAttempt((n) => n + 1)} /> : !data ? <p role="status" className="py-12 text-center text-gray-600">جارٍ التحميل…</p> : (
                <>
                    <div className="hidden print:block">
                        <p className="text-lg font-bold">{schoolName}</p>
                        <p>إحصاء العام الدراسي {data.year.name}، استُخرج في {formatDate(data.as_of)}</p>
                    </div>
                    {incomplete ? (
                        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden">
                            بيانات لم تُسجَّل: الجنس {data.missing.gender}، تاريخ الميلاد {data.missing.birth_date}، رقم الوثيقة {data.missing.id_number}.
                            {data.year.is_current && <> <Link to="/dashboard/students/missing" className="font-bold underline">أكملها من «بيانات ناقصة»</Link></>}
                        </p>
                    ) : null}
                    {grades.length === 0 ? <p className="py-12 text-center text-gray-600">لا يوجد طلاب مقيدون في هذا العام.</p> : (
                        <>
                            <section className={card}>
                                <h2 className="font-bold text-gray-800">الطلاب حسب الصف</h2>
                                <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
                                    <Head first="الصف" columns={COLUMNS} />
                                    {data.stages.map((s) => (
                                        <tbody key={s.name}>
                                            {s.grades.map((g) => <Row key={g.id} name={g.name} row={g} columns={COLUMNS} />)}
                                            {data.stages.length > 1 && <Row name={`مجموع ${s.name}`} row={s.total} columns={COLUMNS} strong />}
                                        </tbody>
                                    ))}
                                    <tbody><Row name="المجموع" row={data.total} columns={COLUMNS} strong /></tbody>
                                </table></div>
                                <ul className="mt-3 space-y-1 text-sm text-gray-600">
                                    <li>المجموع لا يشمل المحوَّلين والمنسحبين. الصف غير المقسم يُحسب فصلاً واحداً.</li>
                                    <li>{data.total.new === null ? 'لا يُحسب الجدد والمعيدون لأن النظام لا يحوي عاماً سابقاً.' : 'الجديد من لا قيد له في عام سابق في هذا النظام، والمعيد من كان في الصف نفسه في عام سابق.'}</li>
                                    {data.missing.class > 0 && <li>طلاب بلا فصل في صفوف مقسمة: {data.missing.class}.</li>}
                                </ul>
                            </section>
                            <section className={card}>
                                <h2 className="font-bold text-gray-800">الأعمار بالسنوات في {formatDate(data.year.start)}</h2>
                                <div className="mt-2 overflow-x-auto"><table className="w-full text-sm">
                                    <Head first="الصف" columns={ages} />
                                    <tbody>{grades.filter((g) => g.total).map((g) => <Row key={g.id} name={g.name} columns={ages} row={Object.fromEntries(g.ages.map((a) => [String(a.age), a.total]))} />)}</tbody>
                                </table></div>
                                <p className="mt-3 text-sm text-gray-600 print:hidden">تفصيل الأعمار بنين وبنات في ملف Excel.</p>
                            </section>
                            <section className={`${card} grid gap-6 sm:grid-cols-2`}>
                                <Pairs title="وثائق الطلاب" rows={[...data.papers.map((p) => [p.name, p.count]), ['بلا رقم وثيقة', data.missing.id_number]]} />
                                <Pairs title="الحضور" rows={[['نسبة الحضور', data.attendance.rate === null ? 'لم يُسجَّل' : `${data.attendance.rate}%`], ['سجلات الحضور المحسوبة', data.attendance.recorded]]} />
                                {data.staff && <Pairs title="العاملون اليوم حسب الوظيفة" rows={data.staff.length ? data.staff.map((x) => [x.title, x.count]) : [['لم يُسجَّل موظفون', 0]]} />}
                                <p className="text-sm text-gray-600 print:hidden">لا يسجل النظام النزوح أو الإعاقة أو مؤهلات المعلمين، فإن طُلبت فاجمعها من خارجه.</p>
                            </section>
                        </>
                    )}
                </>
            )}
        </div>
    );
}
