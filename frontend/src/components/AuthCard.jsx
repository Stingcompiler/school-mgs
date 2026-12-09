import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import logo from '../assets/sl.jpg';

/** The centered card used by the login and password reset pages. */
export default function AuthCard({ title, subtitle, error, success, children }) {
    return (
        <div className="min-h-screen flex items-center justify-center gradient-hero p-4" dir="rtl">
            <div className="w-full max-w-md relative z-10">
                <Link to="/login" className="inline-flex items-center gap-2 text-white/80 hover:text-white mb-8 transition-colors">
                    <span>← العودة لتسجيل الدخول</span>
                </Link>
                <div className="bg-white rounded-3xl shadow-2xl p-8 animate-fadeIn">
                    <div className="text-center mb-8">
                        <div className="w-20 h-20 rounded-2xl gradient-primary flex items-center justify-center mx-auto mb-4 shadow-lg shadow-primary-500/30">
                            <div className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center bg-white shadow-sm ring-1 ring-gray-100">
                                <img src={logo} alt="" className="w-full h-full object-contain" />
                            </div>
                        </div>
                        <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
                        {subtitle && <p className="text-gray-500 mt-2">{subtitle}</p>}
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
    'w-full py-3.5 rounded-xl gradient-primary text-white font-bold hover:opacity-90 transition-opacity shadow-lg shadow-primary-500/30 disabled:opacity-50 disabled:cursor-not-allowed';

export function resetErrorText(err, fallback) {
    const message = err?.message || '';
    if (/throttled/i.test(message)) return 'محاولات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.';
    return message && message !== 'An error occurred' ? message : fallback;
}
