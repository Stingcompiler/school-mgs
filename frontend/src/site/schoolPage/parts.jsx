/** Pieces every school page layout shares: contact form, contact list, facts, footer. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    BadgeCheck, CalendarDays, CheckCircle2, Facebook, GraduationCap, Loader2, Mail, MapPin, MessageCircle, Phone, Send, Users,
} from 'lucide-react';
import api from '../../api';
import BrandMark from '../../components/BrandMark';
import { PLATFORM_NAME } from '../../lib/brand';
import { Field, fieldClass, Honeypot, readErrors } from '../forms';
import { LOCALE, countWord, formatMoney } from '../../lib/format';

export function NotFound() {
    return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center" dir="rtl">
            <BrandMark className="w-14 h-14" />
            <h1 className="text-2xl font-extrabold text-gray-900">هذه الصفحة غير متاحة</h1>
            <p className="text-gray-600">ربما لم تُنشر بعد، أو تغيّر رابطها.</p>
            <Link to="/schools" className="text-primary-700 font-bold">تصفّح المدارس على {PLATFORM_NAME}</Link>
        </div>
    );
}

/** Founded, students, stages (only what the school chose to show), and its plan on the platform. */
export function pageFacts(page) {
    return [
        page.founded_year && { icon: CalendarDays, label: 'تأسست', value: page.founded_year },
        page.students !== null && page.students > 0 && { icon: Users, label: 'طالب وطالبة', value: page.students.toLocaleString(LOCALE) },
        page.stages.length > 0 && { icon: GraduationCap, label: 'المراحل', value: page.stages.map((s) => s.label).join(' · ') },
        page.plan && { icon: BadgeCheck, label: 'الباقة', value: page.plan },
    ].filter(Boolean);
}

export const hasContact = (page, wa) => Boolean(page.phone || wa || page.email || page.address || page.map_url || page.facebook_url);

export function Logo({ page, theme, className = 'w-28 h-28', rounded = 'rounded-2xl' }) {
    return (
        <div className={`${className} ${rounded} bg-white flex items-center justify-center overflow-hidden shrink-0`}>
            {page.logo
                ? <img src={page.logo} alt={page.name} className="w-full h-full object-contain p-2" />
                : <GraduationCap className="w-1/2 h-1/2" style={{ color: theme.main }} />}
        </div>
    );
}

