import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { KeyRound, UserCog } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate, normalizeArabic } from '../../lib/format';

/**
 * The platform's owner accounts (المالك): who runs which schools, whether
 * the account is in use, and help to get back in. Account details only:
 * nothing from inside the schools.
 */
function Owners() {
    const { isPlatformAdmin } = useAuth();
    const [owners, setOwners] = useState(null);
    const [failed, setFailed] = useState(null);
    const [search, setSearch] = useState('');
    const [result, setResult] = useState(null);
    const [toast, setToast] = useState(null);
    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };

    // Once the list is on screen, a failed refresh only warns; the list stays.
    const load = () => api.getOwners().then(setOwners).catch((err) => {
        const message = errorText(err, 'تعذر تحميل الحسابات');
        if (owners) notify('error', message);
        else setFailed(message);
    });
    const retry = () => { setFailed(null); load(); };
    useEffect(() => {
        if (!isPlatformAdmin) return;
        load();
    }, [isPlatformAdmin]);
    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;

    const sendLink = async (owner) => {
        const home = owner.schools.find((s) => s.home);
        const how = owner.email ? `سيُرسل إلى بريده (${owner.email}).` : 'الحساب بلا بريد: سيظهر الرابط هنا لتسلّمه له بنفسك.';
        if (!window.confirm(`إرسال رابط تعيين كلمة مرور للحساب ${owner.username}؟\n${how}`)) return;
        try {
            const res = await api.sendAdminResetLink(home.id, owner.id);
            setResult({ ...res, username: owner.username });
            if (res.sent_by_email) notify('success', 'أُرسل الرابط إلى بريد الحساب');
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الرابط'));
        }
    };

    const q = normalizeArabic(search);
    const shown = (owners || []).filter((o) => !q || [o.username, o.name, ...o.schools.map((s) => s.name)]
        .some((v) => v && normalizeArabic(v).includes(q)));

    return (
        <div className="space-y-6">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div>
                <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><UserCog className="w-7 h-7 text-primary-600" /> حسابات الملاك</h1>
                <p className="text-gray-600">
                    مالك المدرسة (المدير العام) وما يديره من مدارس. تُضاف المدرسة إلى حساب مالك عند إنشائها فقط: يطلبها المالك
                    من لوحته فتُضاف لحسابه حين تُنشأ، أو تختاره عند إنشاء المدرسة. لا تظهر هنا أي بيانات من داخل المدارس.
                </p>
            </div>

            {result && !result.sent_by_email && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm space-y-2">
                    <p className="text-amber-900">رابط لمرة واحدة للحساب <b dir="ltr">{result.username}</b>، صالح {result.minutes} دقيقة. سلّمه لصاحبه فقط:</p>
                    <input readOnly value={result.link} dir="ltr" className="w-full px-3 py-2 rounded-lg border border-amber-200 bg-white text-xs" onFocus={(e) => e.target.select()} />
                    <div className="flex gap-2">
                        <button onClick={() => navigator.clipboard?.writeText(result.link).then(() => notify('success', 'نُسخ الرابط'))} className="px-3 py-1.5 rounded-lg bg-white border border-amber-200">نسخ</button>
                        <a href={`https://wa.me/?text=${encodeURIComponent(`رابط تعيين كلمة مرور جديدة لحسابك (${result.username}):\n${result.link}`)}`}
                            target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-white border border-amber-200">واتساب</a>
                        <button onClick={() => setResult(null)} className="px-3 py-1.5 rounded-lg text-amber-800">إخفاء</button>
                    </div>
                </div>
            )}

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث باسم الحساب أو المدرسة"
                    aria-label="بحث في حسابات الملاك"
                    className="w-full sm:w-80 px-3 py-2 rounded-lg border border-gray-200 text-sm mb-4 placeholder:text-gray-600" />
                {owners === null && failed ? <LoadError message={failed} onRetry={retry} /> : owners === null ? (
                    <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" /></div>
                ) : shown.length === 0 ? <p className="text-center text-gray-600 py-8">لا توجد حسابات.</p> : (
                    <div className="divide-y divide-gray-100">
                        {shown.map((o) => {
                            return (
                                <div key={o.id} className="py-4 flex flex-wrap items-start justify-between gap-4">
                                    <div className="min-w-0">
                                        <p className={`font-medium ${o.is_active ? 'text-gray-800' : 'text-gray-600 line-through'}`}>
                                            {o.name || o.username} <span className="text-sm text-gray-600 font-mono" dir="ltr">@{o.username}</span>
                                        </p>
                                        <p className="text-xs text-gray-600 mt-0.5">
                                            {o.email ? <span dir="ltr">{o.email}</span> : <span className="text-amber-600">بلا بريد</span>}
                                            {' · '}
                                            {!o.activated ? <span className="text-amber-600">لم يعيّن كلمة مروره بعد</span>
                                                : `آخر دخول: ${o.last_login ? formatDate(o.last_login) : '—'}`}
                                            {o.two_factor && ' · التحقق بخطوتين مفعّل'}
                                            {o.multi_school && <span className="text-violet-700"> · Enterprise</span>}
                                        </p>
                                        <div className="flex flex-wrap gap-2 mt-2">
                                            {o.schools.map((s) => (
                                                <span key={s.id} className={`inline-flex items-center gap-1 ps-3 pe-1 py-1 rounded-lg text-sm border ${s.home ? 'bg-primary-50 border-primary-100 text-primary-800' : 'bg-gray-50 border-gray-100 text-gray-700'}`}>
                                                    <Link to={`/dashboard/schools/${s.id}`} className="hover:underline">{s.name}</Link>
                                                    {!s.is_active && <span className="text-xs text-red-500">(موقوفة)</span>}
                                                    {s.home && <span className="text-xs text-primary-600 pe-2">الأولى</span>}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        {o.is_active && (
                                            <button onClick={() => sendLink(o)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm bg-gray-100 text-gray-700 hover:bg-gray-200">
                                                <KeyRound className="w-4 h-4" /> {o.activated ? 'رابط كلمة مرور' : 'إعادة رابط التفعيل'}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

export default Owners;
