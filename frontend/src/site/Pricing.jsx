import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';
import api from '../api';
import LoadError from '../components/common/LoadError';
import SiteLayout, { PageHero, usePageTitle } from './SiteLayout';
import { LOCALE, formatMoney } from '../lib/format';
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
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (cache) return;
        setError(false);
        api.getPublicPlans().then((res) => { cache = res; setData(res); }).catch(() => setError(true));
    }, [attempt]);
    const retry = () => setAttempt((n) => n + 1);
    return { plans: data?.plans || [], states: data?.states || [], loading: !data && !error, error, retry };
}

const limit = (value, unit, unlimited) => (value ? `حتى ${value.toLocaleString(LOCALE)} ${unit}` : unlimited);

function PlanComparison() {
    const { plans, loading, error, retry } = usePublicPlans();

    if (loading) return <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-primary-600" /></div>;
    // A failed load is not "prices on request": say so and offer a retry.
    if (error) return <LoadError message="تعذر تحميل الباقات" onRetry={retry} />;
    if (!plans.length) {
        return (
            <div className="text-center text-gray-600">
                الأسعار حسب حجم مدرستك. <Link to="/contact" className="text-primary-700 font-bold">تواصل معنا</Link> لعرض سعر.
            </div>
        );
    }

    const columns = [
        ['السعر الشهري', (p) => Number(p.monthly_price) > 0 ? `${formatMoney(p.monthly_price)} ج.س` : 'حسب الطلب'],
        ['عدد الطلاب', (p) => limit(p.max_students, 'طالب', 'عدد الطلاب غير محدود')],
        ['حسابات الموظفين', (p) => limit(p.max_staff, 'حساب موظف', 'حسابات الموظفين غير محدودة')],
        ['صفحة المدرسة', (p) => p.includes_page ? 'مشمولة' : 'إضافة اختيارية'],
        ['بوابة أولياء الأمور', (p) => p.includes_portal ? 'مشمولة' : 'إضافة اختيارية'],
        ['إدارة عدة مدارس', (p) => p.includes_multi_school ? 'مشمولة' : 'غير مشمولة'],
    ];
    const actions = (plan) => (
        <div className="flex flex-wrap gap-x-4 gap-y-1 py-1">
            <Link to={`/trial?plan=${plan.id}`} className="py-1 font-bold text-primary-800 underline">اطلب تجربة</Link>
            <Link to={`/trial?type=quote&plan=${plan.id}`} className="py-1 text-primary-800 underline">اطلب تسعيرة</Link>
        </div>
    );
    return (
        <div className="max-w-6xl mx-auto">
            <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-right">
                    <caption className="sr-only">مقارنة باقات المدارس</caption>
                    <thead><tr className="border-b-2 border-gray-300">
                        <th scope="col" className="p-3">الباقة</th>
                        {plans.map((p) => <th scope="col" key={p.id} className="p-3 align-top">{p.name}
                            {p.description && <p className="text-sm font-normal text-gray-600 mt-1">{p.description}</p>}
                        </th>)}
                    </tr></thead>
                    <tbody>
                        {columns.map(([label, value]) => <tr key={label} className="border-b border-gray-200">
                            <th scope="row" className="p-3 font-medium">{label}</th>
                            {plans.map((p) => <td key={p.id} className="p-3">{value(p)}</td>)}
                        </tr>)}
                        <tr><th scope="row" className="p-3">اختر الباقة</th>
                            {plans.map((p) => <td key={p.id} className="p-3">{actions(p)}</td>)}
                        </tr>
                    </tbody>
                </table>
            </div>
            <div className="md:hidden divide-y divide-gray-200 border-y border-gray-200">
                {plans.map((p) => <details key={p.id} className="py-3">
                    <summary className="cursor-pointer py-2 font-bold">{p.name} · {columns[0][1](p)}
                        <span className="block mt-1 text-sm font-normal text-gray-600">{columns[1][1](p)}</span>
                    </summary>
                    {p.description && <p className="py-2 text-sm text-gray-600">{p.description}</p>}
                    <dl>{columns.slice(2).map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-1 text-sm">
                        <dt>{label}</dt><dd>{value(p)}</dd>
                    </div>)}</dl>
                    {actions(p)}
                </details>)}
            </div>
        </div>
    );
}

export default function Pricing() {
    usePageTitle('الأسعار والباقات');
    return (
        <SiteLayout>
            <PageHero title="باقات المدارس">
                قارن عدد الطلاب وحسابات الموظفين والخدمات المشمولة. تبدأ كل باقة بتجربة مجانية لمدة {TRIAL_DAYS.toLocaleString(LOCALE)} يوماً.
            </PageHero>
            <section className="px-4 sm:px-6 pb-16 pt-6">
                <PlanComparison />
            </section>
            <section className="max-w-4xl mx-auto px-4 sm:px-6 pb-20">
                <div className="border-t border-gray-200 pt-6">
                    <h2 className="text-xl font-extrabold text-gray-900">في كل باقة</h2>
                    <ul className="mt-5 grid sm:grid-cols-2 gap-3 text-gray-700">
                        {INCLUDED.map((t) => (
                            <li key={t} className="flex gap-2"><Check className="w-5 h-5 text-primary-600 shrink-0" /> {t}</li>
                        ))}
                    </ul>
                    <p className="mt-6 text-sm text-gray-600 leading-7">
                        الدفع بالتحويل البنكي أو بنكك أو نقداً، شهرياً أو لعدة أشهر مقدماً. مجمّع مدارس أو احتياج خاص؟{' '}
                        <Link to="/contact" className="text-primary-700 font-bold">تواصل معنا</Link> لعرض يناسبك.
                    </p>
                </div>
            </section>
        </SiteLayout>
    );
}
