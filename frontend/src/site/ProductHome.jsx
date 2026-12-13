import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import SiteLayout, { usePageTitle } from './SiteLayout';
import { PricingSection, SchoolsSection } from './HomeSections';
import Hero from './home/Hero';
import RoleScreens from './home/RoleScreens';
import { BuiltForSudan, ClosingBand, FactsStrip, YearTimeline } from './home/Sections';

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
            <Hero />
            <FactsStrip />
            <RoleScreens />
            <YearTimeline />
            <BuiltForSudan />
            <PricingSection />
            <SchoolsSection />
            <section className="max-w-3xl mx-auto px-4 sm:px-6 py-16">
                <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900 text-center mb-8">أسئلة شائعة</h2>
                {FAQ.map((item) => <FaqItem key={item.q} {...item} />)}
            </section>
            <ClosingBand />
        </SiteLayout>
    );
}
