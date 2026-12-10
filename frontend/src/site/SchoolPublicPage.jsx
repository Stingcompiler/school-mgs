import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
    CalendarDays, CheckCircle2, Facebook, GraduationCap, Loader2, Mail, MapPin, MessageCircle, Phone, Send,
    KeyRound, Sparkles, Users,
} from 'lucide-react';
import api from '../api';
import BrandMark from '../components/BrandMark';
import { PLATFORM_NAME } from '../lib/brand';
import { themeOf, whatsappLink } from '../lib/schoolThemes';
import { Field, fieldClass, Honeypot, readErrors } from './forms';

function NotFound() {
    return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center" dir="rtl">
            <BrandMark className="w-14 h-14" />
            <h1 className="text-2xl font-extrabold text-gray-900">هذه الصفحة غير متاحة</h1>
            <p className="text-gray-500">ربما لم تُنشر بعد، أو تغيّر رابطها.</p>
            <Link to="/schools" className="text-primary-700 font-bold">تصفّح المدارس على {PLATFORM_NAME}</Link>
        </div>
    );
}

function MessageForm({ slug, theme }) {
    const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
    const [website, setWebsite] = useState('');
    const [errors, setErrors] = useState({});
    const [error, setError] = useState('');
    const [sent, setSent] = useState('');
    const [sending, setSending] = useState(false);
    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();
        setErrors({});
        setError('');
        setSending(true);
        try {
            const res = await api.sendSchoolPageMessage(slug, { ...form, website });
            setSent(res.message);
        } catch (err) {
            const { fields, message } = readErrors(err);
            setErrors(fields);
            setError(message);
        } finally {
            setSending(false);
        }
    };

    if (sent) {
        return (
            <div className="text-center py-10">
                <CheckCircle2 className="w-12 h-12 mx-auto" style={{ color: theme.main }} />
                <p className="mt-4 font-bold text-gray-800">{sent}</p>
            </div>
        );
    }

    return (
        <form onSubmit={submit} noValidate className="grid sm:grid-cols-2 gap-4 relative">
            <Field label="الاسم" required error={errors.name}>
                <input className={fieldClass} value={form.name} onChange={set('name')} maxLength={200} autoComplete="name" />
            </Field>
            <Field label="رقم الهاتف" error={errors.phone}>
                <input className={fieldClass} value={form.phone} onChange={set('phone')} inputMode="tel" dir="ltr" placeholder="0912345678" maxLength={20} />
            </Field>
            <Field label="البريد الإلكتروني" hint="أو اترك رقم الهاتف" error={errors.email} className="sm:col-span-2">
                <input className={fieldClass} type="email" value={form.email} onChange={set('email')} dir="ltr" />
            </Field>
            <Field label="رسالتك" required error={errors.message} className="sm:col-span-2">
                <textarea className={`${fieldClass} min-h-[120px]`} value={form.message} onChange={set('message')} maxLength={3000}
                    placeholder="استفسار عن التسجيل أو الرسوم أو غير ذلك" />
            </Field>
            <Honeypot value={website} onChange={setWebsite} />
            {error && <p className="sm:col-span-2 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}
            <button type="submit" disabled={sending} style={{ background: theme.main }}
                className="sm:col-span-2 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-white font-bold shadow-lg hover:opacity-95 disabled:opacity-60">
                {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />} أرسل إلى إدارة المدرسة
            </button>
        </form>
    );
}

