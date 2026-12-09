import { useState } from 'react';
import api from '../api';
import AuthCard, { authButtonClass, authInputClass, resetErrorText } from '../components/AuthCard';

function ForgotPassword() {
    const [identifier, setIdentifier] = useState('');
    const [sent, setSent] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const res = await api.requestPasswordReset(identifier.trim());
            setSent(res.message);
        } catch (err) {
            setError(resetErrorText(err, 'تعذر إرسال الطلب، حاول لاحقاً.'));
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthCard title="نسيت كلمة المرور؟" subtitle="سنرسل رابط تعيين كلمة مرور جديدة إلى بريدك المسجل." error={error} success={sent}>
            {sent ? (
                <p className="text-sm text-gray-500 text-center">
                    لم تصلك الرسالة؟ تحقق من مجلد الرسائل غير المرغوبة، أو اطلب من مدير المدرسة إضافة بريدك إلى حسابك.
                </p>
            ) : (
                <form onSubmit={submit} className="space-y-5">
                    <label className="block text-gray-700 font-medium">اسم الدخول أو البريد الإلكتروني
                        <input required value={identifier} onChange={(e) => setIdentifier(e.target.value)}
                            className={`${authInputClass} mt-2`} dir="ltr" autoComplete="username" />
                    </label>
                    <button type="submit" disabled={loading} className={authButtonClass}>
                        {loading ? 'جاري الإرسال...' : 'إرسال رابط الاستعادة'}
                    </button>
                </form>
            )}
        </AuthCard>
    );
}

export default ForgotPassword;
