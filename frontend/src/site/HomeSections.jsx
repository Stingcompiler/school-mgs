/** Homepage sections that show live data: the plans and the schools. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import api from '../api';
import { PlanCards } from './Pricing';
import SchoolCard from './SchoolCard';
import LoadError from '../components/common/LoadError';
import Reveal from '../components/common/Reveal';

function SectionHead({ eyebrow, title, text, link }) {
    return (
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div className="max-w-2xl">
                <p className="text-sm font-bold text-primary-800">{eyebrow}</p>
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

export function PricingSection() {
    return (
        <section id="pricing" className="scroll-mt-20 border-y border-dashed border-gray-300 bg-white">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16">
                <SectionHead
                    eyebrow="الأسعار"
                    title="ادفع على قدر مدرستك"
                    text="كل الباقات تشمل إدارة المدرسة كاملة، وتختلف في عدد الطلاب والموظفين والإضافات."
                    link={{ to: '/pricing', label: 'تفاصيل الباقات' }}
                />
                <Reveal><PlanCards /></Reveal>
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
                eyebrow="المدارس"
                title="مدارس على المنصة"
                text="مدارس نشرت صفحتها التعريفية: التعريف بالمدرسة، والتسجيل، والتواصل معها مباشرة."
                link={schools && schools.length > SHOWN ? { to: '/schools', label: `كل المدارس (${schools.length})` } : { to: '/schools', label: 'دليل المدارس' }}
            />
            {failed ? (
                <LoadError message="تعذر تحميل قائمة المدارس" onRetry={load} />
            ) : !schools ? (
                <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-primary-600" /></div>
            ) : (
                <Reveal className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {schools.slice(0, SHOWN).map((s) => <SchoolCard key={s.slug} school={s} />)}
                </Reveal>
            )}
        </section>
    );
}
