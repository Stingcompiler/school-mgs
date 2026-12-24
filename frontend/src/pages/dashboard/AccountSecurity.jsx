import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { CheckCircle2, ShieldCheck, Smartphone } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { toLatinDigits } from '../../lib/format';

/**
 * The operator's two-step sign-in. Required before any platform page
 * opens (the server enforces it; see backend/school/operator_auth.py).
 */
export default function AccountSecurity() {
    const { user, refreshUser, isPlatformAdmin } = useAuth();
    const navigate = useNavigate();
    const security = user?.security || {};
    const [setup, setSetup] = useState(null);
    const [qr, setQr] = useState('');
    const [code, setCode] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => { document.title = 'أمان الحساب'; }, []);

    useEffect(() => {
        if (!setup) return;
        QRCode.toDataURL(setup.uri, { margin: 1, width: 220 }).then(setQr).catch(() => setQr(''));
    }, [setup]);

    const start = async () => {
        setError('');
        setBusy(true);
        try {
            setSetup(await api.twoFactorSetup());
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    const confirm = async (e) => {
        e.preventDefault();
        setError('');
        setBusy(true);
        try {
            const res = await api.twoFactorEnable(code);
            refreshUser(res.user);
            navigate('/dashboard/platform', { replace: true });
        } catch (err) {
            setError(err.data?.code?.[0] || err.message);
        } finally {
            setBusy(false);
        }
    };

    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;

    if (security.two_factor && !security.mfa) {
        return (
            <Panel>
                <p className="text-gray-700">التحقق بخطوتين مفعّل لهذا الحساب، لكن هذه الجلسة بدأت قبل تفعيله. سجّل الخروج ثم ادخل من جديد بكلمة المرور ورمز التطبيق.</p>
            </Panel>
        );
    }

    if (security.mfa) {
        return (
            <Panel>
                <p className="flex items-center gap-2 text-green-700 font-bold"><CheckCircle2 className="w-5 h-5" /> التحقق بخطوتين مفعّل.</p>
                <p className="text-sm text-gray-600 mt-3">
                    كل دخول لهذا الحساب يحتاج كلمة المرور ورمزاً من تطبيق المصادقة في هاتفك. إن فقدت الهاتف،
                    يُعطَّل التحقق من الخادم بالأمر <code dir="ltr" className="px-1 rounded bg-gray-100">manage.py reset_two_factor {user?.username}</code> ثم تُعيد الإعداد.
                </p>
            </Panel>
        );
    }

    return (
        <Panel>
            <p className="text-gray-700">
                حساب المشغّل يتحكم في اشتراكات كل المدارس، لذلك لا تُفتح صفحات المنصة قبل تفعيل التحقق بخطوتين:
                بعدها يحتاج الدخول كلمة المرور <strong>و</strong>رمزاً يتغير كل 30 ثانية في هاتفك، فلا تكفي كلمة مرور مسروقة وحدها.
            </p>
            {error && <p className="mt-4 p-3 rounded-xl bg-red-50 text-red-700 text-sm">{error}</p>}
            {!setup ? (
                <button type="button" onClick={start} disabled={busy}
                    className="mt-5 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-bold disabled:opacity-50">
                    ابدأ الإعداد
                </button>
            ) : (
                <form onSubmit={confirm} className="mt-5 space-y-5">
                    <ol className="space-y-4 text-sm text-gray-700 list-decimal pr-5">
                        <li>
                            ثبّت تطبيق مصادقة في هاتفك إن لم يكن لديك: Google Authenticator أو Microsoft Authenticator.
                        </li>
                        <li>
                            في التطبيق اختر «إضافة حساب» ثم امسح هذا الرمز:
                            <div className="mt-3 flex flex-col sm:flex-row items-start gap-4">
                                {qr && <img src={qr} alt="رمز QR لإضافة الحساب إلى تطبيق المصادقة" className="w-44 h-44 rounded-xl bg-white p-2 ring-1 ring-gray-200" />}
                                <div className="text-xs text-gray-600">
                                    <p className="flex items-center gap-1"><Smartphone className="w-4 h-4" /> تتصفح من الهاتف نفسه؟</p>
                                    <a href={setup.uri} className="text-primary-700 underline font-bold">افتح في تطبيق المصادقة</a>
                                    <p className="mt-2">أو اكتب هذا المفتاح يدوياً:</p>
                                    <code dir="ltr" className="block mt-1 p-2 rounded bg-gray-100 text-gray-800 break-all select-all">
                                        {setup.secret.match(/.{1,4}/g).join(' ')}
                                    </code>
                                </div>
                            </div>
                        </li>
                        <li>
                            اكتب الرمز الظاهر في التطبيق الآن:
                            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" required
                                value={code} onChange={(e) => setCode(toLatinDigits(e.target.value).replace(/\D/g, ''))}
                                className="mt-2 block w-48 px-4 py-2.5 rounded-xl border border-gray-200 text-center text-xl tracking-[0.4em] font-bold"
                                placeholder="000000" aria-label="رمز التحقق" />
                        </li>
                    </ol>
                    <button type="submit" disabled={busy || code.length !== 6}
                        className="px-5 py-2.5 rounded-xl bg-primary-700 text-white font-bold disabled:opacity-50">
                        تفعيل
                    </button>
                </form>
            )}
        </Panel>
    );
}

function Panel({ children }) {
    return (
        <div className="max-w-2xl">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-800 mb-2">
                <ShieldCheck className="w-7 h-7 text-primary-700" /> أمان الحساب
            </h1>
            <p className="text-gray-600 mb-6">التحقق بخطوتين لحساب مشغّل المنصة.</p>
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">{children}</div>
        </div>
    );
}