export default function SchoolPublicPage() {
    const { slug } = useParams();
    const [page, setPage] = useState(null);
    const [missing, setMissing] = useState(false);

    useEffect(() => {
        setPage(null);
        setMissing(false);
        api.getPublicSchoolPage(slug).then(setPage).catch(() => setMissing(true));
    }, [slug]);

    useEffect(() => {
        if (page) document.title = `${page.name}${page.tagline ? ` · ${page.tagline}` : ''}`;
    }, [page]);

    if (missing) return <NotFound />;
    if (!page) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-gray-400" /></div>;

    const theme = themeOf(page.theme);
    const wa = whatsappLink(page.whatsapp);
    const facts = [
        page.founded_year && { icon: CalendarDays, label: 'تأسست', value: page.founded_year },
        page.students !== null && page.students > 0 && { icon: Users, label: 'طالب وطالبة', value: page.students.toLocaleString('ar-SD') },
        page.stages.length > 0 && { icon: GraduationCap, label: 'المراحل', value: page.stages.map((s) => s.label).join(' · ') },
    ].filter(Boolean);
    const hasContact = page.phone || wa || page.email || page.address || page.map_url || page.facebook_url;

    return (
        <div className="site-page school-page min-h-screen bg-white text-gray-800" dir="rtl" style={{ '--school-main': theme.main, '--school-tint': theme.tint }}>
            {/* Hero */}
            <header className="relative overflow-hidden text-white" style={{ background: `linear-gradient(135deg, ${theme.dark}, ${theme.main})` }}>
                {page.cover && <img src={page.cover} alt="" className="absolute inset-0 w-full h-full object-cover opacity-30" />}
                <div className="absolute inset-0" style={{ background: `linear-gradient(to top, ${theme.dark}ee, ${theme.dark}55)` }} />
                <div className="relative max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-16">
                    <div className="flex items-center justify-between text-sm text-white/80">
                        <Link to="/schools" className="hover:text-white">← مدارس {PLATFORM_NAME}</Link>
                        {page.admissions_open && <span className="rounded-full bg-white/15 backdrop-blur px-3 py-1 font-bold text-white">التسجيل مفتوح</span>}
                    </div>
                    <div className="mt-14 flex flex-col sm:flex-row sm:items-end gap-6">
                        <div className="w-28 h-28 rounded-3xl bg-white shadow-2xl flex items-center justify-center overflow-hidden shrink-0 ring-4 ring-white/30">
                            {page.logo
                                ? <img src={page.logo} alt={page.name} className="w-full h-full object-contain p-2" />
                                : <GraduationCap className="w-14 h-14" style={{ color: theme.main }} />}
                        </div>
                        <div>
                            <h1 className="text-3xl sm:text-4xl font-extrabold leading-tight">{page.name}</h1>
                            {page.tagline && <p className="mt-2 text-lg text-white/85">{page.tagline}</p>}
                        </div>
                    </div>
                    <div className="mt-8 flex flex-wrap gap-3">
                        {page.accept_messages && (
                            <a href="#contact" className="px-6 py-3 rounded-xl bg-white font-bold shadow-lg" style={{ color: theme.ink }}>تواصل مع المدرسة</a>
                        )}
                        {wa && (
                            <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 ring-white/50 font-bold hover:bg-white/10">
                                <MessageCircle className="w-5 h-5" /> واتساب
                            </a>
                        )}
                        {page.portal && (
                            <Link to={`/portal/${page.slug}`} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl ring-1 ring-white/50 font-bold hover:bg-white/10">
                                <KeyRound className="w-5 h-5" /> بوابة أولياء الأمور
                            </Link>
                        )}
                    </div>
                </div>
            </header>

            {/* Facts */}
            {facts.length > 0 && (
                <section className="max-w-5xl mx-auto px-4 sm:px-6 -mt-8 relative">
                    <div className={`grid gap-4 ${facts.length === 3 ? 'sm:grid-cols-3' : facts.length === 2 ? 'sm:grid-cols-2' : ''}`}>
                        {facts.map(({ icon: Icon, label, value }) => (
                            <div key={label} className="bg-white rounded-2xl shadow-xl shadow-gray-900/5 ring-1 ring-gray-100 p-5 flex items-center gap-4">
                                <span className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: theme.tint, color: theme.main }}>
                                    <Icon className="w-6 h-6" />
                                </span>
                                <div>
                                    <p className="text-xs text-gray-500">{label}</p>
                                    <p className="font-extrabold text-gray-900">{value}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}

            <main className="max-w-5xl mx-auto px-4 sm:px-6 py-14 space-y-14">
                {page.admissions_open && page.admissions_note && (
                    <div className="rounded-2xl p-6 flex gap-4" style={{ background: theme.tint }}>
                        <Sparkles className="w-7 h-7 shrink-0" style={{ color: theme.main }} />
                        <div>
                            <h2 className="font-extrabold text-gray-900">التسجيل مفتوح</h2>
                            <p className="mt-1 text-gray-700 leading-7">{page.admissions_note}</p>
                        </div>
                    </div>
                )}

                {page.about && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-4">عن المدرسة</h2>
                        <p className="text-gray-700 leading-9 whitespace-pre-line text-lg">{page.about}</p>
                    </section>
                )}

                {page.highlights.length > 0 && (
                    <section>
                        <h2 className="text-2xl font-extrabold text-gray-900 mb-6">ما يميزنا</h2>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {page.highlights.map((h, i) => (
                                <div key={i} className="rounded-2xl ring-1 ring-gray-100 p-5 hover:shadow-lg transition-shadow">
                                    <CheckCircle2 className="w-6 h-6" style={{ color: theme.main }} />
                                    <h3 className="mt-3 font-bold text-gray-900">{h.title}</h3>
                                    {h.text && <p className="mt-1 text-sm text-gray-600 leading-7">{h.text}</p>}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {(page.accept_messages || hasContact) && (
                    <section id="contact" className="scroll-mt-6 grid lg:grid-cols-5 gap-8">
                        {hasContact && (
                            <div className="lg:col-span-2 space-y-4">
                                <h2 className="text-2xl font-extrabold text-gray-900">بيانات التواصل</h2>
                                <ul className="space-y-3 text-gray-700">
                                    {page.phone && <li><a href={`tel:${page.phone}`} className="flex items-center gap-3 hover:underline"><Phone className="w-5 h-5" style={{ color: theme.main }} /> <span dir="ltr">{page.phone}</span></a></li>}
                                    {wa && <li><a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-3 hover:underline"><MessageCircle className="w-5 h-5" style={{ color: theme.main }} /> واتساب</a></li>}
                                    {page.email && <li><a href={`mailto:${page.email}`} className="flex items-center gap-3 hover:underline"><Mail className="w-5 h-5" style={{ color: theme.main }} /> <span dir="ltr">{page.email}</span></a></li>}
                                    {page.address && <li className="flex items-center gap-3"><MapPin className="w-5 h-5 shrink-0" style={{ color: theme.main }} /> {page.address}</li>}
                                    {page.facebook_url && <li><a href={page.facebook_url} target="_blank" rel="noreferrer" className="flex items-center gap-3 hover:underline"><Facebook className="w-5 h-5" style={{ color: theme.main }} /> صفحتنا على فيسبوك</a></li>}
                                </ul>
                                {page.map_url && (
                                    <a href={page.map_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl font-bold" style={{ background: theme.tint, color: theme.ink }}>
                                        <MapPin className="w-4 h-4" /> الموقع على الخريطة
                                    </a>
                                )}
                            </div>
                        )}
                        {page.accept_messages && (
                            <div className={`${hasContact ? 'lg:col-span-3' : 'lg:col-span-5'} rounded-2xl ring-1 ring-gray-200 shadow-xl shadow-gray-900/5 p-6`}>
                                <h2 className="text-xl font-extrabold text-gray-900 mb-5">راسل إدارة المدرسة</h2>
                                <MessageForm slug={page.slug} theme={theme} />
                            </div>
                        )}
                    </section>
                )}
            </main>

            <footer className="border-t border-gray-100 py-6 text-center text-sm text-gray-500">
                <Link to="/" className="inline-flex items-center gap-2 hover:text-gray-700">
                    <BrandMark className="w-5 h-5" /> صفحة على منصة {PLATFORM_NAME}
                </Link>
            </footer>
        </div>
    );
}
