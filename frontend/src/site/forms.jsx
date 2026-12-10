import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Copy, Check } from 'lucide-react';

export const fieldClass =
    'w-full px-4 py-3 rounded-xl border border-gray-300 bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all';

export function Field({ label, hint, required, error, children, className = '' }) {
    return (
        <label className={`block ${className}`}>
            <span className="block text-sm font-bold text-gray-700 mb-1.5">
                {label} {required && <span className="text-red-500">*</span>}
            </span>
            {children}
            {error ? <span className="block text-xs text-red-600 mt-1">{error}</span>
                : hint && <span className="block text-xs text-gray-600 mt-1">{hint}</span>}
        </label>
    );
}

/** Field errors from a DRF 400, or a single message for the form. */
export function readErrors(err) {
    const data = err?.data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
        const fields = {};
        for (const [key, value] of Object.entries(data)) {
            fields[key] = Array.isArray(value) ? value[0] : String(value);
        }
        return { fields, message: fields.error || fields.detail || fields.non_field_errors || 'راجع الحقول المعلّمة بالأحمر.' };
    }
    const message = err?.message || '';
    if (/throttled/i.test(message)) return { fields: {}, message: 'طلبات كثيرة من هذا الجهاز. انتظر قليلاً ثم حاول مرة أخرى.' };
    return { fields: {}, message: message && message !== 'An error occurred' ? message : 'تعذر الإرسال. تحقق من اتصالك وحاول مرة أخرى.' };
}

/** Shown once a request is in: its tracking code and what happens next. */
export function SubmittedCard({ code, title, children }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch { /* clipboard unavailable: the code is on screen */ }
    };
    return (
        <div className="text-center py-4">
            <span className="w-16 h-16 rounded-full bg-primary-100 text-primary-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
            </span>
            <h2 className="mt-5 text-2xl font-extrabold text-gray-900">{title}</h2>
            <div className="mt-4 text-gray-600 leading-8">{children}</div>
            <div className="mt-6 inline-flex items-center gap-3 rounded-2xl bg-gray-50 ring-1 ring-gray-200 px-5 py-4">
                <div className="text-right">
                    <p className="text-xs text-gray-600">رقم طلبك</p>
                    <p className="text-2xl font-extrabold tracking-wider text-gray-900" dir="ltr">{code}</p>
                </div>
                <button type="button" onClick={copy} className="p-2 rounded-lg hover:bg-white text-gray-600 hover:text-primary-700" aria-label="نسخ رقم الطلب">
                    {copied ? <Check className="w-5 h-5 text-primary-600" /> : <Copy className="w-5 h-5" />}
                </button>
            </div>
            <p className="mt-3 text-sm text-gray-600">احتفظ بهذا الرقم؛ تتابع به طلبك مع رقم هاتفك.</p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Link to={`/track?code=${code}`} className="px-5 py-2.5 rounded-xl bg-primary-700 text-white font-bold hover:bg-primary-800">تتبع الطلب</Link>
                <Link to="/" className="px-5 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-bold hover:bg-gray-200">الصفحة الرئيسية</Link>
            </div>
        </div>
    );
}

/** A field bots fill and people never see. */
export function Honeypot({ value, onChange }) {
    return (
        <div aria-hidden style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', opacity: 0, pointerEvents: 'none' }}>
            <label>الموقع الإلكتروني<input tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} /></label>
        </div>
    );
}
