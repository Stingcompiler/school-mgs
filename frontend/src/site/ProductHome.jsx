import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowLeft, BadgeCheck, Banknote, CalendarCheck, CheckCircle2, ChevronDown, ClipboardList, Cloud,
    FileSpreadsheet, GraduationCap, Languages, Lock, Rocket, Search, ShieldCheck, Smartphone, UserCog, Users, Wallet,
} from 'lucide-react';
import SiteLayout, { btnGhost, btnPrimary, usePageTitle } from './SiteLayout';
import { PlanCards } from './Pricing';
import { PLATFORM_NAME, TRIAL_DAYS } from '../lib/brand';

const FEATURES = [
    {
        icon: Users, title: 'شؤون الطلاب والتسجيل',
        text: 'ملف كامل لكل طالب وولي أمره، والتسجيل السنوي في الصفوف، وترحيل الطلاب إلى العام الجديد بضغطة.',
    },
    {
        icon: Banknote, title: 'الرسوم والتحصيل',
        text: 'خطط رسوم وأقساط لكل صف، وإيصالات مرقّمة نقداً أو ببنكك أو بالتحويل، وتقرير المتأخرات لكل طالب.',
    },
    {
        icon: FileSpreadsheet, title: 'الامتحانات والشهادات',
        text: 'المعلم يرصد درجات مادته، والإدارة تعتمد، ثم تُطبع الشهادات وكشوف النتائج جاهزة.',
    },
    {
        icon: Wallet, title: 'المصروفات والرواتب',
        text: 'مصروفات المدرسة بتصنيفاتها، وسلف الموظفين، ومسير رواتب شهري، وملخص خزينة يوضح أين ذهب كل جنيه.',
    },
    {
        icon: UserCog, title: 'صلاحيات لكل دور',
        text: 'المدير والمسجّل والمحاسب والشؤون الأكاديمية والمعلم: كلٌّ يرى ما يخصه فقط، بحساب خاص به.',
    },
    {
        icon: ClipboardList, title: 'لوحة تحكم واضحة',
        text: 'أعداد الطلاب والتحصيل والمتأخرات والمصروفات في لمحة، لتتخذ القرار من رقم لا من تخمين.',
    },
];

const STRENGTHS = [
    { icon: Languages, text: 'عربي بالكامل' },
    { icon: Banknote, text: 'بالجنيه السوداني' },
    { icon: Smartphone, text: 'يعمل على الهاتف' },
    { icon: Cloud, text: 'بلا تثبيت ولا خوادم' },
    { icon: ShieldCheck, text: 'نسخ احتياطي يومي' },
];

