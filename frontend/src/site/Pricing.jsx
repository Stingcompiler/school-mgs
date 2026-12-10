import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';
import api from '../api';
import SiteLayout, { PageHero, usePageTitle } from './SiteLayout';
import { formatMoney } from '../lib/format';
import { TRIAL_DAYS } from '../lib/brand';

const INCLUDED = [
    'شؤون الطلاب والتسجيل والترحيل',
    'الرسوم والأقساط والإيصالات',
    'الامتحانات والشهادات',
    'المصروفات والرواتب',
    'صلاحيات لكل دور',
    'نسخ احتياطي يومي',
    'الدعم والتدريب عند البداية',
];

let cache = null;

/** Active plans and Sudan's states, fetched once per page load. */
export function usePublicPlans() {
    const [data, setData] = useState(cache);
    const [error, setError] = useState(false);
    useEffect(() => {
        if (cache) return;
        api.getPublicPlans().then((res) => { cache = res; setData(res); }).catch(() => setError(true));
    }, []);
    return { plans: data?.plans || [], states: data?.states || [], loading: !data && !error, error };
}

const limit = (value, unit) => (value ? `حتى ${value.toLocaleString('ar-SD')} ${unit}` : `${unit} بلا حد`);

export function PlanCards() {
    const { plans, loading, error } = usePublicPlans();

    if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-primary-600" /></div>;
    if (error || !plans.length) {
        return (
            <div className="text-center text-gray-600">
                الأسعار حسب حجم مدرستك. <Link to="/contact" className="text-primary-700 font-bold">تواصل معنا</Link> لعرض سعر.
            </div>
        );
    }

    // The middle plan of three (or the second) is the one most schools pick.
    const featured = plans.length >= 3 ? Math.floor(plans.length / 2) : plans.length - 1;

    return (
        <div className={`grid gap-6 items-stretch ${plans.length >= 3 ? 'lg:grid-cols-3' : 'md:grid-cols-2'} max-w-5xl mx-auto`}>
            {plans.map((plan, i) => {
                const highlight = i === featured && plans.length > 1;
                const price = Number(plan.monthly_price);
                return (
                    <div key={plan.id} className={`relative rounded-2xl p-7 flex flex-col bg-white ${highlight ? 'ring-2 ring-primary-500 shadow-2xl shadow-primary-900/10 lg:-translate-y-2' : 'ring-1 ring-gray-200'}`}>
                        {highlight && (
                            <span className="absolute -top-3 right-6 rounded-full gradient-primary text-white text-xs font-bold px-3 py-1">نوصي بها</span>
                        )}
                        <h3 className="text-xl font-extrabold text-gray-900">{plan.name}</h3>
                        {plan.description && <p className="mt-1 text-sm text-gray-500 leading-6">{plan.description}</p>}
                        <div className="mt-5">
                            {price > 0 ? (
                                <p>
                                    <span className="text-3xl font-extrabold text-gray-900">{formatMoney(price)}</span>
                                    <span className="text-gray-500 text-sm"> ج.س / شهرياً</span>
                                </p>
                            ) : (
                                <p className="text-2xl font-extrabold text-gray-900">السعر حسب الطلب</p>
                            )}
                        </div>
                        <ul className="mt-5 space-y-2 text-sm text-gray-700">
                            <li className="flex gap-2"><Check className="w-4 h-4 mt-0.5 text-primary-600 shrink-0" /> {limit(plan.max_students, 'طالب')}</li>
                            <li className="flex gap-2"><Check className="w-4 h-4 mt-0.5 text-primary-600 shrink-0" /> {limit(plan.max_staff, 'حساب موظف')}</li>
                            <li className="flex gap-2"><Check className="w-4 h-4 mt-0.5 text-primary-600 shrink-0" /> كل مزايا إدارة المدرسة</li>
                            <li className={`flex gap-2 ${plan.includes_page ? '' : 'text-gray-400'}`}>
                                <Check className={`w-4 h-4 mt-0.5 shrink-0 ${plan.includes_page ? 'text-primary-600' : 'text-gray-300'}`} />
                                {plan.includes_page ? 'صفحة تعريفية للمدرسة برابطها الخاص' : 'الصفحة التعريفية: إضافة اختيارية'}
                            </li>
                            <li className={`flex gap-2 ${plan.includes_portal ? '' : 'text-gray-400'}`}>
                                <Check className={`w-4 h-4 mt-0.5 shrink-0 ${plan.includes_portal ? 'text-primary-600' : 'text-gray-300'}`} />
                                {plan.includes_portal ? 'بوابة أولياء الأمور: الرسوم والإيصالات' : 'بوابة أولياء الأمور: إضافة اختيارية'}
                            </li>
                            {plan.includes_multi_school && (
                                <li className="flex gap-2"><Check className="w-4 h-4 mt-0.5 text-primary-600 shrink-0" /> إدارة أكثر من مدرسة من حساب واحد، مع لوحة تجمع أرقامها</li>
                            )}
                        </ul>
                        <div className="mt-auto pt-7 space-y-2">
                            <Link to={`/trial?plan=${plan.id}`}
                                className={`block text-center rounded-xl py-3 font-bold transition-all ${highlight ? 'gradient-primary text-white shadow-lg shadow-primary-600/25' : 'bg-primary-50 text-primary-800 hover:bg-primary-100'}`}>
                                ابدأ تجربة {TRIAL_DAYS} يوماً
                            </Link>
                            <Link to={`/trial?type=quote&plan=${plan.id}`}
                                className="block text-center rounded-xl py-2.5 text-sm font-bold text-primary-700 ring-1 ring-primary-200 hover:bg-primary-50 transition-colors">
                                اطلب تسعيرة لهذه الباقة
                            </Link>
                            <p className="text-center text-xs text-gray-400">نرسل لك السعر خلال يوم عمل</p>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export default function Pricing() {
    usePageTitle('الأسعار والباقات');
    return (
        <SiteLayout>
            <PageHero eyebrow="الأسعار والباقات" title="ادفع على قدر مدرستك">
                كل الباقات تبدأ بتجربة مجانية {TRIAL_DAYS} يوماً، وتشمل كل مزايا إدارة المدرسة. تختلف في عدد الطلاب والموظفين، وفي شمول
                الصفحة التعريفية وبوابة أولياء الأمور (تُضافان إلى الباقة الأساسية عند الطلب)، وإدارة أكثر من مدرسة في باقة المؤسسات.
            </PageHero>
            <section className="px-4 sm:px-6 pb-16 pt-6">
                <PlanCards />
            </section>
            <section className="max-w-4xl mx-auto px-4 sm:px-6 pb-20">
                <div className="rounded-2xl bg-gray-50 p-8">
                    <h2 className="text-xl font-extrabold text-gray-900">في كل باقة</h2>
                    <ul className="mt-5 grid sm:grid-cols-2 gap-3 text-gray-700">
                        {INCLUDED.map((t) => (
                            <li key={t} className="flex gap-2"><Check className="w-5 h-5 text-primary-600 shrink-0" /> {t}</li>
                        ))}
                    </ul>
                    <p className="mt-6 text-sm text-gray-500 leading-7">
                        الدفع بالتحويل البنكي أو بنكك أو نقداً، شهرياً أو لعدة أشهر مقدماً. مجمّع مدارس أو احتياج خاص؟{' '}
                        <Link to="/contact" className="text-primary-700 font-bold">تواصل معنا</Link> لعرض يناسبك.
                    </p>
                </div>
            </section>
        </SiteLayout>
    );
}
