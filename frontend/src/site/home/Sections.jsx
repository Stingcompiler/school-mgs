import { Link } from 'react-router-dom';
import {
    ArrowLeft, Banknote, CalendarCheck, ClipboardList, FileText, GraduationCap, KeyRound, Languages, MessageCircle,
    Printer, Receipt, Smartphone, Users, Wallet, WifiOff,
} from 'lucide-react';
import Reveal from '../../components/common/Reveal';
import { TRIAL_DAYS } from '../../lib/brand';

/** Four facts under the hero: what a school gets on day one. */
export function FactsStrip() {
    const facts = [
        [Receipt, 'إيصالات مرقّمة', 'تُطبع أو تُرسل لولي الأمر على واتساب، والمبلغ مكتوب بالحروف.'],
        [WifiOff, 'عند انقطاع الإنترنت', 'تعرض آخر البيانات المحفوظة، ويُحفظ رصد الدرجات حتى يعود الاتصال.'],
        [Users, 'بوابة لأولياء الأمور', 'الرسوم والقسط القادم والإيصالات والنتائج على هاتف الأسرة.'],
        [KeyRound, 'صلاحيات لكل دور', 'المحاسب والمسجّل والمعلم ومدير المرحلة، كلٌّ يرى عمله فقط.'],
    ];
    return (
        <section className="border-b border-gray-200">
            <Reveal className="max-w-6xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-2 gap-x-5 gap-y-7 lg:grid-cols-4">
                {facts.map(([Icon, title, text]) => (
                    <div key={title}>
                        <Icon className="w-6 h-6 text-primary-700" aria-hidden />
                        <h3 className="mt-3 font-bold text-gray-900">{title}</h3>
                        <p className="mt-1 text-sm leading-6 text-gray-700">{text}</p>
                    </div>
                ))}
            </Reveal>
        </section>
    );
}

/** The school year, step by step, as the platform follows it. */
export function YearTimeline() {
    const steps = [
        [ClipboardList, 'القيد', 'ملف الطالب وقيده في صفه، وتُضاف أقساط العام من خطة الرسوم.'],
        [Wallet, 'الرسوم', 'دفعات نقداً أو ببنكك أو تحويلاً، وخصومات الإخوة، ومتأخرات كل أسرة.'],
        [CalendarCheck, 'الامتحانات', 'يرصد كل معلم مادته، وتراجع الإدارة الكشف وتعتمده.'],
        [GraduationCap, 'النتائج', 'شهادة لكل طالب بترتيبه في مساره، وتُنشر لأولياء الأمور.'],
        [Banknote, 'الرواتب', 'كشف شهري بالبدلات والخصومات والسلف، يُعتمد ثم يُصرف.'],
    ];
    return (
        <section className="border-b border-gray-200">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
                <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900">العام الدراسي في مكان واحد</h2>
                <p className="mt-3 max-w-2xl text-lg leading-8 text-gray-700">من أول يوم تسجيل حتى آخر كشف رواتب، كل خطوة تبني على ما قبلها.</p>
                <Reveal as="ol" className="mt-10 grid gap-6 md:grid-cols-5 md:gap-4">
                    {steps.map(([Icon, title, text], i) => (
                        <li key={title} className="relative flex gap-4 md:block">
                            {/* The thread between steps carries the order of the year. */}
                            <div className="flex flex-col items-center md:flex-row md:items-center">
                                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary-700 text-white">
                                    <Icon className="w-5 h-5" aria-hidden />
                                </span>
                                {i < steps.length - 1 && <span aria-hidden className="mt-2 w-px flex-1 bg-gray-300 md:mt-0 md:ms-3 md:h-px md:w-auto md:flex-1" />}
                            </div>
                            <div className="pb-2 md:mt-4">
                                <p className="text-xs font-bold text-primary-700">الخطوة {i + 1}</p>
                                <h3 className="font-bold text-gray-900">{title}</h3>
                                <p className="mt-1 text-sm leading-7 text-gray-700">{text}</p>
                            </div>
                        </li>
                    ))}
                </Reveal>
            </div>
        </section>
    );
}

/** What is built around how schools in Sudan work. */
export function BuiltForSudan() {
    const items = [
        [Languages, 'يفهم الكتابة كما تُكتب', '«احمد» تجد «أحمد»، و«امنه» تجد «آمنة»، والأرقام العربية ٠٩١٢ تُقرأ كما هي.'],
        [MessageCircle, 'واتساب في كل مكان', 'إرسال الإيصال، وتذكير الأسرة بالمتأخرات، وروابط التواصل مع المدرسة.'],
        [Users, 'الأسرة قبل الطالب', 'الإخوة في شاشة واحدة بما على كل منهم، وخصم بنسبة على أقساط العام.'],
        [Smartphone, 'مصمّم للهاتف', 'كل شاشة تعمل على هاتف عادي وبيانات جوال محدودة.'],
        [Printer, 'مطبوعات صادقة', 'كشف الدرجات والرواتب يُطبع «مسودة — غير معتمد» حتى يُعتمد، وبأماكن للتوقيع.'],
        [FileText, 'إقفال الصندوق يومياً', 'مجموع اليوم لكل طريقة دفع، والمُلغى محسوب وحده.'],
    ];
    return (
        <section className="border-b border-gray-200 bg-white">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
                <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900">صُنعت لمدارس السودان</h2>
                <p className="mt-3 max-w-2xl text-lg leading-8 text-gray-700">تفاصيل يحتاجها مكتب المدرسة كل يوم، في الشاشات نفسها.</p>
                <Reveal className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map(([Icon, title, text]) => (
                        <div key={title} className="flex gap-4">
                            <Icon className="mt-1 w-6 h-6 shrink-0 text-primary-700" aria-hidden />
                            <div>
                                <h3 className="font-bold text-gray-900">{title}</h3>
                                <p className="mt-1 leading-7 text-gray-700">{text}</p>
                            </div>
                        </div>
                    ))}
                </Reveal>
            </div>
        </section>
    );
}

/** The last word on the page: the next step, on the brand colour. */
export function ClosingBand() {
    return (
        <section className="bg-primary-900 text-white">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 py-16 lg:py-20 text-center">
                <h2 className="text-3xl sm:text-4xl font-extrabold">جرّبها على صفوف مدرستك</h2>
                <p className="mt-4 text-lg leading-8 text-white/85">
                    {TRIAL_DAYS} يوماً مجاناً دون بطاقة دفع. نجهّز صفوف مدرستك خلال يوم عمل، وتواصل بالبيانات نفسها عند الاشتراك.
                </p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                    <Link to="/trial" className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 font-bold text-primary-900 hover:bg-primary-50">
                        اطلب تجربة مجانية <ArrowLeft className="w-4 h-4" aria-hidden />
                    </Link>
                    <Link to="/trial?type=demo" className="inline-flex items-center rounded-xl px-6 py-3 font-bold text-white ring-1 ring-white/50 hover:bg-white/10">
                        اطلب عرضاً توضيحياً
                    </Link>
                </div>
            </div>
        </section>
    );
}
