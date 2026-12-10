import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, Clock, Gift, Headphones, Loader2, MonitorPlay } from 'lucide-react';
import api from '../api';
import SiteLayout, { btnPrimary, ContactChannels, PageHero, usePageTitle } from './SiteLayout';
import { usePublicPlans } from './Pricing';
import { Field, fieldClass, Honeypot, readErrors, SubmittedCard } from './forms';
import { TRIAL_DAYS } from '../lib/brand';

const ROLES = ['مالك المدرسة', 'مدير المدرسة', 'وكيل / مساعد مدير', 'محاسب', 'أخرى'];
const SIZES = [
    { value: 100, label: 'أقل من 150 طالباً' },
    { value: 250, label: '150 – 400 طالب' },
    { value: 600, label: '400 – 800 طالب' },
    { value: 1000, label: 'أكثر من 800 طالب' },
];
const TIMES = ['صباحاً (8 – 12)', 'ظهراً (12 – 3)', 'مساءً (بعد 3)'];

const KINDS = {
    trial: {
        title: `احجز تجربتك المجانية`,
        eyebrow: `${TRIAL_DAYS} يوماً مجاناً · بلا التزام`,
        intro: 'أخبرنا عن مدرستك، ونجهّز لك نسخة كاملة من المنصة بصفوف مدرستك، ونرسل لك بيانات الدخول خلال يوم عمل.',
        submit: 'احجز التجربة المجانية',
        done: 'تم حجز تجربتك!',
    },
    demo: {
        title: 'اطلب عرضاً توضيحياً',
        eyebrow: 'جولة مباشرة مع فريقنا',
        intro: 'نعرض لك المنصة في جلسة قصيرة (هاتفياً أو حضورياً أو عبر الإنترنت) ونجيب عن أسئلتك حول مدرستك.',
        submit: 'اطلب العرض',
        done: 'استلمنا طلب العرض!',
    },
    quote: {
        title: 'اطلب تسعيرة',
        eyebrow: 'السعر المناسب لمدرستك · خلال يوم عمل',
        intro: 'اختر الباقة وأخبرنا بعدد طلابك تقريباً، ونرسل لك السعر على هاتفك (واتساب إن وُجد) خلال يوم عمل، بلا التزام.',
        submit: 'اطلب التسعيرة',
        done: 'استلمنا طلب التسعيرة!',
    },
};
const TABS = [['trial', 'تجربة مجانية'], ['demo', 'عرض توضيحي'], ['quote', 'تسعيرة']];
const REQUIRED = ['school_name', 'contact_name', 'phone'];  // in page order
const OPTIONAL = ['city', 'students_estimate', 'plan', 'role', 'email', 'preferred_time', 'message'];

/** Move to the first field that needs fixing, so the visitor sees what to correct. */
function focusField(name) {
    requestAnimationFrame(() => {
        const el = document.querySelector(`form [name="${name}"]`);
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
    });
}

