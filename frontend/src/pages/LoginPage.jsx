import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { GraduationCap, Lock, User, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import BrandMark from '../components/BrandMark';
import { PLATFORM_NAME, PLATFORM_TAGLINE } from '../lib/brand';
import ColorModeSwitch from '../components/ColorModeSwitch';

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

  const from = location.state?.from?.pathname;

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
      const { user } = response;
      // Operators start on the platform's own dashboard.
      navigate(from || (user?.is_platform_admin ? '/dashboard/platform' : '/dashboard'), { replace: true });
    } catch (err) {
      setError(err.message || 'فشل تسجيل الدخول');
      if (ticket && err.status === 401 && /انتهت/.test(err.message || '')) {
        setTicket('');
        setCode('');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center gradient-hero p-4" dir="rtl">
      <ColorModeSwitch tone="onDark" className="absolute top-4 left-4 z-10" />
      <div className="absolute inset-0 bg-[url('data:image/svg+xml,%3Csvg%20width=%2260%22%20height=%2260%22%20viewBox=%220%200%2060%2060%22%20xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cg%20fill=%22none%22%20fill-rule=%22evenodd%22%3E%3Cg%20fill=%22%23ffffff%22%20fill-opacity=%220.05%22%3E%3Cpath%20d=%22M36%2034v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6%2034v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6%204V0H4v4H0v2h4v4h2V6h4V4H6z%22/%3E%3C/g%3E%3C/g%3E%3C/svg%3E')] opacity-50"></div>

      <div className="w-full max-w-md relative z-10">
        {/* Back to Home */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-white/80 hover:text-white mb-8 transition-colors"
        >
          <span>← العودة للرئيسية</span>
        </Link>

        {/* Login Card */}
        <div className="bg-white rounded-3xl shadow-2xl p-8 animate-fadeIn">
          {/* Logo */}
          <div className="text-center mb-8">
            <BrandMark className="w-20 h-20 mx-auto mb-4 drop-shadow-lg" />
            <h1 className="text-2xl font-bold text-gray-800">{PLATFORM_NAME}</h1>
            <p className="text-gray-500 mt-1 text-sm">{PLATFORM_TAGLINE}</p>
            <p className="text-gray-700 mt-4 font-medium">تسجيل الدخول إلى لوحة المدرسة</p>
          </div>

          {/* Error Message */}
          {error && (
            <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-100 flex items-center gap-3 text-red-600 animate-fadeIn">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            {ticket ? (
              <div>
                <label htmlFor="login-code" className="block text-gray-700 font-medium mb-2">رمز التحقق</label>
                <p className="text-sm text-gray-500 mb-3">افتح تطبيق المصادقة في هاتفك واكتب الرمز المكوّن من 6 أرقام.</p>
                <input
                  id="login-code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  dir="ltr"
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 text-center text-2xl tracking-[0.5em] font-bold focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none"
                  placeholder="000000"
                  required
                />
                <button type="button" onClick={() => { setTicket(''); setCode(''); setError(''); }}
                  className="mt-3 text-sm text-gray-500 hover:text-gray-700">← رجوع</button>
              </div>
            ) : (<>
            <div>
              <label htmlFor="login-username" className="block text-gray-700 font-medium mb-2">اسم المستخدم أو البريد الإلكتروني</label>
              <div className="relative">
                <User className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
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
                <Lock className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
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
              className="w-full py-3.5 rounded-xl gradient-primary text-white font-bold hover:opacity-90 transition-opacity shadow-lg shadow-primary-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                  جاري التسجيل...
                </span>
              ) : (
                ticket ? 'تأكيد' : 'تسجيل الدخول'
              )}
            </button>
          </form>
          <div className="text-center mt-5">
            <Link to="/forgot-password" className="text-sm text-primary-700 hover:underline">نسيت كلمة المرور؟</Link>
          </div>
        </div>
      </div>
    </div >
  );
}

export default LoginPage;
