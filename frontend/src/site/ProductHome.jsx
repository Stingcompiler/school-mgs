import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowLeft, Banknote, CheckCircle2, ChevronDown, ClipboardList, Cloud, Globe, Languages, Lock,
    MessageSquare, Printer, Search, ShieldCheck, Smartphone, UserCog, Wallet,
} from 'lucide-react';
import SiteLayout, { btnPrimary, usePageTitle } from './SiteLayout';
import { usePublicPlans } from './Pricing';
import { PLATFORM_NAME, TRIAL_DAYS } from '../lib/brand';

// Every screen on this page is a drawing of the real screen, filled with made-up data.
const SAMPLE_NOTE = 'مثال توضيحي ببيانات افتراضية';

const STRENGTHS = [
    { icon: Languages, text: 'عربي بالكامل' },
    { icon: Banknote, text: 'بالجنيه السوداني' },
    { icon: Smartphone, text: 'يعمل على الهاتف' },
    { icon: Cloud, text: 'بلا تثبيت ولا خوادم' },
    { icon: ShieldCheck, text: 'نسخ احتياطي يومي' },
];

const ALSO = [
    { icon: Wallet, title: 'المصروفات والرواتب', text: 'مصروفات بتصنيفاتها، وسلف الموظفين، ومسير رواتب شهري.' },
    { icon: UserCog, title: 'صلاحيات لكل دور', text: 'المالك ومدير المرحلة والمسجّل والمحاسب والمعلم، كلٌّ يرى ما يخصه.' },
    { icon: MessageSquare, title: 'بوابة أولياء الأمور', text: 'الرسوم والإيصالات والنتائج ومراسلة المدرسة من الهاتف.' },
    { icon: Globe, title: 'صفحة المدرسة', text: 'صفحة تعريفية تستقبل رسائل أولياء الأمور الجدد.' },
    { icon: ClipboardList, title: 'لوحة التحكم', text: 'الطلاب والتحصيل والمتأخرات ومصروفات الشهر في صفحة واحدة.' },
];

const FAQ = [
    {
        q: 'هل أحتاج لتثبيت برنامج أو شراء جهاز خادم؟',
        a: 'لا. المنصة تعمل من المتصفح على الحاسوب أو الهاتف، ونحن نتولى الاستضافة والتحديثات والنسخ الاحتياطي.',
    },
    {
        q: 'هل بيانات مدرستي آمنة؟ ومن يستطيع رؤيتها؟',
        a: 'كل مدرسة معزولة تماماً عن غيرها، والاتصال مشفّر، ونأخذ نسخة احتياطية يومية. داخل مدرستك يرى كل موظف ما تسمح به صلاحيته فقط.',
    },
    {
        q: 'ماذا يحدث بعد انتهاء التجربة المجانية؟',
        a: 'تختار الباقة المناسبة وتواصل ببياناتك نفسها دون أي إعادة إدخال. وإن لم تشترك تبقى بياناتك محفوظة للاطلاع، ولا يُحذف شيء.',
    },
    {
        q: 'هل يناسب مدرستي الصغيرة أو مجمّع مدارسي الكبير؟',
        a: 'نعم. الباقات تختلف بعدد الطلاب والموظفين، من الروضة حتى الثانوي. ومن يدير أكثر من مدرسة يديرها من حساب واحد في باقة المؤسسات.',
    },
    {
        q: 'كيف أدفع الاشتراك؟',
        a: 'بالتحويل البنكي أو بنكك أو نقداً، شهرياً أو لعدة أشهر مقدماً.',
    },
    {
        q: 'هل تساعدوننا في البداية؟',
        a: 'نعم. نجهّز المدرسة ونشرح النظام لفريقك، ونساعدك في إدخال بياناتك الأولى.',
    },
];

// ------------------------------------------------------------------ screen drawings

/** A screen frame: title bar and a note that the data is made up. */
function Screen({ title, children, className = '' }) {
    return (
        <div className={`rounded-xl bg-white ring-1 ring-gray-300 shadow-sm overflow-hidden ${className}`}>
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-gray-200 bg-gray-50">
                <span className="text-xs font-bold text-gray-800">{title}</span>
                <span className="text-[11px] text-gray-600">{SAMPLE_NOTE}</span>
            </div>
            <div className="p-4">{children}</div>
        </div>
    );
}

