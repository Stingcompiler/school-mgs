/** The new owner's guide: what to set up and in which order, ticked from the school's own data. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { STUDENTS, countOf, errorText, formatDate } from '../../../lib/format';

const GRADES = ['صف واحد', 'صفان', 'صفوف', 'صفاً'];
const NAMED = 4;

/** Per step: its title, what is there now and why it matters, where it is done, and what marks it by hand. */
const steps = (d) => ({
    year: {
        title: 'راجع تواريخ العام الدراسي',
        text: d.year ? <>العام الحالي <bdi>{d.year.name}</bdi>، من {formatDate(d.year.start)} إلى {formatDate(d.year.end)}. وضع النظام
            تواريخ مبدئية، فعدّلها لتوافق تقويم ولايتك. لا يُسجَّل حضور قبل بداية العام، ورسوم من يلتحق متأخراً تُحسب من تواريخه.</>
            : 'لا يوجد عام دراسي حالي. أضف العام وتاريخ بدايته ونهايته.',
        links: [['/dashboard/settings?tab=years', d.year ? 'تعديل التواريخ' : 'إضافة العام']],
        mark: d.year && 'التواريخ صحيحة',
    },
    grades: {
        title: 'راجع المراحل والصفوف',
        text: `في مدرستك الآن ${countOf(d.grades, GRADES)}. أوقف ما لا تدرّسه المدرسة، وعدّل الأسماء كما تستعملونها.`,
        links: [['/dashboard/settings?tab=grades', 'المراحل والصفوف']],
        mark: d.grades > 0 && 'الصفوف صحيحة',
    },
    fees: {
        title: 'اكتب خطة رسوم كل صف',
        text: <>اكتب الأقساط ومواعيدها قبل إضافة الطلاب، لأن رسوم الطالب تُنشأ من خطة صفه عند قيده.
            {d.without_plan.length > 0 && <> بلا خطة: {d.without_plan.slice(0, NAMED).join('، ')}
                {d.without_plan.length > NAMED && ` و${countOf(d.without_plan.length - NAMED, ['صف آخر', 'صفان آخران', 'صفوف أخرى', 'صفاً آخر'])}`}.</>}</>,
        links: [['/dashboard/settings?tab=fees', 'خطط الرسوم']],
        mark: 'لا رسوم لبقية الصفوف',
    },
    students: {
        title: 'أضف الطلاب',
        text: 'إن كانت قائمتك في ملف Excel فأضفها مرة واحدة: ينزّل النظام نموذجاً تملؤه، ويفحصه قبل الحفظ.',
        links: [['/dashboard/students/import', 'إضافة من Excel'], ['/dashboard/students/new', 'إضافة طالب واحد']],
    },
    staff: {
        title: 'أنشئ حسابات الموظفين',
        text: 'لكل موظف حساب بعمله: التسجيل، أو المالية، أو الشؤون الأكاديمية، أو التدريس. هكذا يُعرف من سجّل كل دفعة، ولا تحتاج إلى مشاركة كلمة مرورك.',
        links: [['/dashboard/settings?tab=users', 'المستخدمون']],
        mark: 'أعمل وحدي الآن',
    },
    payment: {
        title: 'سجّل أول دفعة',
        text: 'ابحث عن الطالب وافتح صفحته، ثم اضغط «تسجيل دفعة». يصدر إيصال مرقّم يمكنك طباعته أو إرساله بواتساب.',
        links: [['/dashboard/students', 'قائمة الطلاب']],
        mark: 'لا دفعات الآن',
    },
});

export default function SetupGuide() {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [failed, setFailed] = useState('');
    const [busy, setBusy] = useState(false);
    // undefined: the first step still to do is open.
    const [opened, setOpened] = useState(undefined);

    const load = () => {
        setError('');
        api.getSetup().then(setData).catch((err) => setError(errorText(err, 'تعذر تحميل دليل إعداد المدرسة')));
    };
    useEffect(load, []);

    const update = async (change) => {
        setBusy(true);
        setFailed('');
        try {
            setData(await api.updateSetup(change));
            setOpened(undefined);
        } catch (err) {
            setFailed(errorText(err, 'تعذر الحفظ. حاول مرة أخرى.'));
        } finally {
            setBusy(false);
        }
    };

    if (error) return <LoadError message={error} onRetry={load} />;
    if (!data || data.hidden) return null;

    const words = steps(data);
    const done = data.steps.filter((s) => s.done).length;
    const finished = done === data.steps.length;
    const open = opened === undefined ? data.steps.find((s) => !s.done)?.key : opened;

    return (
        <section aria-labelledby="setup-title" className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 id="setup-title" className="font-bold text-gray-800">{finished ? 'اكتمل إعداد المدرسة' : 'إعداد المدرسة'}</h2>
                    <p className="text-sm text-gray-600">
                        {finished ? 'يمكنك إخفاء هذا الدليل الآن.' : <>أُنجز {done} من {data.steps.length}. الأفضل أن تتبع الترتيب.</>}
                    </p>
                </div>
                <button data-write type="button" disabled={busy} onClick={() => update({ hidden: true })} title="يمكنك إظهاره من صفحة الإعدادات"
                    className="rounded-xl bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">إخفاء الدليل</button>
            </div>
            {failed && <p role="alert" className="mt-3 text-sm text-red-700">{failed}</p>}

            <ol className="mt-3 divide-y divide-gray-200">
                {data.steps.map((step, i) => {
                    const { title, text, links, mark } = words[step.key];
                    const isOpen = open === step.key;
                    return (
                        <li key={step.key} className="py-1">
                            <button type="button" aria-expanded={isOpen} aria-controls={`setup-${step.key}`} onClick={() => setOpened(isOpen ? null : step.key)}
                                className="flex w-full items-center gap-3 py-2 text-right">
                                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${step.done ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}>
                                    {step.done ? <Check className="h-4 w-4" aria-hidden /> : i + 1}
                                </span>
                                <span className={`flex-1 ${step.done ? 'text-gray-600' : 'font-bold text-gray-800'}`}>
                                    {title}{step.done && <span className="sr-only"> (أُنجزت)</span>}
                                </span>
                                <ChevronDown className={`h-4 w-4 shrink-0 text-gray-600 ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
                            </button>
                            {isOpen && (
                                <div id={`setup-${step.key}`} className="pb-3 ps-10 text-sm text-gray-700">
                                    <p className="max-w-2xl">{text}</p>
                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                        {links.map(([to, label], n) => (
                                            <Link key={to} to={to} className={`rounded-xl px-4 py-2 font-medium ${n || step.done ? 'bg-gray-100 text-gray-700 hover:bg-gray-200' : 'bg-primary-700 text-white'}`}>{label}</Link>
                                        ))}
                                        {mark && !step.done && (
                                            <button data-write type="button" disabled={busy} onClick={() => update({ step: step.key, done: true })}
                                                className="rounded-xl bg-gray-100 px-4 py-2 font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">{mark}</button>
                                        )}
                                        {step.marked && (
                                            <button data-write type="button" disabled={busy} onClick={() => update({ step: step.key, done: false })}
                                                className="px-2 py-2 font-medium text-primary-700 underline disabled:opacity-50">إلغاء العلامة</button>
                                        )}
                                    </div>
                                </div>
                            )}
                            {step.key === 'fees' && !step.done && data.unbilled > 0 && (
                                <p className="mb-2 ms-10 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                                    {countOf(data.unbilled, STUDENTS)} بلا رسوم، لأن القيد سبق خطة الصف. افتح خطة الصف واضغط «إصدار للطلاب بلا مطالبات».
                                </p>
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
