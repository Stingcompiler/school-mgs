import { useState } from 'react';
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
};

export default function TrialRequest() {
    const [params, setParams] = useSearchParams();
    const kind = params.get('type') === 'demo' ? 'demo' : 'trial';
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

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const switchKind = (next) => setParams((p) => {
        const n = new URLSearchParams(p);
        if (next === 'demo') n.set('type', 'demo'); else n.delete('type');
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
        if (Object.keys(missing).length) return;
        setSending(true);
        try {
            const res = await api.submitPlatformRequest({
                ...form, kind, website,
                plan: form.plan ? Number(form.plan) : null,
                students_estimate: form.students_estimate ? Number(form.students_estimate) : null,
            });
            setCode(res.code);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err) {
            const { fields, message: msg } = readErrors(err);
            setErrors(fields);
            setMessage(msg);
        } finally {
            setSending(false);
        }
    };

    const perks = kind === 'trial'
        ? [
            { icon: Gift, title: `${TRIAL_DAYS} يوماً مجاناً`, text: 'كل مزايا إدارة المدرسة مفتوحة على الباقة التي تختارها، بلا بطاقة دفع ولا التزام.' },
            { icon: Clock, title: 'خلال يوم عمل', text: 'نجهّز مدرستك بمراحلها وصفوفها ونرسل لك الدخول.' },
            { icon: Headphones, title: 'نرافقك في البداية', text: 'نشرح النظام لفريقك ونساعدك في إدخال بياناتك.' },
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
                <div className="lg:col-span-2 rounded-2xl bg-white ring-1 ring-gray-200 shadow-xl shadow-gray-900/5 p-6 sm:p-8 relative">
                    {code ? (
                        <SubmittedCard code={code} title={copy.done}>
                            سيتواصل معك فريقنا على الرقم <span dir="ltr" className="font-bold">{form.phone}</span> خلال يوم عمل
                            {kind === 'demo' ? ' لتحديد موعد العرض.' : ' لتجهيز مدرستك.'}
                            {form.email && <><br />وأرسلنا تأكيداً إلى بريدك.</>}
                        </SubmittedCard>
                    ) : (
                        <form onSubmit={submit} noValidate>
                            <div className="flex rounded-xl bg-gray-100 p-1 mb-7 text-sm font-bold">
                                {[['trial', 'تجربة مجانية'], ['demo', 'عرض توضيحي']].map(([value, label]) => (
                                    <button key={value} type="button" onClick={() => switchKind(value)}
                                        className={`flex-1 py-2.5 rounded-lg transition-all ${kind === value ? 'bg-white shadow text-primary-700' : 'text-gray-500'}`}>
                                        {label}
                                    </button>
                                ))}
                            </div>

                            <h2 className="font-bold text-gray-900 mb-4">المدرسة</h2>
                            <div className="grid sm:grid-cols-2 gap-4">
                                <Field label="اسم المدرسة" required error={errors.school_name} className="sm:col-span-2">
                                    <input className={fieldClass} value={form.school_name} onChange={set('school_name')} placeholder="مثال: مدارس النيلين الخاصة" maxLength={150} />
                                </Field>
                                <Field label="الولاية / المدينة" error={errors.city}>
                                    <select className={fieldClass} value={form.city} onChange={set('city')}>
                                        <option value="">اختر…</option>
                                        {states.map((s) => <option key={s} value={s}>{s}</option>)}
                                    </select>
                                </Field>
                                <Field label="عدد الطلاب تقريباً" error={errors.students_estimate}>
                                    <select className={fieldClass} value={form.students_estimate} onChange={set('students_estimate')}>
                                        <option value="">اختر…</option>
                                        {SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                                    </select>
                                </Field>
                                {kind === 'trial' && plans.length > 0 && (
                                    <Field label="الباقة التي تفكر فيها" hint="يمكنك تغييرها لاحقاً" className="sm:col-span-2">
                                        <select className={fieldClass} value={form.plan} onChange={set('plan')}>
                                            <option value="">لم أقرر بعد</option>
                                            {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                    </Field>
                                )}
                            </div>

                            <h2 className="font-bold text-gray-900 mt-8 mb-4">بيانات التواصل</h2>
                            <div className="grid sm:grid-cols-2 gap-4">
                                <Field label="الاسم" required error={errors.contact_name}>
                                    <input className={fieldClass} value={form.contact_name} onChange={set('contact_name')} autoComplete="name" maxLength={100} />
                                </Field>
                                <Field label="صفتك" error={errors.role}>
                                    <select className={fieldClass} value={form.role} onChange={set('role')}>
                                        <option value="">اختر…</option>
                                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                                    </select>
                                </Field>
                                <Field label="رقم الهاتف (واتساب إن وُجد)" required error={errors.phone}>
                                    <input className={fieldClass} value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" dir="ltr" placeholder="0912345678" maxLength={20} />
                                </Field>
                                <Field label="البريد الإلكتروني" hint="اختياري، لنرسل لك التأكيد" error={errors.email}>
                                    <input className={fieldClass} type="email" value={form.email} onChange={set('email')} autoComplete="email" dir="ltr" />
                                </Field>
                                <Field label="أنسب وقت للتواصل" error={errors.preferred_time}>
                                    <select className={fieldClass} value={form.preferred_time} onChange={set('preferred_time')}>
                                        <option value="">أي وقت</option>
                                        {TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                                    </select>
                                </Field>
                                <Field label="ملاحظات" hint="ما الذي يهمك أكثر؟ (اختياري)" error={errors.message} className="sm:col-span-2">
                                    <textarea className={`${fieldClass} min-h-[96px]`} value={form.message} onChange={set('message')} maxLength={3000} />
                                </Field>
                            </div>
                            <Honeypot value={website} onChange={setWebsite} />

                            {message && <p className="mt-5 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{message}</p>}
                            <button type="submit" disabled={sending} className={`${btnPrimary} w-full mt-6`}>
                                {sending && <Loader2 className="w-5 h-5 animate-spin" />} {copy.submit}
                            </button>
                            <p className="mt-3 text-xs text-gray-400 text-center">نستخدم بياناتك للتواصل بشأن طلبك فقط.</p>
                        </form>
                    )}
                </div>

                <aside className="space-y-4 lg:sticky lg:top-24">
                    {perks.map(({ icon: Icon, title, text }) => (
                        <div key={title} className="flex gap-4 rounded-2xl bg-primary-50/70 p-5">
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