export function ContactList({ page, theme, wa }) {
    const icon = (Icon) => <Icon className="w-5 h-5 shrink-0" style={{ color: theme.main }} aria-hidden />;
    return (
        <div className="space-y-4">
            <ul className="space-y-3 text-gray-700">
                {page.phone && <li><a href={`tel:${page.phone}`} className="flex items-center gap-3 hover:underline">{icon(Phone)} <span dir="ltr">{page.phone}</span></a></li>}
                {wa && <li><a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-3 hover:underline">{icon(MessageCircle)} واتساب</a></li>}
                {page.email && <li><a href={`mailto:${page.email}`} className="flex items-center gap-3 hover:underline">{icon(Mail)} <span dir="ltr">{page.email}</span></a></li>}
                {page.address && <li className="flex items-center gap-3">{icon(MapPin)} {page.address}</li>}
                {page.facebook_url && <li><a href={page.facebook_url} target="_blank" rel="noreferrer" className="flex items-center gap-3 hover:underline">{icon(Facebook)} صفحتنا على فيسبوك</a></li>}
            </ul>
            {page.map_url && (
                <a href={page.map_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl font-bold" style={{ background: theme.tint, color: theme.ink }}>
                    <MapPin className="w-4 h-4" aria-hidden /> الموقع على الخريطة
                </a>
            )}
        </div>
    );
}

export function MessageForm({ slug, theme }) {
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
                className="sm:col-span-2 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-white font-bold shadow-sm hover:opacity-95 disabled:opacity-60">
                {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />} أرسل إلى إدارة المدرسة
            </button>
        </form>
    );
}

export function PlatformFooter({ className = 'border-t border-gray-100 text-gray-600' }) {
    return (
        <footer className={`py-6 text-center text-sm ${className}`}>
            <Link to="/" className="inline-flex items-center gap-2 hover:underline">
                <BrandMark className="w-5 h-5" /> صفحة على منصة {PLATFORM_NAME}
            </Link>
        </footer>
    );
}

/** The Arabic word for a count: [one, two, three to ten, eleven and up]. */
export { countWord };

/** «صف واحد»، «صفّان»، «3 صفوف»، «11 صفاً». */
export function gradeCount(n) {
    return n <= 2 ? countWord(n, ['صف واحد', 'صفّان']) : `${n} ${countWord(n, [, , 'صفوف', 'صفاً'])}`;
}

/**
 * The school's stages and their classes, as set up in the dashboard.
 * `cards` puts each stage in a card; `rows` lists them one under another.
 */
/** «450,000 ج.س سنوياً · قسطان · كتب 50,000» for a grade, when the school shows its fees. */
function gradeFee(page, grade) {
    const fee = page.fees?.grades?.[grade];
    if (!fee) return null;
    const installments = fee.installments ? ` · ${fee.installments <= 2 ? countWord(fee.installments, ['قسط واحد', 'قسطان']) : `${fee.installments} أقساط`}` : '';
    const extras = fee.extras.map((x) => ` · ${x.label} ${formatMoney(x.amount)}`).join('');
    return `${formatMoney(fee.annual)} ج.س سنوياً${installments}${extras}`;
}

/** Where the fees come from: the school's own plan for the year, to ask about details. */
function FeesNote({ page }) {
    if (!page.fees) return null;
    return <p className="mt-3 text-sm text-gray-600">الرسوم المعروضة لعام {page.fees.year} حسب خطة الرسوم في المدرسة، شاملة الإضافات المذكورة. للتفاصيل والخصومات تواصلوا مع المدرسة.</p>;
}

export function StagesList({ page, theme, variant = 'cards' }) {
    if (variant === 'rows') {
        return (
            <ul className="divide-y divide-gray-200 border-y border-gray-200">
                {page.stages.map((s) => (
                    <li key={s.value} className="py-5 grid sm:grid-cols-[12rem_1fr] gap-3">
                        <div>
                            <h3 className="font-extrabold text-gray-900 text-lg">{s.label}</h3>
                            <p className="text-sm text-gray-600">{gradeCount(s.grades.length)}</p>
                        </div>
                        <ul className="flex flex-wrap gap-2">
                            {s.grades.map((g) => (
                                <li key={g} className="rounded-lg px-3 py-1.5 text-sm font-medium" style={{ background: theme.tint, color: theme.ink }}>
                                    {g}{gradeFee(page, g) && <span className="block text-xs font-normal">{gradeFee(page, g)}</span>}
                                </li>
                            ))}
                        </ul>
                    </li>
                ))}
                {page.fees && <li className="pb-2"><FeesNote page={page} /></li>}
            </ul>
        );
    }
    return (
        <div className={`grid gap-4 ${page.stages.length > 1 ? 'sm:grid-cols-2' : ''} ${page.stages.length > 2 ? 'lg:grid-cols-3' : ''}`}>
            {page.stages.map((s) => (
                <section key={s.value} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5">
                    <div className="flex items-baseline justify-between gap-3 pb-3 border-b border-dashed border-gray-300">
                        <h3 className="font-extrabold text-gray-900 text-lg">{s.label}</h3>
                        <span className="text-sm text-gray-600 shrink-0">{gradeCount(s.grades.length)}</span>
                    </div>
                    <ul className={`mt-3 text-gray-700 ${page.stages.length === 1 ? 'grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2' : 'space-y-2'}`}>
                        {s.grades.map((g) => (
                            <li key={g}>{g}{gradeFee(page, g) && <span className="block text-sm text-gray-600">{gradeFee(page, g)}</span>}</li>
                        ))}
                    </ul>
                </section>
            ))}
            {page.fees && <div className="sm:col-span-full"><FeesNote page={page} /></div>}
        </div>
    );
}

/** The owner's other schools with a live page, when the school chose to show them. */
export function GroupSchools({ page, theme }) {
    return (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {page.group.map((g) => (
                <li key={g.slug}>
                    <Link to={`/s/${g.slug}`} className="h-full flex items-center gap-4 rounded-2xl ring-1 ring-gray-200 bg-white p-4 hover:ring-gray-300">
                        <Logo page={g} theme={theme} className="w-14 h-14 ring-1 ring-gray-200" rounded="rounded-xl" />
                        <span className="min-w-0">
                            <span className="block font-bold text-gray-900">{g.name}</span>
                            {g.tagline && <span className="block text-sm text-gray-600 truncate">{g.tagline}</span>}
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
