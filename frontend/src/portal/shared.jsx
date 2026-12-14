/** Pieces shared by the portal pages: page title, spinner, footer, school heading, money, contact and notification cards, attachment picker. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, Loader2, Bell, BellOff, Paperclip, Phone, Share } from 'lucide-react';
import BrandMark from '../components/BrandMark';
import ColorModeSwitch from '../components/ColorModeSwitch';
import { MAKER, PLATFORM_NAME } from '../lib/brand';
import { formatMoney } from '../lib/format';
import { themeOf } from '../lib/schoolThemes';
import { ATTACH_ACCEPT, ATTACH_MAX } from '../lib/openBlob';
import { disablePush, enablePush, pushState } from './push';

export const field = 'w-full px-4 py-3 rounded-xl border border-gray-200 bg-white focus:border-gray-400 focus:ring-2 focus:ring-gray-200 outline-none transition-all';

export function useTitle(title) {
    useEffect(() => { document.title = title; }, [title]);
}

export function Spinner() {
    return (
        <div className="flex items-center justify-center py-24">
            <Loader2 className="w-8 h-8 animate-spin text-gray-600" />
        </div>
    );
}

export function Footer() {
    return (
        <footer className="py-8 flex flex-col items-center gap-3 text-xs text-gray-600 print:hidden">
            {/* Icons only on a narrow phone: five names do not fit 320 px. */}
            <ColorModeSwitch labelClass="hidden sm:inline" />
            <Link to="/" className="inline-flex items-center gap-1.5 hover:text-gray-600">
                <BrandMark className="w-4 h-4" /> تعمل على {PLATFORM_NAME}
            </Link>
            <p>
                مدعوم من{' '}
                <a href={MAKER.url} target="_blank" rel="noopener noreferrer" className="font-bold text-gray-700 underline underline-offset-4 hover:text-gray-900">{MAKER.name}</a>
            </p>
        </footer>
    );
}

export function SchoolLogo({ school, className = 'w-12 h-12' }) {
    const theme = themeOf(school.theme);
    return (
        <span className={`${className} shrink-0 rounded-xl bg-white ring-1 ring-gray-100 flex items-center justify-center overflow-hidden`}>
            {school.logo
                ? <img src={school.logo} alt="" className="w-full h-full object-contain p-1" />
                : <GraduationCap className="w-1/2 h-1/2" style={{ color: theme.main }} />}
        </span>
    );
}

export function SchoolHeading({ school, theme, subtitle }) {
    return (
        <div className="text-center">
            <SchoolLogo school={school} className="w-16 h-16 mx-auto shadow-sm" />
            <h1 className="mt-4 text-xl font-extrabold" style={{ color: theme.ink }}>{school.name}</h1>
            <p className="mt-1 text-gray-600">{subtitle}</p>
        </div>
    );
}

export function Money({ value, className = '' }) {
    return <span className={className}>{formatMoney(value)} <span className="text-xs font-normal">ج.س</span></span>;
}

export function ContactSchool({ school }) {
    if (!school.phone) return null;
    return (
        <a href={`tel:${school.phone}`} className="flex items-center gap-3 bg-white/70 rounded-2xl p-4 text-sm text-gray-600">
            <Phone className="w-4 h-4 shrink-0" />
            <span>لأي استفسار عن الرسوم اتصل بالمدرسة: <span dir="ltr" className="font-bold">{school.phone}</span></span>
        </a>
    );
}

// ------------------------------------------------------------- notifications

export function NotifyCard({ theme }) {
    const [state, setState] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => { pushState().then(setState).catch(() => setState('unsupported')); }, []);

    const turnOn = async () => {
        setBusy(true);
        try { setState(await enablePush()); } catch { setState('unsupported'); } finally { setBusy(false); }
    };
    const turnOff = async () => {
        setBusy(true);
        await disablePush();
        setState('off');
        setBusy(false);
    };

    if (!state || state === 'unsupported') return null;
    if (state === 'install') {
        return (
            <div className="flex gap-3 bg-white/70 rounded-2xl p-4 text-sm text-gray-600">
                <Share className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.main }} />
                <span>لتصلك إشعارات ردود المدرسة على الآيفون: اضغط زر المشاركة في Safari ثم «إضافة إلى الشاشة الرئيسية»، وافتح البوابة من أيقونتها.</span>
            </div>
        );
    }
    if (state === 'on') {
        return (
            <p className="flex items-center gap-2 text-sm text-gray-600 px-1">
                <Bell className="w-4 h-4" style={{ color: theme.main }} /> إشعارات ردود المدرسة مفعّلة على هذا الجهاز.
                <button onClick={turnOff} disabled={busy} className="underline text-gray-600">إيقاف</button>
            </p>
        );
    }
    if (state === 'denied') {
        return (
            <p className="flex gap-2 text-sm text-gray-600 bg-white/70 rounded-2xl p-4">
                <BellOff className="w-4 h-4 mt-0.5 shrink-0" /> الإشعارات محظورة في هذا المتصفح. اسمح بها من إعدادات الموقع إن أردتها.
            </p>
        );
    }
    return (
        <div className="flex items-center gap-3 bg-white rounded-3xl shadow-sm p-4">
            <Bell className="w-5 h-5 shrink-0" style={{ color: theme.main }} />
            <p className="flex-1 text-sm text-gray-700">اعرف فور رد المدرسة على رسائلك.</p>
            <button onClick={turnOn} disabled={busy} className="shrink-0 px-4 py-2 rounded-xl text-white text-sm font-bold disabled:opacity-60" style={{ background: theme.main }}>
                {busy ? '...' : 'تفعيل الإشعارات'}
            </button>
        </div>
    );
}

// ------------------------------------------------------------- messages

export function AttachInput({ file, setFile, setError }) {
    return (
        <div className="flex items-center gap-2 text-sm">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 font-medium cursor-pointer">
                <Paperclip className="w-4 h-4" /> {file ? 'تغيير المرفق' : 'إرفاق صورة أو PDF'}
                <input type="file" accept={ATTACH_ACCEPT} className="sr-only" onChange={(e) => {
                    const f = e.target.files[0];
                    e.target.value = '';
                    if (f && f.size > ATTACH_MAX) { setError('المرفق أكبر من 3 ميجابايت.'); return; }
                    setFile(f || null);
                }} />
            </label>
            {file && (
                <span className="min-w-0 flex items-center gap-1 text-gray-600">
                    <span className="truncate max-w-40" dir="ltr">{file.name}</span>
                    <button type="button" onClick={() => setFile(null)} className="text-red-600 font-bold px-1" aria-label="إزالة المرفق">×</button>
                </span>
            )}
        </div>
    );
}
