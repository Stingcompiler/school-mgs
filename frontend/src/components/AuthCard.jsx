import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import BrandMark from './BrandMark';
import { PLATFORM_NAME } from '../lib/brand';

/** The centered card used by the login and password reset pages. */
export default function AuthCard({ title, subtitle, error, success, children }) {
    useEffect(() => { document.title = `${title} · ${PLATFORM_NAME}`; }, [title]);
    return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4 py-16" dir="rtl">
            <div className="w-full max-w-md relative z-10">
                <Link to="/login" className="inline-flex items-center gap-2 text-primary-800 hover:underline mb-5 transition-colors">
                    <span>→ العودة لتسجيل الدخول</span>
                </Link>
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-md p-5 sm:p-8">
                    <div className="text-center mb-8">
                        <BrandMark className="w-14 h-14 mx-auto mb-3" />
                        <p className="text-sm font-bold text-primary-700 mb-4">{PLATFORM_NAME}</p>
                        <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
                        {subtitle && <p className="text-gray-600 mt-2">{subtitle}</p>}
                    </div>
                    {error && (
                        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-100 flex items-center gap-3 text-red-600">
                            <AlertCircle className="w-5 h-5 flex-shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}
                    {success && (
                        <div className="mb-6 p-4 rounded-xl bg-green-50 border border-green-100 flex items-start gap-3 text-green-700">
                            <CheckCircle2 className="w-5 h-5 flex-shrink-0 mt-0.5" />
                            <span>{success}</span>
                        </div>
                    )}
                    {children}
                </div>
            </div>
        </div>
    );
}

export const authInputClass =
    'w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all';
export const authButtonClass =
    'w-full py-3.5 rounded-xl bg-primary-700 text-white font-bold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed';

export function resetErrorText(err, fallback) {
    const message = err?.message || '';
    if (/throttled/i.test(message)) return 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.';
    return message && message !== 'An error occurred' ? message : fallback;
}
