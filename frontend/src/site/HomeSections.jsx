/** Homepage sections that show live data: the plans and the schools. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import api from '../api';
import { usePublicPlans } from './Pricing';
import { formatMoney, LOCALE } from '../lib/format';
import SchoolCard from './SchoolCard';
import LoadError from '../components/common/LoadError';
import Reveal from '../components/common/Reveal';

function SectionHead({ title, text, link }) {
    return (
        <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
                <h2 className="mt-2 text-3xl font-extrabold text-gray-900">{title}</h2>
                {text && <p className="mt-2 text-gray-700 leading-7">{text}</p>}
            </div>
            {link && (
                <Link to={link.to} className="inline-flex items-center gap-1.5 text-sm font-bold text-primary-800 hover:underline">
                    {link.label} <ArrowLeft className="w-4 h-4" aria-hidden />
                </Link>
            )}
        </div>
    );
}

/** The active plans in brief, from the plan data; the full comparison is on /pricing. */
export function PricingSection() {
    const { plans, error, retry } = usePublicPlans();
    return (
        <section id="pricing" className="scroll-mt-20 border-b border-gray-200 bg-white">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
                <SectionHead
                    title="باقات المدارس"
                    text="كل الباقات تشمل إدارة المدرسة كاملة، وتختلف في عدد الطلاب والموظفين والإضافات."
                    link={{ to: '/pricing', label: 'قارن الأسعار وحدود كل باقة' }}
                />
                {error ? <div className="mt-6"><LoadError message="تعذر تحميل الباقات" onRetry={retry} /></div> : plans.length > 0 && (
                    <Reveal as="ul" className="mt-8 grid gap-4 md:grid-cols-3">
                        {plans.map((p) => (
                            <li key={p.id} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5">
                                <p className="font-bold text-gray-900">{p.name}</p>
                                <p className="mt-2 text-2xl font-extrabold text-gray-900">
                                    {Number(p.monthly_price) > 0 ? <>{formatMoney(p.monthly_price)} <span className="text-sm font-medium text-gray-700">ج.س شهرياً</span></> : 'السعر حسب الطلب'}
                                </p>
                                <p className="mt-1 text-sm text-gray-700">
                                    {p.max_students ? `حتى ${Number(p.max_students).toLocaleString(LOCALE)} طالب` : 'عدد الطلاب غير محدود'}
                                </p>
                            </li>
                        ))}
                    </Reveal>
                )}
            </div>
        </section>
    );
}

const SHOWN = 6;

export function SchoolsSection() {
    const [schools, setSchools] = useState(null);
    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getPublicSchools().then(setSchools).catch(() => setFailed(true)); };
    useEffect(load, []);

    // Nothing published yet: no empty section on the homepage.
    if (schools && schools.length === 0) return null;

    return (
        <section id="schools" className="scroll-mt-20 max-w-6xl mx-auto px-4 sm:px-6 py-16">
            <SectionHead
                title="دليل المدارس"
                text="اختر مدرسة للاطلاع على مراحلها والتواصل معها بشأن التسجيل."
                link={schools && schools.length > SHOWN ? { to: '/schools', label: `كل المدارس (${schools.length})` } : { to: '/schools', label: 'عرض الدليل' }}
            />
            {failed ? (
                <LoadError message="تعذر تحميل قائمة المدارس" onRetry={load} />
            ) : !schools ? (
                <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-primary-600" /></div>
            ) : (
                <Reveal className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {schools.slice(0, SHOWN).map((s) => <SchoolCard key={s.slug} school={s} />)}
                </Reveal>
            )}
        </section>
    );
}