function Field({ label, value, dir }) {
    return (
        <div>
            <p className="text-[11px] text-gray-600 mb-1">{label}</p>
            <p className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900" dir={dir}>{value}</p>
        </div>
    );
}

function PaymentScreen() {
    return (
        <Screen title="إضافة دفعة · أحمد عثمان">
            <div className="space-y-3">
                <Field label="المبلغ (ج.س)" value="45,000" dir="ltr" />
                <div>
                    <p className="text-[11px] text-gray-600 mb-1">طريقة الدفع</p>
                    <div className="flex gap-1.5 text-xs font-bold">
                        <span className="px-3 py-1.5 rounded-lg ring-1 ring-gray-300 text-gray-700">نقداً</span>
                        <span className="px-3 py-1.5 rounded-lg bg-primary-700 text-white">بنكك</span>
                        <span className="px-3 py-1.5 rounded-lg ring-1 ring-gray-300 text-gray-700">تحويل بنكي</span>
                    </div>
                </div>
                <Field label="رقم العملية" value="20261208-4471" dir="ltr" />
                <p className="text-[11px] text-gray-600">سدد عن: الأقساط الأقدم استحقاقاً أولاً</p>
                <p className="rounded-lg bg-primary-700 text-white text-center text-sm font-bold py-2.5">تأكيد الدفع وإصدار الإيصال</p>
            </div>
        </Screen>
    );
}

/** The printed receipt: thin dashed rules, like the paper one. */
function ReceiptPaper({ className = '' }) {
    const row = 'flex items-center justify-between gap-4 py-1.5';
    return (
        <div className={`rounded-lg bg-white ring-1 ring-gray-300 shadow-md px-5 py-4 text-sm ${className}`}>
            <div className="flex items-center justify-between">
                <p className="font-extrabold text-gray-900">إيصال استلام مبلغ</p>
                <p className="text-xs text-gray-600">رقم الإيصال <span className="font-bold text-gray-900" dir="ltr">1042</span></p>
            </div>
            <p className="text-[11px] text-gray-600 mt-0.5">مدرسة النيلين النموذجية · 2026-2027</p>
            <div className="mt-3 border-t border-dashed border-gray-400 pt-2">
                <div className={row}><span className="text-gray-600">اسم الطالب</span><span className="font-bold text-gray-900">أحمد عثمان</span></div>
                <div className={row}><span className="text-gray-600">الصف</span><span className="text-gray-900">السادس الابتدائي</span></div>
                <div className={row}><span className="text-gray-600">طريقة الدفع</span><span className="text-gray-900">بنكك · <span dir="ltr">4471</span></span></div>
            </div>
            <div className="mt-1 border-t border-dashed border-gray-400 pt-2">
                <div className={row}><span className="text-gray-600">مبلغ هذه الدفعة</span><span className="font-extrabold text-gray-900" dir="ltr">45,000 ج.س</span></div>
                <div className={row}><span className="text-gray-600">المتبقي لهذا العام</span><span className="text-gray-900" dir="ltr">105,000 ج.س</span></div>
            </div>
            <div className="mt-2 border-t border-dashed border-gray-400 pt-2 flex items-center justify-between text-[11px] text-gray-600">
                <span>المستلم: أمين الصندوق</span>
                <span className="inline-flex items-center gap-1"><Printer className="w-3.5 h-3.5" aria-hidden /> طباعة الإيصال</span>
            </div>
        </div>
    );
}

