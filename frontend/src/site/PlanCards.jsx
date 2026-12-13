import { Link } from 'react-router-dom';
import { Check, Minus } from 'lucide-react';
import { LOCALE, formatMoney } from '../lib/format';
import { TRIAL_DAYS } from '../lib/brand';

export const hasPrice = (plan) => Number(plan.monthly_price) > 0;

export const priceText = (plan) => (hasPrice(plan) ? `${formatMoney(plan.monthly_price)} ج.س شهرياً` : 'حسب الطلب');

export const limitText = (value, unit, unlimited) => (value ? `حتى ${Number(value).toLocaleString(LOCALE)} ${unit}` : unlimited);

export const MULTI_SCHOOL = 'إدارة عدة مدارس من حساب واحد، ولكل مدرسة اشتراك مستقل';

function Feature({ on = true, children }) {
    const Icon = on ? Check : Minus;
    return (
        <li className="flex items-start gap-2.5">
            <Icon className={`w-4 h-4 mt-1 shrink-0 ${on ? 'text-primary-700' : 'text-gray-500'}`} aria-hidden />
            <span className={on ? 'text-gray-800' : 'text-gray-600'}>{children}</span>
        </li>
    );
}

/**
 * The active plans side by side, every figure from the plan data. A plan with
 * a published price leads with the trial; a quote-only plan leads with the
 * quote. Both links carry the plan into the request form.
 */
export default function PlanCards({ plans }) {
    const allOnRequest = plans.every((p) => !hasPrice(p));
    return (
        <>
            {allOnRequest && (
                <p className="mt-6 max-w-3xl text-gray-700 leading-7">
                    نرسل السعر حسب عدد طلاب مدرستك خلال يوم عمل، بلا التزام. اختر الباقة الأقرب واطلب تسعيرتها،
                    أو ابدأ بتجربة مجانية لمدة {TRIAL_DAYS.toLocaleString(LOCALE)} يوماً.
                </p>
            )}
            <ul className="mt-6 grid gap-5 md:grid-cols-3">
                {plans.map((p) => {
                    const quote = { to: `/trial?type=quote&plan=${p.id}`, label: 'اطلب تسعيرة' };
                    const trial = { to: `/trial?plan=${p.id}`, label: `جرّب مجاناً ${TRIAL_DAYS.toLocaleString(LOCALE)} يوماً` };
                    const [main, other] = hasPrice(p) ? [trial, quote] : [quote, trial];
                    return (
                        <li key={p.id} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 flex flex-col">
                            <h3 className="text-lg font-extrabold text-gray-900">{p.name}</h3>
                            {p.description && <p className="mt-1 text-sm text-gray-600 leading-6">{p.description}</p>}

                            <div className="mt-4 pb-5 border-b border-dashed border-gray-300">
                                {hasPrice(p) ? (
                                    <p className="text-3xl font-extrabold text-gray-900">
                                        {formatMoney(p.monthly_price)}
                                        <span className="mr-1.5 text-sm font-medium text-gray-600">ج.س شهرياً</span>
                                    </p>
                                ) : (
                                    <p className="text-2xl font-extrabold text-gray-900">
                                        السعر حسب الطلب
                                        <span className="block mt-1 text-sm font-medium text-gray-600">يصلك خلال يوم عمل</span>
                                    </p>
                                )}
                            </div>

                            <ul className="mt-5 space-y-2.5 text-sm">
                                <Feature>{limitText(p.max_students, 'طالب', 'عدد الطلاب غير محدود')}</Feature>
                                <Feature>{limitText(p.max_staff, 'حساب موظف', 'حسابات الموظفين غير محدودة')}</Feature>
                                <Feature on={p.includes_portal}>
                                    {p.includes_portal ? 'بوابة أولياء الأمور مشمولة' : 'بوابة أولياء الأمور إضافة اختيارية'}
                                </Feature>
                                <Feature on={p.includes_page}>
                                    {p.includes_page ? 'صفحة المدرسة مشمولة' : 'صفحة المدرسة إضافة اختيارية'}
                                </Feature>
                                {p.includes_multi_school && <Feature>{MULTI_SCHOOL}</Feature>}
                            </ul>

                            <div className="mt-auto pt-6 space-y-2">
                                <Link to={main.to} className="flex items-center justify-center rounded-xl bg-primary-700 px-4 py-3 font-bold text-white hover:bg-primary-800 transition-colors">
                                    {main.label}
                                </Link>
                                <Link to={other.to} className="flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-bold text-primary-800 hover:bg-gray-100 transition-colors">
                                    {other.label}
                                </Link>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