export default function TrialRequest() {
    const [params, setParams] = useSearchParams();
    const kind = KINDS[params.get('type')] ? params.get('type') : 'trial';
    const copy = KINDS[kind];
    usePageTitle(copy.title);
    const { plans, states } = usePublicPlans();

    const [form, setForm] = useState({
        school_name: '', contact_name: '', role: '', phone: '', email: '', city: '', students_estimate: '',
        plan: params.get('plan') || '', preferred_time: '', message: '',
    });
    const [website, setWebsite] = useState('');
    const [errors, setErrors] = useState({});
    const [message, setMessage] = useState('');
    const [sending, setSending] = useState(false);
    const [code, setCode] = useState('');
    const [more, setMore] = useState(false);
    const planFirst = kind === 'quote' || !!params.get('plan');  // the plan matters here: keep it in sight

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const switchKind = (next) => setParams((p) => {
        const n = new URLSearchParams(p);
        if (next === 'trial') n.delete('type'); else n.set('type', next);
        return n;
    }, { replace: true });

    const submit = async (e) => {
        e.preventDefault();
        // Show every missing field at once (the server reports them one step at a time).
        const missing = {};
        if (!form.school_name.trim()) missing.school_name = 'أدخل اسم المدرسة.';
        if (!form.contact_name.trim()) missing.contact_name = 'أدخل الاسم.';
        if (!form.phone.trim()) missing.phone = 'أدخل رقم الهاتف.';
        setErrors(missing);
        setMessage(Object.keys(missing).length ? 'راجع الحقول المعلّمة بالأحمر.' : '');
        if (Object.keys(missing).length) {
            focusField(REQUIRED.find((k) => missing[k]));
            return;
        }
        setSending(true);
        try {
            let { message: notes } = form;
            if (kind === 'quote') {  // sent as an enquiry, with the plan and size spelled out for the team
                const plan = plans.find((p) => String(p.id) === String(form.plan));
                const size = SIZES.find((s) => String(s.value) === String(form.students_estimate));
                notes = [`طلب تسعيرة لباقة: ${plan ? plan.name : 'لم تُحدد'}`,
                    size && `عدد الطلاب: ${size.label}`, form.message.trim()].filter(Boolean).join('\n');
            }
            const res = await api.submitPlatformRequest({
                ...form, kind: kind === 'quote' ? 'question' : kind, website, message: notes,
                plan: form.plan ? Number(form.plan) : null,
                students_estimate: form.students_estimate ? Number(form.students_estimate) : null,
            });
            setCode(res.code);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) {
            const { fields, message: msg } = readErrors(err);
            setErrors(fields);
            setMessage(msg);
            const first = [...REQUIRED, ...OPTIONAL].find((k) => fields?.[k]);
            if (first) {
                if (OPTIONAL.includes(first)) setMore(true);
                focusField(first);
            }
        } finally {
            setSending(false);
        }
    };

    const perks = kind === 'trial'
        ? [
            { icon: Gift, title: `${TRIAL_DAYS} يوماً مجاناً`, text: 'كل مزايا إدارة المدرسة مفتوحة بلا بطاقة دفع ولا التزام؛ الصفحة التعريفية والبوابة حسب الباقة التي تختارها.' },
            { icon: Clock, title: 'خلال يوم عمل', text: 'نجهّز مدرستك بمراحلها وصفوفها ونرسل لك الدخول.' },
            { icon: Headphones, title: 'نرافقك في البداية', text: 'نشرح النظام لفريقك ونساعدك في إدخال بياناتك.' },
        ]
        : kind === 'quote' ? [
            { icon: Clock, title: 'خلال يوم عمل', text: 'نرسل لك السعر المناسب لعدد طلابك ومراحلك.' },
            { icon: Gift, title: `جرّب قبل أن تدفع`, text: `كل باقة تبدأ بتجربة مجانية ${TRIAL_DAYS} يوماً، بلا بطاقة دفع.` },
            { icon: Headphones, title: 'أسئلتك أولاً', text: 'نوضح لك ما تشمله كل باقة وما يناسب مدرستك.' },
        ]
        : [
            { icon: MonitorPlay, title: 'جولة على مدرستك', text: 'نعرض كيف تسير يومياتك: التسجيل والرسوم والنتائج.' },
            { icon: CalendarCheck, title: 'في الوقت الذي يناسبك', text: 'اختر الفترة المناسبة ونحدد الموعد معك.' },
            { icon: Headphones, title: 'أسئلتك أولاً', text: 'نجيب عن احتياجات مدرستك تحديداً.' },
        ];

    return (
        <SiteLayout>
            <PageHero eyebrow={copy.eyebrow} title={copy.title}>{copy.intro}</PageHero>

            <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 grid lg:grid-cols-3 gap-8 items-start">
                <div className="lg:col-span-2 rounded-2xl bg-white ring-1 ring-gray-200 shadow-sm p-6 sm:p-8 relative">
                    {code ? (
                        <SubmittedCard code={code} title={copy.done}>
                            سيتواصل معك فريقنا على الرقم <span dir="ltr" className="font-bold">{form.phone}</span> خلال يوم عمل
                            {{ demo: ' لتحديد موعد العرض.', quote: ' بالسعر المناسب لمدرستك.' }[kind] || ' لتجهيز مدرستك.'}
                            {form.email && <><br />وأرسلنا تأكيداً إلى بريدك.</>}
                        </SubmittedCard>
                    ) : (
                        <form onSubmit={submit} noValidate>
                            <div className="flex rounded-xl bg-gray-100 p-1 mb-7 text-sm font-bold">
                                {TABS.map(([value, label]) => (
                                    <button key={value} type="button" onClick={() => switchKind(value)}
                                        className={`flex-1 py-2.5 rounded-lg transition-all ${kind === value ? 'bg-white ring-1 ring-gray-300 text-primary-800' : 'text-gray-700'}`}>
                                        {label}
                                    </button>
                                ))}
                            </div>

                            <p className="text-sm text-gray-600 mb-4">ثلاثة حقول فقط تكفي <span className="text-red-500">*</span>، والباقي اختياري.</p>
                            <div className="grid sm:grid-cols-2 gap-4">
                                <Field label="اسم المدرسة" required error={errors.school_name} className="sm:col-span-2">
                                    <input name="school_name" className={fieldClass} value={form.school_name} onChange={set('school_name')} placeholder="مثال: مدارس النيلين الخاصة" maxLength={150} />
                                </Field>
                                <Field label="اسمك" required error={errors.contact_name}>
                                    <input name="contact_name" className={fieldClass} value={form.contact_name} onChange={set('contact_name')} autoComplete="name" maxLength={100} />
                                </Field>
                                <Field label="رقم الهاتف (واتساب إن وُجد)" required error={errors.phone}>
                                    <input name="phone" className={fieldClass} value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" dir="ltr" placeholder="0912345678" maxLength={20} />
                                </Field>
                                {kind !== 'demo' && planFirst && plans.length > 0 && (
                                    <Field label="الباقة التي تفكر فيها" hint={kind === 'quote' ? 'نسعّرها لك' : 'يمكنك تغييرها لاحقاً'} error={errors.plan} className="sm:col-span-2">
                                        <select name="plan" className={fieldClass} value={form.plan} onChange={set('plan')}>
                                            <option value="">لم أقرر بعد</option>
                                            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                    </Field>
                                )}
                                {kind === 'quote' && <Field label="عدد الطلاب تقريباً" error={errors.students_estimate}>
                                    <select name="students_estimate" className={fieldClass} value={form.students_estimate} onChange={set('students_estimate')}>
                                        <option value="">اختر…</option>
                                        {SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                    </select>
                                </Field>}
                            </div>

                            <div className="mt-6 rounded-xl ring-1 ring-gray-200">
                                <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more}
                                    className="w-full flex items-center justify-between px-4 py-3 text-sm font-bold text-gray-700">
                                    تفاصيل اختيارية (المدينة، عدد الطلاب، البريد، أنسب وقت…)
                                    <ChevronDown className={`w-4 h-4 transition-transform ${more ? 'rotate-180' : ''}`} />
                                </button>
                                {more && (
                                    <div className="grid sm:grid-cols-2 gap-4 px-4 pb-4">
                                        <Field label="الولاية / المدينة" error={errors.city}>
                                            <select name="city" className={fieldClass} value={form.city} onChange={set('city')}>
                                                <option value="">اختر…</option>
                                                {states.map((s) => <option key={s} value={s}>{s}</option>)}
                                            </select>
                                        </Field>
                                        {kind !== 'quote' && <Field label="عدد الطلاب تقريباً" error={errors.students_estimate}>
                                    <select name="students_estimate" className={fieldClass} value={form.students_estimate} onChange={set('students_estimate')}>
                                        <option value="">اختر…</option>
                                        {SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                    </select>
                                </Field>}
                                        {kind === 'trial' && !planFirst && plans.length > 0 && (
                                            <Field label="الباقة التي تفكر فيها" hint={kind === 'quote' ? 'نسعّرها لك' : 'يمكنك تغييرها لاحقاً'} error={errors.plan} className="sm:col-span-2">
                                        <select name="plan" className={fieldClass} value={form.plan} onChange={set('plan')}>
                                            <option value="">لم أقرر بعد</option>
                                            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                    </Field>
                                        )}
                                        <Field label="صفتك" error={errors.role}>
                                            <select name="role" className={fieldClass} value={form.role} onChange={set('role')}>
                                                <option value="">اختر…</option>
                                                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                                            </select>
                                        </Field>
                                        <Field label="البريد الإلكتروني" hint="لنرسل لك التأكيد" error={errors.email}>
                                            <input name="email" className={fieldClass} type="email" value={form.email} onChange={set('email')} autoComplete="email" dir="ltr" />
                                        </Field>
                                        <Field label="أنسب وقت للتواصل" error={errors.preferred_time}>
                                            <select name="preferred_time" className={fieldClass} value={form.preferred_time} onChange={set('preferred_time')}>
                                                <option value="">أي وقت</option>
                                                {TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                                            </select>
                                        </Field>
                                        <Field label="ملاحظات" hint="ما الذي يهمك أكثر؟" error={errors.message} className="sm:col-span-2">
                                            <textarea name="message" className={`${fieldClass} min-h-[96px]`} value={form.message} onChange={set('message')} maxLength={3000} />
                                        </Field>
                                    </div>
                                )}
                            </div>
                            <Honeypot value={website} onChange={setWebsite} />

                            {message && <p className="mt-5 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{message}</p>}
                            <button type="submit" disabled={sending} className={`${btnPrimary} w-full mt-6`}>
                                {sending && <Loader2 className="w-5 h-5 animate-spin" />} {copy.submit}
                            </button>
                            <p className="mt-3 text-xs text-gray-600 text-center">نستخدم بياناتك للتواصل بشأن طلبك فقط.</p>
                        </form>
                    )}
                </div>

                <aside className="space-y-4 lg:sticky lg:top-24">
                    {perks.map(({ icon: Icon, title, text }) => (
                        <div key={title} className="flex gap-4 rounded-2xl border border-dashed border-gray-300 bg-white p-5">
                            <Icon className="w-7 h-7 text-primary-600 shrink-0" />
                            <div>
                                <h3 className="font-bold text-gray-900">{title}</h3>
                                <p className="text-sm text-gray-600 leading-6 mt-1">{text}</p>
                            </div>
                        </div>
                    ))}
                    <ContactChannels className="px-2 text-sm text-gray-600" />
                </aside>
            </section>
        </SiteLayout>
    );
}
