import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Lock, User, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import BrandMark from '../components/BrandMark';
import { PLATFORM_NAME } from '../lib/brand';
import ColorModeSwitch from '../components/ColorModeSwitch';
import { toLatinDigits } from '../lib/format';

function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { login, loginOtp } = useAuth();
  const [ticket, setTicket] = useState('');
  const [code, setCode] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  const { from } = location.state || {};

  useEffect(() => { document.title = `تسجيل الدخول · ${PLATFORM_NAME}`; }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = ticket ? await loginOtp(ticket, code) : await login(username, password);
      if (response.otp_required) {
        setTicket(response.ticket);
        return;
      }
      const { user, back } = response;
      // Operators start on the platform's own dashboard.
      navigate(back && from ? `${from.pathname}${from.search || ''}` : (user?.is_platform_admin ? '/dashboard/platform' : '/dashboard'), { replace: true });
    } catch (err) {
      setError(err.message || 'تعذر الدخول. تحقق من اسم المستخدم وكلمة المرور.');
      if (ticket && err.status === 401 && /انتهت/.test(err.message || '')) {
        setTicket('');
        setCode('');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4 py-16" dir="rtl">
      <div className="absolute top-4 inset-x-0 z-10 flex justify-center">
        <ColorModeSwitch labelClass="hidden sm:inline" />
      </div>

      <div className="w-full max-w-md relative z-10">
        {/* Back to Home */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-primary-800 hover:underline mb-5 transition-colors"
        >
          <span>→ العودة للرئيسية</span>
        </Link>

        {/* Login Card */}
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-md p-5 sm:p-8">
          {/* Logo */}
          <div className="text-center mb-8">
            <BrandMark className="w-14 h-14 mx-auto mb-3" />
            <h1 className="text-2xl font-bold text-gray-800">{PLATFORM_NAME}</h1>
            <p className="text-gray-700 mt-4 font-medium">تسجيل الدخول إلى لوحة المدرسة</p>
          </div>

          {/* Error Message */}
          {error && (
            <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-100 flex items-center gap-3 text-red-600">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {ticket ? (
              <div>
                <label htmlFor="login-code" className="block text-gray-700 font-medium mb-2">رمز التحقق</label>
                <p className="text-sm text-gray-600 mb-3">افتح تطبيق المصادقة في هاتفك واكتب الرمز المكوّن من 6 أرقام.</p>
                <input
                  id="login-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  dir="ltr"
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(toLatinDigits(e.target.value).replace(/\D/g, ''))}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 text-center text-2xl tracking-[0.5em] font-bold focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none"
                  placeholder="000000"
                  required
                />
                <button type="button" onClick={() => { setTicket(''); setCode(''); setError(''); }}
                  className="mt-3 text-sm text-gray-600 hover:text-gray-700">→ رجوع</button>
              </div>
            ) : (<>
            <div>
              <label htmlFor="login-username" className="block text-gray-700 font-medium mb-2">اسم المستخدم أو البريد الإلكتروني</label>
              <div className="relative">
                <User className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600" />
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  dir="ltr"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pr-12 pl-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                  placeholder="اسم المستخدم أو البريد"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-gray-700 font-medium mb-2">كلمة المرور</label>
              <div className="relative">
                <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600" />
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pr-12 pl-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                  placeholder="أدخل كلمة المرور"
                  required
                />
              </div>
            </div>
            </>)}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3.5 rounded-xl bg-primary-700 text-white font-bold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                  جارٍ الدخول…
                </span>
              ) : (
                ticket ? 'تأكيد' : 'تسجيل الدخول'
              )}
            </button>
          </form>
          <div className="text-center mt-5">
            <Link to="/forgot-password" className="text-sm text-primary-700 hover:underline">نسيت كلمة المرور؟</Link>
          </div>
          {/* Parents often land here first: their sign-in is the school's portal, not this page. */}
          <p className="mt-4 border-t border-gray-100 pt-4 text-center text-sm text-gray-700">
            ولي أمر أو طالب؟ <Link to="/portal" className="font-bold text-primary-700 underline">ادخل من بوابة أولياء الأمور</Link>
          </p>
        </div>
      </div>
    </div >
  );
}

export default LoginPage;
