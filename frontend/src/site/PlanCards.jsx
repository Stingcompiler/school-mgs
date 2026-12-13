import { Link } from 'react-router-dom';
import { LOCALE, formatMoney } from '../lib/format';
import { TRIAL_DAYS } from '../lib/brand';

export const hasPrice = (plan) => Number(plan.monthly_price) > 0;

export const priceText = (plan) => (hasPrice(plan) ? `${formatMoney(plan.monthly_price)} ج.س شهرياً` : 'حسب الطلب');

export const limitText = (value, unit, unlimited) => (value ? `حتى ${Number(value).toLocaleString(LOCALE)} ${unit}` : unlimited);

export const MULTI_SCHOOL = 'إدارة عدة مدارس من حساب واحد، ولكل مدرسة اشتراك مستقل';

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
                <p className="mt-6 text-gray-700 leading-7">
                    نرسل السعر حسب عدد طلاب مدرستك خلال يوم عمل، بلا التزام. اختر الباقة الأقرب واطلب تسعيرتها،
                    أو ابدأ بتجربة مجانية لمدة {TRIAL_DAYS.toLocaleString(LOCALE)} يوماً.
                </p>
            )}
            <ul className="mt-6 grid gap-4 md:grid-cols-3">
                {plans.map((p) => {
                    const quote = { to: `/trial?type=quote&plan=${p.id}`, label: 'اطلب تسعيرة' };
                    const trial = { to: `/trial?plan=${p.id}`, label: 'جرّب مجاناً' };
                    const [main, other] = hasPrice(p) ? [trial, quote] : [quote, trial];
                    return (
                        <li key={p.id} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 flex flex-col">
                            <h3 className="font-bold text-gray-900">{p.name}</h3>
                            {!allOnRequest && (
                                <p className="mt-2 text-2xl font-extrabold text-gray-900">
                                    {hasPrice(p)
                                        ? <>{formatMoney(p.monthly_price)} <span className="text-sm font-medium text-gray-700">ج.س شهرياً</span></>
                                        : 'السعر حسب الطلب'}
                                </p>
                            )}
                            <ul className="mt-3 space-y-1 text-sm text-gray-700">
                                <li>{limitText(p.max_students, 'طالب', 'عدد الطلاب غير محدود')}</li>
                                <li>{limitText(p.max_staff, 'حساب موظف', 'حسابات الموظفين غير محدودة')}</li>
                                <li>{p.includes_portal ? 'بوابة أولياء الأمور مشمولة' : 'بوابة أولياء الأمور إضافة اختيارية'}</li>
                                {p.includes_multi_school && <li>{MULTI_SCHOOL}</li>}
                            </ul>
                            <div className="mt-auto pt-5 grid grid-cols-2 gap-2 text-sm font-bold">
                                <Link to={main.to} className="inline-flex items-center justify-center rounded-xl bg-primary-700 px-3 py-2.5 text-white">{main.label}</Link>
                                <Link to={other.to} className="inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-gray-800">{other.label}</Link>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}