const STEPS = [
    { icon: CalendarCheck, title: 'احجز تجربتك', text: 'املأ نموذجاً قصيراً بمعلومات مدرستك. يأخذ دقيقة واحدة.' },
    { icon: Rocket, title: 'نجهّز مدرستك', text: 'نُعد نسخة مدرستك بصفوفها ومراحلها، ونسلّمك بيانات الدخول خلال يوم عمل.' },
    { icon: BadgeCheck, title: `جرّب ${TRIAL_DAYS} يوماً مجاناً`, text: 'أدخل طلابك ورسومك واعمل كالمعتاد. إن أعجبك، اختر باقتك وواصل ببياناتك نفسها.' },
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
        a: 'نعم. الباقات تختلف بعدد الطلاب والموظفين، من الروضة حتى الثانوي، ونقدّم باقة خاصة للمجمّعات الكبيرة.',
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

function HeroMockup() {
    const bars = [38, 55, 46, 70, 62, 84, 76];
    return (
        <div className="relative">
            <div className="absolute -inset-6 bg-gradient-to-tr from-primary-200/50 via-sky-200/40 to-transparent blur-2xl rounded-[3rem]" aria-hidden />
            <div className="relative rounded-2xl bg-white shadow-2xl shadow-primary-900/10 ring-1 ring-gray-200/80 overflow-hidden">
                <div className="flex items-center gap-1.5 px-4 py-3 border-b border-gray-100 bg-gray-50/80">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-300" />
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-300" />
                    <span className="w-2.5 h-2.5 rounded-full bg-green-300" />
                    <span className="mr-3 text-[11px] text-gray-400">لوحة التحكم · مدرستك</span>
                </div>
                <div className="p-4 sm:p-5 space-y-4">
                    <div className="grid grid-cols-3 gap-3">
                        {[
                            ['الطلاب', '٤٨٢', 'bg-primary-50 text-primary-700'],
                            ['المحصّل هذا الشهر', '١٢٫٤ م', 'bg-sky-50 text-sky-700'],
                            ['المتأخرات', '٣١', 'bg-amber-50 text-amber-700'],
                        ].map(([label, value, tone]) => (
                            <div key={label} className={`rounded-xl p-3 ${tone}`}>
                                <p className="text-[11px] opacity-80">{label}</p>
                                <p className="text-xl font-extrabold mt-1">{value}</p>
                            </div>
                        ))}
                    </div>
                    <div className="rounded-xl border border-gray-100 p-3">
                        <p className="text-xs text-gray-500 mb-3">التحصيل الأسبوعي</p>
                        <div className="flex items-end gap-2 h-24">
                            {bars.map((h, i) => (
                                <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-primary-600 to-primary-400" style={{ height: `${h}%` }} />
                            ))}
                        </div>
                    </div>
                    <div className="space-y-2">
                        {[['إيصال #1042 · بنكك', '٤٥٬٠٠٠'], ['إيصال #1041 · نقداً', '٢٠٬٠٠٠']].map(([t, v]) => (
                            <div key={t} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-xs">
                                <span className="text-gray-600">{t}</span>
                                <span className="font-bold text-primary-700">{v} ج.س</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
            <div className="absolute -bottom-5 -right-3 sm:-right-6 bg-white rounded-xl shadow-xl ring-1 ring-gray-100 px-4 py-3 flex items-center gap-3">
                <span className="w-9 h-9 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center"><GraduationCap className="w-5 h-5" /></span>
                <div>
                    <p className="text-xs text-gray-500">اعتُمدت النتائج</p>
                    <p className="text-sm font-bold text-gray-800">الصف الثالث الثانوي</p>
                </div>
            </div>
        </div>
    );
}

function FaqItem({ q, a }) {
    const [open, setOpen] = useState(false);
    return (
        <div className="border-b border-gray-100">
            <button className="w-full flex items-center justify-between gap-4 py-5 text-right" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
                <span className="font-bold text-gray-800">{q}</span>
                <ChevronDown className={`w-5 h-5 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && <p className="pb-5 -mt-1 text-gray-600 leading-8">{a}</p>}
        </div>
    );
}

export default function ProductHome() {
    usePageTitle('');

    return (
        <SiteLayout>
            {/* Hero */}
            <section className="relative overflow-hidden bg-gradient-to-b from-primary-50/80 via-white to-white">
                <div className="absolute inset-0 site-grid" aria-hidden />
                <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-20 lg:pt-20 grid lg:grid-cols-2 gap-14 items-center">
                    <div className="animate-fadeIn">
                        <span className="inline-flex items-center gap-2 rounded-full bg-white ring-1 ring-primary-200 px-3 py-1 text-xs font-bold text-primary-700">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary-500" /> نظام إدارة مدارس سوداني
                        </span>
                        <h1 className="mt-5 text-4xl sm:text-5xl font-extrabold text-gray-900 leading-[1.25]">
                            إدارة مدرستك كلها
                            <br />
                            <span className="bg-gradient-to-l from-primary-600 to-sky-600 bg-clip-text text-transparent">في مكان واحد</span>
                        </h1>
                        <p className="mt-5 text-lg text-gray-600 leading-8 max-w-xl">
                            {PLATFORM_NAME} تجمع الطلاب والرسوم والامتحانات والرواتب في منصة واحدة بالعربية،
                            مصممة لمدارس السودان، تعمل من الهاتف أو الحاسوب دون أي تثبيت.
                        </p>
                        <div className="mt-8 flex flex-wrap gap-3">
                            <Link to="/trial" className={btnPrimary}>
                                ابدأ تجربتك المجانية <ArrowLeft className="w-4 h-4" />
                            </Link>
                            <Link to="/trial?type=demo" className={btnGhost}>اطلب عرضاً توضيحياً</Link>
                        </div>
                        <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-gray-500">
                            {[`${TRIAL_DAYS} يوماً مجاناً`, 'بلا بطاقة دفع', 'نجهّز مدرستك لك'].map((t) => (
                                <li key={t} className="flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-primary-600" /> {t}</li>
                            ))}
                        </ul>
                    </div>
                    <HeroMockup />
                </div>
            </section>

            {/* Strengths */}
            <section className="border-y border-gray-100 bg-white">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    {STRENGTHS.map(({ icon: Icon, text }) => (
                        <div key={text} className="flex items-center justify-center gap-2 text-gray-600 text-sm font-medium">
                            <Icon className="w-5 h-5 text-primary-600" /> {text}
                        </div>
                    ))}
                </div>
            </section>

            {/* Features */}
            <section id="features" className="scroll-mt-20 max-w-6xl mx-auto px-4 sm:px-6 py-20">
                <div className="text-center max-w-2xl mx-auto">
                    <p className="text-primary-700 font-bold text-sm">كل ما تحتاجه المدرسة</p>
                    <h2 className="mt-2 text-3xl font-extrabold text-gray-900">من التسجيل حتى الشهادة</h2>
                    <p className="mt-3 text-gray-600 leading-8">بدلاً من الدفاتر وملفات الإكسل المتفرقة، كل عمل المدرسة اليومي في نظام واحد مترابط.</p>
                </div>
                <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {FEATURES.map(({ icon: Icon, title, text }) => (
                        <div key={title} className="group rounded-2xl border border-gray-100 bg-white p-6 hover:border-primary-200 hover:shadow-xl hover:shadow-primary-900/5 transition-all">
                            <span className="w-12 h-12 rounded-xl bg-primary-50 text-primary-700 flex items-center justify-center group-hover:gradient-primary group-hover:text-white transition-colors">
                                <Icon className="w-6 h-6" />
                            </span>
                            <h3 className="mt-4 font-bold text-lg text-gray-900">{title}</h3>
                            <p className="mt-2 text-gray-600 leading-7 text-sm">{text}</p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Trust */}
            <section className="bg-gray-950 text-white">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 grid md:grid-cols-3 gap-8">
                    {[
                        { icon: Lock, title: 'كل مدرسة في عالمها', text: 'بيانات مدرستك معزولة تماماً عن أي مدرسة أخرى على المنصة.' },
                        { icon: ShieldCheck, title: 'نسخ احتياطي كل يوم', text: 'نحتفظ بنسخة يومية من بياناتك، واتصالك بالمنصة مشفّر دائماً.' },
                        { icon: Search, title: 'كل حركة لها أثر', text: 'إيصالات مرقّمة لا تُحذف، والإلغاء يُسجَّل بسببه ومن قام به.' },
                    ].map(({ icon: Icon, title, text }) => (
                        <div key={title} className="flex gap-4">
                            <Icon className="w-7 h-7 text-primary-400 shrink-0" />
                            <div>
                                <h3 className="font-bold text-lg">{title}</h3>
                                <p className="mt-1 text-gray-400 leading-7 text-sm">{text}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {/* How it works */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 py-20">
                <div className="text-center">
                    <p className="text-primary-700 font-bold text-sm">كيف تبدأ</p>
                    <h2 className="mt-2 text-3xl font-extrabold text-gray-900">ثلاث خطوات وتعمل مدرستك</h2>
                </div>
                <div className="mt-12 grid md:grid-cols-3 gap-6">
                    {STEPS.map(({ icon: Icon, title, text }, i) => (
                        <div key={title} className="relative rounded-2xl bg-gradient-to-b from-primary-50 to-white p-6 ring-1 ring-primary-100">
                            <span className="absolute top-5 left-5 text-5xl font-extrabold text-primary-100">{i + 1}</span>
                            <Icon className="w-9 h-9 text-primary-600" />
                            <h3 className="mt-4 font-bold text-lg text-gray-900">{title}</h3>
                            <p className="mt-2 text-gray-600 leading-7 text-sm">{text}</p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Pricing preview */}
            <section className="bg-gradient-to-b from-white to-primary-50/60">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
                    <div className="text-center mb-12">
                        <p className="text-primary-700 font-bold text-sm">الباقات</p>
                        <h2 className="mt-2 text-3xl font-extrabold text-gray-900">باقة تناسب حجم مدرستك</h2>
                        <p className="mt-3 text-gray-600">كل الباقات تشمل كل مزايا إدارة المدرسة؛ وتختلف في عدد الطلاب والموظفين والصفحة التعريفية.</p>
                    </div>
                    <PlanCards />
                </div>
            </section>

            {/* FAQ */}
            <section className="max-w-3xl mx-auto px-4 sm:px-6 py-20">
                <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-8">أسئلة شائعة</h2>
                {FAQ.map((item) => <FaqItem key={item.q} {...item} />)}
            </section>

            {/* CTA */}
            <section className="px-4 sm:px-6 pb-20">
                <div className="max-w-5xl mx-auto rounded-3xl gradient-hero text-white p-10 sm:p-14 text-center relative overflow-hidden">
                    <div className="absolute inset-0 site-grid opacity-20" aria-hidden />
                    <div className="relative">
                        <h2 className="text-3xl font-extrabold">جاهز تنظّم مدرستك؟</h2>
                        <p className="mt-3 text-primary-100 text-lg">احجز تجربتك المجانية اليوم، ونتواصل معك خلال يوم عمل.</p>
                        <div className="mt-8 flex flex-wrap justify-center gap-3">
                            <Link to="/trial" className="inline-flex items-center gap-2 px-7 py-3 rounded-xl bg-white text-primary-800 font-bold hover:bg-primary-50 transition-colors">
                                احجز تجربة مجانية <ArrowLeft className="w-4 h-4" />
                            </Link>
                            <Link to="/contact" className="inline-flex items-center gap-2 px-7 py-3 rounded-xl ring-1 ring-white/40 text-white font-bold hover:bg-white/10 transition-colors">
                                لديك سؤال؟
                            </Link>
                        </div>
                    </div>
                </div>
            </section>
        </SiteLayout>
    );
}
