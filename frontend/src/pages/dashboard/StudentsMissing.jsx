/** This year's students who still lack an identity number, birth date, gender or track, completed grade by grade. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import IdentityFields, { ID_DOCUMENTS, identityOf, identityPayload } from '../../components/students/IdentityFields';
import { useAuth } from '../../context/AuthContext';
import { SPEC_LABELS, STUDENTS, countOf, errorText, formatDate, smallInputClass } from '../../lib/format';

const LABELS = { id_number: 'رقم الوثيقة', birth_date: 'تاريخ الميلاد', gender: 'النوع', specialization: 'التخصص' };
// «عام» in a grade split into tracks means none was chosen yet.
const isMissing = (values, key) => (key === 'specialization' ? values[key] === 'Gen' : !values[key]);
const GENDERS = { m: 'ذكر', f: 'أنثى' };
const documentName = (key) => ID_DOCUMENTS.find(([k]) => k === key)?.[1];

function CompleteForm({ student, tracks, onSaved, onCancel }) {
    const [values, setValues] = useState({
        ...identityOf(student), ...(tracks && { specialization: student.specialization }),
    });
    const change = (e) => setValues({ ...values, [e.target.name]: e.target.value });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const save = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await api.patchStudent(student.id, identityPayload(values));
            onSaved(values);
        } catch (err) {
            setError(errorText(err, 'تعذر حفظ البيانات'));
            setBusy(false);
        }
    };

    return (
        <form onSubmit={save} className="mt-3 space-y-3 print:hidden">
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <IdentityFields small idPrefix={`missing-${student.id}`} values={values} onChange={change} />
                {tracks && (
                    <div>
                        <label htmlFor={`missing-${student.id}-track`} className="block text-sm text-gray-700 mb-1">التخصص</label>
                        <select id={`missing-${student.id}-track`} name="specialization" value={values.specialization} onChange={change} className={smallInputClass}>
                            <option value="Gen">غير محدد</option>
                            <option value="Sci">{SPEC_LABELS.Sci}</option>
                            <option value="Lit">{SPEC_LABELS.Lit}</option>
                        </select>
                    </div>
                )}
            </div>
            <div className="flex gap-2">
                <button data-write type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">
                    {busy ? 'جارٍ الحفظ…' : 'حفظ'}
                </button>
                <button type="button" onClick={onCancel} disabled={busy} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">إلغاء</button>
            </div>
        </form>
    );
}

/** On paper: a sheet the class teacher fills in by hand. */
function PrintSheet({ grade, year, schoolName }) {
    const cell = 'border border-gray-400 px-2 py-2 text-right';
    const tracks = grade.has_specialization;
    return (
        <div className="hidden print:block">
            <h1 className="text-xl font-bold text-center">{schoolName}</h1>
            <p className="text-center mb-4">بيانات الطلاب الناقصة: {grade.name}، {year}</p>
            <table className="w-full text-sm border-collapse">
                <thead>
                    <tr>{['الاسم', 'الكود', 'رقم الوثيقة ونوعها', 'تاريخ الميلاد', 'النوع', ...(tracks ? ['التخصص'] : [])].map((h) => <th key={h} className={cell}>{h}</th>)}</tr>
                </thead>
                <tbody>
                    {grade.students.map((s) => (
                        <tr key={s.id} className="break-inside-avoid">
                            <td className={cell}>{s.name}</td>
                            <td className={cell}>{s.student_code}</td>
                            <td className={`${cell} w-1/4`}>{s.id_number && <>{documentName(s.id_document)} <bdi>{s.id_number}</bdi></>}</td>
                            <td className={`${cell} w-1/6`}>{s.birth_date && formatDate(s.birth_date)}</td>
                            <td className={cell}>{GENDERS[s.gender]}</td>
                            {tracks && <td className={cell}>{!isMissing(s, 'specialization') && SPEC_LABELS[s.specialization]}</td>}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export default function StudentsMissing() {
    const { schoolName } = useAuth();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [gradeId, setGradeId] = useState('');
    const [open, setOpen] = useState(null);
    const [saved, setSaved] = useState('');

    const load = async () => {
        setFailed('');
        try {
            const next = await api.getMissingData();
            setData(next);
            setGradeId((id) => id || String(next.grades[0]?.id || ''));
        } catch (err) {
            setFailed(errorText(err, 'تعذر تحميل قائمة الطلاب'));
        }
    };
    useEffect(() => { load(); }, []);

    // The row leaves the list once nothing is missing; a grade stays shown while it is being worked on.
    const applySaved = (student, values) => {
        const missing = Object.keys(LABELS).filter((key) => key in values && isMissing(values, key));
        setData((d) => ({
            ...d,
            grades: d.grades.map((g) => ({
                ...g,
                students: g.students
                    .map((s) => (s.id === student.id ? { ...s, ...values, missing } : s))
                    .filter((s) => s.missing.length),
            })),
        }));
        setOpen(null);
        setSaved(missing.length
            ? `حُفظت بيانات ${student.name}، وما زال ينقصه: ${missing.map((k) => LABELS[k]).join('، ')}.`
            : `اكتملت بيانات ${student.name}.`);
    };

    const grade = data?.grades.find((g) => String(g.id) === gradeId);
    const total = data ? data.grades.reduce((sum, g) => sum + g.students.length, 0) : 0;

    return (
        <div className="space-y-6">
            <div className="flex items-start gap-3 print:hidden">
                <Link to="/dashboard/students" aria-label="العودة إلى قائمة الطلاب" className="p-2 rounded-lg hover:bg-gray-100">
                    <ArrowRight className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">بيانات ناقصة</h1>
                    <p className="text-gray-600">
                        طلاب العام الحالي الذين ينقصهم رقم الوثيقة أو تاريخ الميلاد أو النوع، أو التخصص في الصفوف التي فيها علمي وأدبي. أكملها قبل تسجيلهم لامتحانات الشهادة.
                    </p>
                </div>
            </div>

            {failed ? <LoadError message={failed} onRetry={load} /> : !data ? (
                <p role="status" className="text-gray-600">جارٍ التحميل…</p>
            ) : !data.year ? (
                <p className="text-gray-600">لا يوجد عام دراسي حالي. أنشئه من الإعدادات.</p>
            ) : (
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
                    <p className="text-gray-800">
                        {total === 0
                            ? (data.students ? `بيانات كل طلاب العام ${data.year} مكتملة.` : `لا يوجد طلاب مقيدون في العام ${data.year}.`)
                            : <>تنقص البيانات عند <b>{countOf(total, STUDENTS)}</b>. المقيدون في العام <bdi>{data.year}</bdi>: {countOf(data.students, STUDENTS)}.</>}
                    </p>
                    <p role="status" className="text-sm text-green-700">{saved}</p>
                    {data.grades.length > 0 && (
                        <div className="mt-4 flex flex-wrap items-end gap-3">
                            <label className="text-sm text-gray-600 flex-1 min-w-48 max-w-sm">الصف
                                <select value={gradeId} onChange={(e) => { setGradeId(e.target.value); setOpen(null); }} className={smallInputClass}>
                                    {data.grades.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.students.length})</option>)}
                                </select>
                            </label>
                            {grade?.students.length > 0 && (
                                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">
                                    <Printer className="w-4 h-4" aria-hidden /> طباعة كشف الصف
                                </button>
                            )}
                        </div>
                    )}
                    {grade && (grade.students.length === 0 ? (
                        <p className="mt-4 text-sm text-gray-600">اكتملت بيانات {grade.name}. اختر صفاً آخر.</p>
                    ) : (
                        <ul className="mt-4 divide-y divide-gray-100">
                            {grade.students.map((s) => (
                                <li key={s.id} className="py-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 text-sm">
                                            <Link to={`/dashboard/students/${s.id}`} className="font-bold text-gray-800 hover:text-primary-600">{s.name}</Link>
                                            <p className="text-gray-600"><bdi>{s.student_code}</bdi>{s.section_name && ` · فصل ${s.section_name}`} · هاتف ولي الأمر <bdi dir="ltr">{s.parent_phone}</bdi></p>
                                            <p className="text-amber-900">ينقصه: {s.missing.map((k) => LABELS[k]).join('، ')}</p>
                                        </div>
                                        {open !== s.id && (
                                            <button data-write type="button" onClick={() => setOpen(s.id)} aria-label={`إكمال بيانات ${s.name}`}
                                                className="shrink-0 px-3 py-1.5 rounded-xl bg-primary-50 text-primary-700 text-sm font-medium">إكمال</button>
                                        )}
                                    </div>
                                    {open === s.id && (
                                        <CompleteForm student={s} tracks={grade.has_specialization} onCancel={() => setOpen(null)} onSaved={(values) => applySaved(s, values)} />
                                    )}
                                </li>
                            ))}
                        </ul>
                    ))}
                </div>
            )}
            {grade && <PrintSheet grade={grade} year={data.year} schoolName={schoolName} />}
        </div>
    );
}