function FeesScreen() {
    const rows = [
        ['القسط الأول', '30,000', 'مسدد', 'text-primary-800'],
        ['القسط الثاني', '30,000', 'متبقي 15,000', 'text-amber-800'],
        ['القسط الثالث', '30,000', 'مستحق', 'text-gray-700'],
        ['القسطان الرابع والخامس', '60,000', 'لم يحن', 'text-gray-600'],
    ];
    return (
        <Screen title="رسوم الطالب · أحمد عثمان">
            <div className="divide-y divide-dashed divide-gray-300 text-sm">
                {rows.map(([name, amount, state, tone]) => (
                    <div key={name} className="flex items-center justify-between gap-3 py-2">
                        <span className="text-gray-900">{name}</span>
                        <span className="flex items-center gap-4">
                            <span className="text-gray-700" dir="ltr">{amount}</span>
                            <span className={`w-24 text-left text-xs font-bold ${tone}`}>{state}</span>
                        </span>
                    </div>
                ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-center text-xs">
                <div className="rounded-lg bg-primary-50 py-2"><p className="text-primary-900">المدفوع</p><p className="font-extrabold text-primary-900" dir="ltr">45,000</p></div>
                <div className="rounded-lg bg-amber-50 py-2"><p className="text-amber-900">المتبقي</p><p className="font-extrabold text-amber-900" dir="ltr">105,000</p></div>
            </div>
        </Screen>
    );
}

function EnrolScreen() {
    return (
        <Screen title="طالب جديد">
            <div className="grid grid-cols-2 gap-3">
                <Field label="اسم الطالب" value="سارة محمد" />
                <Field label="كود الطالب" value="S-2207" dir="ltr" />
                <Field label="ولي الأمر" value="محمد الأمين" />
                <Field label="هاتف ولي الأمر" value="0912 000 000" dir="ltr" />
                <div className="col-span-2"><Field label="الصف" value="الأول المتوسط · 2026-2027" /></div>
            </div>
            <div className="mt-3 rounded-lg bg-primary-50 px-3 py-2 text-xs text-primary-900">
                أُضيفت رسوم الصف تلقائياً: 5 أقساط حسب خطة الرسوم.
            </div>
        </Screen>
    );
}

function ResultsScreen() {
    const rows = [['اللغة العربية', 'رُصدت'], ['الرياضيات', 'رُصدت'], ['العلوم', 'رُصدت'], ['اللغة الإنجليزية', 'رُصدت']];
    return (
        <Screen title="امتحان نهاية العام · الثالث المتوسط">
            <div className="divide-y divide-dashed divide-gray-300 text-sm">
                {rows.map(([subject, state]) => (
                    <div key={subject} className="flex items-center justify-between py-2">
                        <span className="text-gray-900">{subject}</span>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-primary-800">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden /> {state}
                        </span>
                    </div>
                ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-gray-600">الحالة: قيد المراجعة</span>
                <span className="rounded-lg bg-primary-700 text-white text-xs font-bold px-4 py-2">اعتماد النتائج</span>
            </div>
        </Screen>
    );
}

// ------------------------------------------------------------------ sections

const JOBS = [
    {
        n: 1, title: 'تسجيل طالب', screen: <EnrolScreen />,
        steps: ['يُدخل المسجّل بيانات الطالب وولي أمره.', 'يختار الصف في العام الدراسي.'],
        outcome: 'ملف الطالب وقيده جاهزان، ورسوم صفه مضافة من خطة الرسوم دون إدخال يدوي.',
    },
    {
        n: 2, title: 'تحصيل رسوم', screen: <FeesScreen />,
        steps: ['يسجّل المحاسب الدفعة نقداً أو ببنكك أو بالتحويل.', 'تُوزَّع على الأقساط الأقدم استحقاقاً، ويُطبع إيصال برقم متسلسل.'],
        outcome: 'يعرف المحاسب وولي الأمر المدفوع والمتبقي لكل قسط. الإيصال لا يُحذف، وإلغاؤه يُسجَّل بسببه ومن ألغاه.',
    },
    {
        n: 3, title: 'اعتماد النتائج', screen: <ResultsScreen />,
        steps: ['يرصد كل معلم درجات مادته.', 'تراجع الإدارة وتعتمد ثم تنشر.'],
        outcome: 'شهادات وكشوف نتائج جاهزة للطباعة، وتظهر لولي الأمر في البوابة بعد النشر.',
    },
];

function Job({ job, flip }) {
    return (
        <div className="grid lg:grid-cols-2 gap-8 lg:gap-14 items-center py-12 border-t border-dashed border-gray-300 first:border-t-0">
            <div className={flip ? 'lg:order-2' : ''}>
                <p className="text-sm font-bold text-primary-800">{job.n} / 3</p>
                <h3 className="mt-1 text-2xl font-extrabold text-gray-900">{job.title}</h3>
                <ol className="mt-4 space-y-2 text-gray-700">
                    {job.steps.map((s, i) => (
                        <li key={s} className="flex gap-3">
                            <span className="w-6 h-6 shrink-0 rounded-full bg-white ring-1 ring-gray-300 text-xs font-bold flex items-center justify-center">{i + 1}</span>
                            <span className="leading-7">{s}</span>
                        </li>
                    ))}
                </ol>
                <p className="mt-4 border-r-2 border-primary-700 pr-3 text-gray-900 leading-7">
                    <span className="font-bold">النتيجة: </span>{job.outcome}
                </p>
            </div>
            <div className={flip ? 'lg:order-1' : ''}>{job.screen}</div>
        </div>
    );
}

function PlansSummary() {
    const { plans, error } = usePublicPlans();
    return (
        <div className="rounded-2xl bg-white ring-1 ring-gray-200 p-6 sm:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-extrabold text-gray-900">الباقات</h2>
                    <p className="mt-1 text-gray-700">
                        كل الباقات تشمل إدارة المدرسة كاملة، وتختلف في عدد الطلاب والموظفين والإضافات. نرسل لك السعر خلال يوم عمل.
                    </p>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-bold">
                    <Link to="/pricing" className="text-primary-800 hover:underline">قارن الباقات</Link>
                    <Link to="/trial?type=quote" className="text-primary-800 hover:underline">اطلب تسعيرة</Link>
                </div>
            </div>
            {!error && plans.length > 0 && (
                <ul className="mt-5 grid sm:grid-cols-3 gap-3">
                    {plans.map((p) => (
                        <li key={p.id} className="rounded-xl border border-dashed border-gray-300 px-4 py-3">
                            <p className="font-bold text-gray-900">{p.name}</p>
                            {p.description && <p className="text-sm text-gray-600 leading-6">{p.description}</p>}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function TrialAction({ center = false }) {
    return (
        <div className={`flex flex-col gap-3 ${center ? 'items-center' : 'items-start'}`}>
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${center ? 'justify-center' : ''}`}>
                <Link to="/trial" className={btnPrimary}>
                    ابدأ تجربة {TRIAL_DAYS} يوماً <ArrowLeft className="w-4 h-4" aria-hidden />
                </Link>
                <span className="text-sm text-gray-700">نجهّز صفوف مدرستك خلال يوم عمل</span>
            </div>
            <Link to="/trial?type=demo" className="text-sm font-bold text-primary-800 hover:underline">
                أو اطلب عرضاً توضيحياً
            </Link>
        </div>
    );
}

function FaqItem({ q, a }) {
    const [open, setOpen] = useState(false);
    return (
        <div className="border-b border-dashed border-gray-300">
            <button className="w-full flex items-center justify-between gap-4 py-5 text-right" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
                <span className="font-bold text-gray-900">{q}</span>
                <ChevronDown className={`w-5 h-5 shrink-0 text-gray-600 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {open && <p className="pb-5 -mt-1 text-gray-700 leading-8">{a}</p>}
        </div>
    );
}

export default function ProductHome() {
    usePageTitle('');

    return (
        <SiteLayout>
            {/* Hero: the real job, a payment and its receipt */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-16 grid lg:grid-cols-2 gap-12 items-center">
                <div>
                    <p className="text-sm font-bold text-primary-800">نظام إدارة مدارس سوداني</p>
                    <h1 className="mt-3 text-4xl sm:text-5xl font-extrabold text-gray-900 leading-[1.25]">
                        من قيد الطالب
                        <br />
                        <span className="text-primary-800">حتى شهادته</span>
                    </h1>
                    <p className="mt-5 text-lg text-gray-700 leading-8 max-w-xl">
                        {PLATFORM_NAME} نظام لمدارس السودان: ملفات الطلاب والقيد السنوي، والرسوم بإيصالات مرقّمة نقداً أو ببنكك،
                        ورصد الدرجات واعتماد النتائج، ومسير الرواتب. بالعربية، من الهاتف أو الحاسوب.
                    </p>
                    <div className="mt-8"><TrialAction /></div>
                </div>
                <figure>
                    <div className="lg:pl-16">
                        <PaymentScreen />
                    </div>
                    <ReceiptPaper className="mt-4 sm:w-[22rem] sm:mr-auto lg:-mt-3" />
                    <figcaption className="mt-4 text-sm font-bold text-gray-800">
                        سجّل دفعة بنكك واطبع إيصالاً مرقّماً.
                    </figcaption>
                </figure>
            </section>

            {/* Strengths */}
            <section className="border-y border-dashed border-gray-300 bg-white">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {STRENGTHS.map(({ icon: Icon, text }) => (
                        <div key={text} className="flex items-center justify-center gap-2 text-gray-700 text-sm font-medium">
                            <Icon className="w-5 h-5 text-primary-700" aria-hidden /> {text}
                        </div>
                    ))}
                </div>
            </section>

            {/* Three jobs a school does */}
            <section id="features" className="scroll-mt-20 max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-8">
                <div className="max-w-2xl">
                    <p className="text-sm font-bold text-primary-800">ما يغطيه النظام</p>
                    <h2 className="mt-2 text-3xl font-extrabold text-gray-900">ثلاثة أعمال تقوم بها مدرستك كل يوم</h2>
                </div>
                <div className="mt-4">
                    {JOBS.map((job, i) => <Job key={job.n} job={job} flip={i % 2 === 1} />)}
                </div>
                <div className="mt-4 rounded-2xl bg-white ring-1 ring-gray-200 p-6">
                    <h3 className="font-bold text-gray-900">وفي النظام أيضاً</h3>
                    <ul className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
                        {ALSO.map(({ icon: Icon, title, text }) => (
                            <li key={title} className="flex gap-3">
                                <Icon className="w-5 h-5 mt-0.5 shrink-0 text-primary-700" aria-hidden />
                                <p className="text-sm leading-6"><span className="font-bold text-gray-900">{title}: </span><span className="text-gray-700">{text}</span></p>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            {/* Trust */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid md:grid-cols-3 gap-8">
                {[
                    { icon: Lock, title: 'بيانات معزولة لكل مدرسة', text: 'لا ترى أي مدرسة على المنصة شيئاً من بيانات غيرها.' },
                    { icon: ShieldCheck, title: 'نسخ احتياطي كل يوم', text: 'نحتفظ بنسخة يومية من بياناتك، واتصالك بالمنصة مشفّر دائماً.' },
                    { icon: Search, title: 'كل حركة لها أثر', text: 'إيصالات مرقّمة لا تُحذف، والإلغاء يُسجَّل بسببه ومن قام به.' },
                ].map(({ icon: Icon, title, text }) => (
                    <div key={title} className="flex gap-4">
                        <Icon className="w-6 h-6 text-primary-700 shrink-0" aria-hidden />
                        <div>
                            <h3 className="font-bold text-gray-900">{title}</h3>
                            <p className="mt-1 text-gray-700 leading-7 text-sm">{text}</p>
                        </div>
                    </div>
                ))}
            </section>

            {/* Plans, briefly */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-12">
                <PlansSummary />
            </section>

            {/* FAQ */}
            <section className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
                <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-6">أسئلة شائعة</h2>
                {FAQ.map((item) => <FaqItem key={item.q} {...item} />)}
            </section>

            {/* Next step */}
            <section className="border-t border-dashed border-gray-300 bg-white">
                <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
                    <h2 className="text-3xl font-extrabold text-gray-900">جرّبها على صفوف مدرستك</h2>
                    <p className="mt-3 text-gray-700 text-lg">تعمل عليها {TRIAL_DAYS} يوماً مجاناً، بلا بطاقة دفع، وتواصل ببياناتك نفسها إن اشتركت.</p>
                    <div className="mt-8"><TrialAction center /></div>
                </div>
            </section>
        </SiteLayout>
    );
}
