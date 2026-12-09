import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api';
import AuthCard, { authButtonClass, authInputClass, resetErrorText } from '../components/AuthCard';

function ResetPassword() {
    const [params] = useSearchParams();
    const uid = params.get('uid') || '';
    const token = params.get('token') || '';
    const [username, setUsername] = useState(null);
    const [invalid, setInvalid] = useState('');
    const [password, setPassword] = useState('');
    const [repeat, setRepeat] = useState('');
    const [error, setError] = useState('');
    const [done, setDone] = useState('');
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        api.checkPasswordReset(uid, token)
            .then((res) => setUsername(res.username))
            .catch((err) => setInvalid(resetErrorText(err, 'رابط الاستعادة غير صالح.')));
    }, [uid, token]);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        if (password !== repeat) {
            setError('كلمتا المرور غير متطابقتين.');
            return;
        }
        setLoading(true);
        try {
            const res = await api.confirmPasswordReset(uid, token, password);
            setDone(res.message);
        } catch (err) {
            setError(resetErrorText(err, 'تعذر تغيير كلمة المرور.'));
        } finally {
            setLoading(false);
        }
    };

    if (invalid) {
        return (
            <AuthCard title="تعيين كلمة مرور جديدة" error={invalid}>
                <Link to="/forgot-password" className={`${authButtonClass} block text-center`}>طلب رابط جديد</Link>
            </AuthCard>
        );
    }

    return (
        <AuthCard
            title="تعيين كلمة مرور جديدة"
            subtitle={username ? <>للحساب <span className="font-mono" dir="ltr">{username}</span></> : 'جاري التحقق من الرابط...'}
            error={error}
            success={done}
        >
            {done ? (
                <Link to="/login" className={`${authButtonClass} block text-center`}>تسجيل الدخول</Link>
            ) : username && (
                <form onSubmit={submit} className="space-y-5">
                    <label className="block text-gray-700 font-medium">كلمة المرور الجديدة
                        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)}
                            className={`${authInputClass} mt-2`} autoComplete="new-password" />
                    </label>
                    <label className="block text-gray-700 font-medium">تأكيد كلمة المرور
                        <input type="password" required minLength={8} value={repeat} onChange={(e) => setRepeat(e.target.value)}
                            className={`${authInputClass} mt-2`} autoComplete="new-password" />
                    </label>
                    <p className="text-xs text-gray-500">8 أحرف على الأقل، ولا تكون أرقاماً فقط أو كلمة شائعة.</p>
                    <button type="submit" disabled={loading} className={authButtonClass}>
                        {loading ? 'جاري الحفظ...' : 'حفظ كلمة المرور'}
                    </button>
                </form>
            )}
        </AuthCard>
    );
}

export default ResetPassword;
