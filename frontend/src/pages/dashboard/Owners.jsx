import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { KeyRound, Plus, UserCog, X } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate } from '../../lib/format';

/**
 * The platform's owner accounts (المالك): who runs which schools, whether
 * the account is in use, and help to get back in. Account details only:
 * nothing from inside the schools.
 */
function Owners() {
    const { isPlatformAdmin } = useAuth();
    const [owners, setOwners] = useState(null);
    const [schools, setSchools] = useState([]);
    const [search, setSearch] = useState('');
    const [adding, setAdding] = useState({});
    const [result, setResult] = useState(null);
    const [toast, setToast] = useState(null);
    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };

    const load = () => api.getOwners().then(setOwners).catch(() => notify('error', 'تعذر تحميل الحسابات'));
    useEffect(() => {
        if (!isPlatformAdmin) return;
        load();
        api.getSchools().then(setSchools).catch(() => {});
    }, [isPlatformAdmin]);
    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;

    const link = async (owner) => {
        const school = adding[owner.id];
        if (!school) return;
        const name = schools.find((s) => String(s.id) === school)?.name;
        if (!window.confirm(`سيدير ${owner.username} مدرسة «${name}» من حسابه نفسه، بكل صلاحيات المالك فيها. متابعة؟`)) return;
        try {
            await api.linkOwnerSchool(owner.id, Number(school));
            notify('success', 'رُبط الحساب بالمدرسة');
            setAdding({ ...adding, [owner.id]: '' });
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الربط'));
        }
    };

    const unlink = async (owner, school) => {
        if (!window.confirm(`إلغاء إدارة ${owner.username} لمدرسة «${school.name}»؟ تبقى بيانات المدرسة كما هي.`)) return;
        try {
            await api.unlinkOwnerSchool(owner.id, school.id);
            notify('success', 'أُلغي الربط');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إلغاء الربط'));
        }
    };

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

    const q = search.trim().toLowerCase();
    const shown = (owners || []).filter((o) => !q || [o.username, o.name, ...o.schools.map((s) => s.name)]
        .some((v) => v && v.toLowerCase().includes(q)));

    return (
        <div className="space-y-6 animate-fadeIn">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div>
                <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><UserCog className="w-7 h-7 text-primary-600" /> حسابات الملاك</h1>
                <p className="text-gray-500">
                    مالك المدرسة (المدير العام) وما يديره من مدارس. يمكن لحساب واحد أن يدير أكثر من مدرسة: اربطه بها من هنا،
                    فيتنقّل بينها من أعلى لوحته. لا تظهر هنا أي بيانات من داخل المدارس.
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

            <div className="bg-white rounded-2xl shadow-sm p-6">
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث باسم الحساب أو المدرسة"
                    className="w-full sm:w-80 px-3 py-2 rounded-lg border border-gray-200 text-sm mb-4" />
                {owners === null ? (
                    <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" /></div>
                ) : shown.length === 0 ? <p className="text-center text-gray-500 py-8">لا توجد حسابات.</p> : (
                    <div className="divide-y divide-gray-100">
                        {shown.map((o) => {
                            const free = schools.filter((s) => !o.schools.some((x) => x.id === s.id));
                            return (
                                <div key={o.id} className="py-4 flex flex-wrap items-start justify-between gap-4">
                                    <div className="min-w-0">
                                        <p className={`font-medium ${o.is_active ? 'text-gray-800' : 'text-gray-400 line-through'}`}>
                                            {o.name || o.username} <span className="text-xs text-gray-400 font-mono">@{o.username}</span>
                                        </p>
                                        <p className="text-xs text-gray-500 mt-0.5">
                                            {o.email ? <span dir="ltr">{o.email}</span> : <span className="text-amber-600">بلا بريد</span>}
                                            {' · '}
                                            {!o.activated ? <span className="text-amber-600">لم يعيّن كلمة مروره بعد</span>
                                                : `آخر دخول: ${o.last_login ? formatDate(o.last_login) : '—'}`}
                                            {o.two_factor && ' · التحقق بخطوتين مفعّل'}
                                        </p>
                                        <div className="flex flex-wrap gap-2 mt-2">
                                            {o.schools.map((s) => (
                                                <span key={s.id} className={`inline-flex items-center gap-1 ps-3 pe-1 py-1 rounded-lg text-sm border ${s.home ? 'bg-primary-50 border-primary-100 text-primary-800' : 'bg-gray-50 border-gray-100 text-gray-700'}`}>
                                                    <Link to={`/dashboard/schools/${s.id}`} className="hover:underline">{s.name}</Link>
                                                    {!s.is_active && <span className="text-xs text-red-500">(موقوفة)</span>}
                                                    {s.home ? <span className="text-xs text-primary-600 pe-2">الأصلية</span> : (
                                                        <button onClick={() => unlink(o, s)} aria-label={`إلغاء ربط ${s.name}`} className="p-1 text-red-500 hover:bg-red-50 rounded">
                                                            <X className="w-3.5 h-3.5" />
                                                        </button>
                                                    )}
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
                                        {free.length > 0 && (
                                            <span className="inline-flex items-center gap-1">
                                                <select value={adding[o.id] || ''} onChange={(e) => setAdding({ ...adding, [o.id]: e.target.value })}
                                                    aria-label={`مدرسة أخرى يديرها ${o.username}`} className="px-3 py-2 rounded-xl border border-gray-200 text-sm max-w-52">
                                                    <option value="">إدارة مدرسة أخرى…</option>
                                                    {free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                                </select>
                                                <button onClick={() => link(o)} disabled={!adding[o.id]} aria-label="ربط"
                                                    className="p-2 rounded-xl gradient-primary text-white disabled:opacity-40"><Plus className="w-4 h-4" /></button>
                                            </span>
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
