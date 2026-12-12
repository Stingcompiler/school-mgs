import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowLeft, ChevronDown, Printer,
} from 'lucide-react';
import SiteLayout, { btnPrimary, usePageTitle } from './SiteLayout';
import { PricingSection, SchoolsSection } from './HomeSections';
import { PLATFORM_NAME, TRIAL_DAYS } from '../lib/brand';
import { LOCALE } from '../lib/format';

// Every screen on this page is a drawing of the real screen, filled with made-up data.
const SAMPLE_NOTE = 'مثال توضيحي ببيانات افتراضية';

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

/** The printed receipt: thin dashed rules, like the paper one. */
function ReceiptPaper() {
    const row = 'flex items-center justify-between gap-4 py-1.5';
    return (
        <div className="rounded-md bg-white border border-gray-300 px-5 py-4 text-sm">
            <div className="flex items-center justify-between">
                <p className="font-extrabold text-gray-900">إيصال استلام مبلغ</p>
                <p className="text-xs text-gray-600">رقم الإيصال <span className="font-bold text-gray-900" dir="ltr">1042</span></p>
            </div>
            <p className="text-[11px] text-gray-600 mt-0.5">مدرسة النيلين النموذجية · <bdi>2026–2027</bdi></p>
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

function TrialAction({ center = false }) {
    return (
        <div className={`flex flex-col gap-3 ${center ? 'items-center' : 'items-start'}`}>
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${center ? 'justify-center' : ''}`}>
                <Link to="/trial" className={btnPrimary}>
                    اطلب تجربة {TRIAL_DAYS.toLocaleString(LOCALE)} يوماً <ArrowLeft className="w-4 h-4" aria-hidden />
                </Link>
                <span className="text-sm text-gray-700">نجهّز صفوف مدرستك خلال يوم عمل</span>
            </div>
            <Link to="/trial?type=demo" className="text-sm font-bold text-primary-800 hover:underline">
                اطلب عرضاً توضيحياً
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
            {/* Opens smoothly to the answer's own height. */}
            <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`} aria-hidden={!open}>
                <div className="overflow-hidden">
                    <p className="pb-5 -mt-1 text-gray-700 leading-8">{a}</p>
                </div>
            </div>
        </div>
    );
}

export default function ProductHome() {
    usePageTitle('');

    return (
        <SiteLayout>
            {/* Sample school receipt */}
            <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-7 pb-12 lg:pt-16 grid lg:grid-cols-2 gap-6 lg:gap-12 items-center">
                <div>
                    <p className="text-sm font-bold text-primary-800">إدارة المدارس السودانية</p>
                    <h1 className="mt-3 text-4xl sm:text-5xl font-extrabold text-gray-900 leading-[1.25]">
                        من قيد الطالب
                        <br />
                        <span className="text-primary-800">حتى شهادته</span>
                    </h1>
                    <p className="mt-5 text-lg text-gray-700 leading-8 max-w-xl">
                        سجّل الطلاب، وحصّل الرسوم نقداً أو عبر بنكك، وانشر النتائج لأولياء الأمور. تعمل منصة {PLATFORM_NAME} بالعربية على الهاتف والحاسوب.
                    </p>
                    <div className="mt-5"><TrialAction /></div>
                </div>
                <figure>
                    <figcaption className="mb-2 text-xs text-gray-600">{SAMPLE_NOTE}</figcaption>
                    <ReceiptPaper />
                </figure>
            </section>

            <section id="features" className="scroll-mt-20 border-y border-gray-200 bg-white">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
                    <h2 className="text-2xl font-bold text-gray-900">عمل المدرسة خلال العام</h2>
                    <dl className="mt-5 grid gap-6 md:grid-cols-3">
                        {[
                            ['تسجيل الطلاب', 'قيّد الطالب في صفه لتُضاف أقساط العام إلى ملفه.'],
                            ['تحصيل الرسوم', 'سجّل الدفعة واطبع إيصالاً يبيّن المدفوع والرصيد المتبقي.'],
                            ['إعلان النتائج', 'يرصد المعلم درجات مادته، وتعتمد الإدارة النتائج وتنشرها للأسرة.'],
                        ].map(([title, body]) => <div key={title}>
                            <dt className="font-bold text-gray-900">{title}</dt>
                            <dd className="mt-1 leading-7 text-gray-700">{body}</dd>
                        </div>)}
                    </dl>
                </div>
            </section>

            <PricingSection />
            <SchoolsSection />

            {/* FAQ */}
            <section className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
                <h2 className="text-3xl font-extrabold text-gray-900 text-center mb-6">أسئلة شائعة</h2>
                {FAQ.map((item) => <FaqItem key={item.q} {...item} />)}
            </section>

            {/* Next step */}
            <section className="border-t border-dashed border-gray-300 bg-white">
                <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center">
                    <h2 className="text-3xl font-extrabold text-gray-900">جرّبها على صفوف مدرستك</h2>
                    <p className="mt-3 text-gray-700 text-lg">جرّب المنصة مجاناً دون بطاقة دفع. عند الاشتراك تواصل العمل بالبيانات نفسها.</p>
                    <div className="mt-8"><TrialAction center /></div>
                </div>
            </section>
        </SiteLayout>
    );
}
