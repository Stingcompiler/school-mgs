import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, Loader2, MessagesSquare, Search } from 'lucide-react';
import api from '../api';
import SiteLayout, { btnPrimary, ContactChannels, PageHero, usePageTitle } from './SiteLayout';
import { Field, fieldClass, Honeypot, readErrors, SubmittedCard } from './forms';

export default function ContactPage() {
    usePageTitle('تواصل معنا');
    const [form, setForm] = useState({ contact_name: '', phone: '', email: '', school_name: '', message: '' });
    const [website, setWebsite] = useState('');
    const [errors, setErrors] = useState({});
    const [message, setMessage] = useState('');
    const [sending, setSending] = useState(false);
    const [code, setCode] = useState('');

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        setErrors({});
        setMessage('');
        setSending(true);
        try {
            const res = await api.submitPlatformRequest({ ...form, kind: 'question', website });
            setCode(res.code);
        } catch (err) {
            const { fields, message: msg } = readErrors(err);
            setErrors(fields);
            setMessage(msg);
        } finally {
            setSending(false);
        }
    };

    return (
        <SiteLayout>
            <PageHero eyebrow="تواصل معنا" title="كيف نساعدك؟">
                سؤال عن المنصة أو الأسعار أو احتياج خاص لمدرستك؟ اكتب لنا ونرد عليك خلال يوم عمل.
            </PageHero>

            <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20 grid lg:grid-cols-3 gap-8 items-start">
                <div className="lg:col-span-2 rounded-2xl bg-white ring-1 ring-gray-200 shadow-xl shadow-gray-900/5 p-6 sm:p-8 relative">
                    {code ? (
                        <SubmittedCard code={code} title="وصلتنا رسالتك!">
                            سنرد عليك على الرقم <span dir="ltr" className="font-bold">{form.phone}</span> خلال يوم عمل.
                        </SubmittedCard>
                    ) : (
                        <form onSubmit={submit} noValidate className="grid sm:grid-cols-2 gap-4">
                            <Field label="الاسم" required error={errors.contact_name}>
                                <input className={fieldClass} value={form.contact_name} onChange={set('contact_name')} autoComplete="name" maxLength={100} />
                            </Field>
                            <Field label="رقم الهاتف" required error={errors.phone}>
                                <input className={fieldClass} value={form.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" dir="ltr" placeholder="0912345678" maxLength={20} />
                            </Field>
                            <Field label="البريد الإلكتروني" hint="اختياري" error={errors.email}>
                                <input className={fieldClass} type="email" value={form.email} onChange={set('email')} autoComplete="email" dir="ltr" />
                            </Field>
                            <Field label="اسم المدرسة" hint="اختياري" error={errors.school_name}>
                                <input className={fieldClass} value={form.school_name} onChange={set('school_name')} maxLength={150} />
                            </Field>
                            <Field label="رسالتك" required error={errors.message} className="sm:col-span-2">
                                <textarea className={`${fieldClass} min-h-[140px]`} value={form.message} onChange={set('message')} maxLength={3000} />
                            </Field>
                            <Honeypot value={website} onChange={setWebsite} />
                            {message && <p className="sm:col-span-2 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{message}</p>}
                            <button type="submit" disabled={sending} className={`${btnPrimary} sm:col-span-2`}>
                                {sending && <Loader2 className="w-5 h-5 animate-spin" />} أرسل الرسالة
                            </button>
                        </form>
                    )}
                </div>

                <aside className="space-y-4">
                    {[
                        { to: '/trial', icon: CalendarCheck, title: 'تريد تجربة المنصة؟', text: 'احجز تجربتك المجانية مباشرة.' },
                        { to: '/trial?type=demo', icon: MessagesSquare, title: 'تفضّل أن نشرح لك؟', text: 'اطلب عرضاً توضيحياً مع فريقنا.' },
                        { to: '/track', icon: Search, title: 'أرسلت طلباً من قبل؟', text: 'تابع حالته برقم الطلب وهاتفك.' },
                    ].map(({ to, icon: Icon, title, text }) => (
                        <Link key={to} to={to} className="flex gap-4 rounded-2xl ring-1 ring-gray-200 p-5 hover:ring-primary-300 hover:bg-primary-50/40 transition-all">
                            <Icon className="w-7 h-7 text-primary-600 shrink-0" />
                            <div>
                                <h3 className="font-bold text-gray-900">{title}</h3>
                                <p className="text-sm text-gray-600 mt-1">{text}</p>
                            </div>
                        </Link>
                    ))}
                    <ContactChannels className="px-2 text-sm text-gray-600" />
                </aside>
            </section>
        </SiteLayout>
    );
}
