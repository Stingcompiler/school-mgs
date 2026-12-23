/** Issue a transfer certificate or an enrolment letter for one student, and the ones issued before. */
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import LetterList from '../../components/students/LetterList';
import { errorText, formatMoney, khartoumToday, smallInputClass } from '../../lib/format';

const card = 'bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6';

export default function StudentLetters() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [data, setData] = useState(null); // {student, letters}
    const [failed, setFailed] = useState('');
    const [kind, setKind] = useState('');
    const [form, setForm] = useState({ addressed_to: '', note: '', left_on: khartoumToday(), with_fees: false });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const load = () => {
        setFailed('');
        Promise.all([api.getStudent(id), api.getLetters({ student: id })])
            .then(([student, letters]) => setData({ student, letters }))
            .catch((err) => setFailed(errorText(err, 'تعذر تحميل بيانات الطالب')));
    };
    useEffect(() => { setData(null); load(); }, [id]);

    if (failed) return <LoadError message={failed} onRetry={load} />;
    if (!data) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;

    const { student, letters } = data;
    const enrollments = student.enrollments || [];
    const last = enrollments[0];
    const enrolled = enrollments.some((e) => e.id === student.current_enrollment && e.status === 'active');
    const transfer = letters.find((x) => x.kind === 'transfer' && !x.voided_at);
    const chosen = kind || (enrolled ? 'enrolment' : 'transfer');
    const isTransfer = chosen === 'transfer';
    const missing = [!student.id_number && 'رقم الوثيقة', !student.birth_date && 'تاريخ الميلاد', !student.gender && 'النوع'].filter(Boolean);
    const owed = enrollments.reduce((sum, e) => sum + Number(e.totals?.remaining || 0), 0);
    const set = (key) => (e) => setForm({ ...form, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const letter = await api.issueLetter({
                student: Number(id), kind: chosen, addressed_to: form.addressed_to.trim(), note: form.note.trim(),
                ...(isTransfer && { left_on: form.left_on || null, with_fees: form.with_fees }),
            });
            navigate(`/dashboard/letters/${letter.id}`);
        } catch (err) {
            setError(errorText(err, 'تعذر الإصدار'));
            setBusy(false);
        }
    };

    return (
        <div className="max-w-3xl space-y-6">
            <div>
                <Link to={`/dashboard/students/${id}`} className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800">
                    <ArrowRight className="w-5 h-5" aria-hidden /> ملف الطالب
                </Link>
                <h1 className="mt-2 text-2xl font-bold text-gray-800">شهادة نقل أو خطاب قيد</h1>
                <p className="text-gray-600">{student.name}{last && ` · ${last.class_name} · ${last.status_display}`}</p>
            </div>

            <form data-write onSubmit={submit} className={`${card} space-y-4`}>
                <fieldset>
                    <legend className="text-sm text-gray-600">الورقة</legend>
                    <div className="mt-1 flex flex-wrap gap-x-6 gap-y-2">
                        {[['enrolment', 'خطاب قيد'], ['transfer', 'شهادة نقل']].map(([value, label]) => (
                            <label key={value} className="inline-flex items-center gap-2 text-gray-800">
                                <input type="radio" name="kind" value={value} checked={chosen === value} onChange={() => { setKind(value); setError(''); }} /> {label}
                            </label>
                        ))}
                    </div>
                </fieldset>

                {isTransfer && transfer ? (
                    <p className="text-gray-700">صدرت للطالب شهادة النقل رقم <bdi>{transfer.number}</bdi>. <Link to={`/dashboard/letters/${transfer.id}`} className="font-bold text-primary-700 underline">افتحها واطبعها من جديد</Link></p>
                ) : !isTransfer && !enrolled ? (
                    <p className="text-gray-700">الطالب غير مقيد في العام الدراسي الحالي، فلا يصدر له خطاب قيد.</p>
                ) : !last ? (
                    <p className="text-gray-700">لم يُقيَّد الطالب في أي عام، فلا تصدر له شهادة نقل.</p>
                ) : (
                    <>
                        <p className="text-sm text-gray-600">
                            {isTransfer ? 'تحمل بيانات الطالب، والصفوف التي درسها هنا، ونتيجة كل عام من الامتحانات المنشورة.' : 'يثبت أن الطالب مقيد في المدرسة هذا العام، للسفارة أو البنك أو أي جهة تطلبه.'}
                        </p>
                        {missing.length > 0 && (
                            <p className="text-sm text-amber-900">ينقص ملف الطالب: {missing.join('، ')}. ستخرج الورقة بدونها. <Link to={`/dashboard/students/${id}/edit`} className="font-bold underline">إكمال البيانات</Link></p>
                        )}
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="text-sm text-gray-600">{isTransfer ? 'المدرسة المنقول إليها' : 'موجه إلى'}
                                <input maxLength={200} value={form.addressed_to} onChange={set('addressed_to')} placeholder={isTransfer ? 'اتركها فارغة إن لم تُعرف' : 'من يهمه الأمر'} className={`${smallInputClass} placeholder:text-gray-600`} />
                            </label>
                            <label className="text-sm text-gray-600">{isTransfer ? 'سبب النقل' : 'الغرض'}
                                <input maxLength={300} value={form.note} onChange={set('note')} placeholder={isTransfer ? 'مثلاً: انتقال الأسرة' : 'مثلاً: طلب تأشيرة'} className={`${smallInputClass} placeholder:text-gray-600`} />
                            </label>
                            {isTransfer && (
                                <label className="text-sm text-gray-600">آخر يوم في المدرسة
                                    <input type="date" required max={khartoumToday()} value={form.left_on} onChange={set('left_on')} className={smallInputClass} />
                                </label>
                            )}
                        </div>
                        {isTransfer && (
                            <>
                                <p className="text-sm text-gray-700">المتبقي على الطالب من الرسوم: <bdi>{formatMoney(owed)}</bdi> ج.س. لا يُكتب في الشهادة إلا إذا اخترت ذلك.</p>
                                <label className="flex items-center gap-2 text-sm text-gray-700">
                                    <input type="checkbox" checked={form.with_fees} onChange={set('with_fees')} /> اكتب الموقف المالي في الشهادة
                                </label>
                                <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 space-y-1">
                                    {last.status === 'active' && <p>بإصدار الشهادة يُسجَّل الطالب «محوَّل لمدرسة أخرى» في عام <bdi>{last.academic_year_name}</bdi>، ويخرج من كشوف الفصل والحضور.</p>}
                                    <p>إن كان في صف شهادة فراجع إدارة التعليم قبل النقل: قد يُمنع، وقد يجلس للامتحان باسم مدرستك.{last.certificate?.registered_on && ' وقد سُجّل للامتحان من هنا، فيبقى في قائمة مرشحي الشهادات.'}</p>
                                </div>
                            </>
                        )}
                        <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">
                            {busy ? 'لحظة…' : isTransfer ? 'إصدار شهادة النقل' : 'إصدار خطاب القيد'}
                        </button>
                    </>
                )}
                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            </form>

            {letters.length > 0 && (
                <section className={card}>
                    <h2 className="font-bold text-gray-800">صدر من قبل</h2>
                    <LetterList letters={letters} />
                </section>
            )}
        </div>
    );
}
