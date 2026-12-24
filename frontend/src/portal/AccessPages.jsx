/** Getting in: the schools list, the school frame and shell, sign-in, account activation and the signed-in session. */
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, GraduationCap, KeyRound, LogOut, MessageSquare, Search, UserRound } from 'lucide-react';
import portalApi, { isSignedOut } from './api';
import BrandMark from '../components/BrandMark';
import LoadError from '../components/common/LoadError';
import { PLATFORM_NAME } from '../lib/brand';
import { themeOf } from '../lib/schoolThemes';
import { disablePush, registerWorker, setSchoolManifest } from './push';
import { field, useTitle, Spinner, Footer, SchoolLogo, SchoolHeading } from './shared';
import { countOf, normalizeArabic, toLatinDigits } from '../lib/format';

// ------------------------------------------------------------- choose a school

export function PortalSchools() {
    useTitle(`بوابة أولياء الأمور · ${PLATFORM_NAME}`);
    const [schools, setSchools] = useState(null);
    const [q, setQ] = useState('');
    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); portalApi.schools().then(setSchools).catch(() => setFailed(true)); };
    useEffect(load, []);
    // «مدارس الامل» finds «مدارس الأمل»: spelling variants and spaces are ignored.
    const shown = (schools || []).filter((s) => normalizeArabic(s.name).includes(normalizeArabic(q)));
    return (
        <div className="min-h-screen bg-gray-50" dir="rtl">
            <div className="max-w-lg mx-auto px-4 pt-12">
                <div className="text-center">
                    <BrandMark className="w-14 h-14 mx-auto" />
                    <h1 className="mt-4 text-2xl font-extrabold text-gray-900">بوابة أولياء الأمور والطلاب</h1>
                    <p className="mt-2 text-gray-600">اختر مدرستك لمتابعة الرسوم والنتائج والرسائل.</p>
                </div>
                <label className="relative block mt-8">
                    <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم المدرسة"
                        aria-label="ابحث باسم المدرسة" className={`${field} pr-12 placeholder:text-gray-600`} />
                </label>
                {failed ? <LoadError message="تعذر تحميل قائمة المدارس" onRetry={load} />
                    : schools === null ? <Spinner /> : shown.length === 0 ? (
                    <p className="text-center text-gray-600 py-16">لا توجد مدرسة بهذا الاسم في البوابة. تحقق من الاسم.</p>
                ) : (
                    <ul className="mt-4 space-y-2">
                        {shown.map((s) => (
                            <li key={s.slug}>
                                <Link to={`/portal/${s.slug}`} className="flex items-center gap-3 p-4 rounded-2xl bg-white shadow-sm hover:shadow-md transition-shadow">
                                    <SchoolLogo school={s} className="w-12 h-12" />
                                    <span className="flex-1 font-bold text-gray-800">{s.name}</span>
                                    <ChevronLeft className="w-5 h-5 text-gray-600" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            <Footer />
        </div>
    );
}

// ------------------------------------------------------------- frame for one school

/** Loads the school's name and colours; every page under /portal/:slug uses them. */
export function PortalFrame() {
    const { slug } = useParams();
    const [school, setSchool] = useState(null);
    const [error, setError] = useState('');
    const [failed, setFailed] = useState(false);
    const load = () => {
        setSchool(null);
        setError('');
        setFailed(false);
        portalApi.school(slug).then(setSchool).catch((e) => (e.status === 404 ? setError('المدرسة غير موجودة.') : setFailed(true)));
    };
    useEffect(load, [slug]);

    if (failed) {
        return <div className="min-h-screen bg-gray-50 p-4" dir="rtl"><LoadError message="تعذر فتح بوابة المدرسة" onRetry={load} /></div>;
    }

    if (error || (school && !school.enabled)) {
        return (
            <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 text-center" dir="rtl">
                <AlertTriangle className="w-10 h-10 text-amber-500" />
                <p className="mt-4 font-bold text-gray-800">{error || 'بوابة أولياء الأمور غير متاحة لهذه المدرسة حالياً.'}</p>
                <p className="mt-2 text-sm text-gray-600">للاستفسار تواصل مع المدرسة.</p>
                <Link to="/portal" className="mt-6 text-sm font-bold text-gray-600 underline">اختيار مدرسة أخرى</Link>
            </div>
        );
    }
    if (!school) return <Spinner />;
    const theme = themeOf(school.theme);
    return <PortalShell school={school} theme={theme} />;
}

function PortalShell({ school, theme }) {
    useEffect(() => {
        setSchoolManifest(school.slug, theme.dark);
        registerWorker();
    }, [school.slug, theme.dark]);
    return (
        <div className="min-h-screen flex flex-col" style={{ background: theme.tint }} dir="rtl">
            <Outlet context={{ school, theme }} />
            <Footer />
        </div>
    );
}

function KindTabs({ kind, setKind, theme }) {
    const tab = (value, label, Icon) => (
        <button type="button" role="tab" aria-selected={kind === value} onClick={() => setKind(value)}
            className={`flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-sm transition-colors ${kind === value ? 'text-white shadow' : 'text-gray-600'}`}
            style={kind === value ? { background: theme.main } : undefined}>
            <Icon className="w-4 h-4" /> {label}
        </button>
    );
    return (
        <div role="tablist" className="flex gap-1 p-1 rounded-2xl bg-gray-100">
            {tab('guardian', 'ولي أمر', UserRound)}
            {tab('student', 'طالب', GraduationCap)}
        </div>
    );
}

function IdentifierField({ kind, value, onChange }) {
    return kind === 'guardian' ? (
        <label className="block">
            <span className="block text-sm font-bold text-gray-700 mb-1.5">رقم هاتف ولي الأمر</span>
            <input value={value} onChange={(e) => onChange(e.target.value)} required inputMode="tel" autoComplete="username"
                dir="ltr" placeholder="0912345678" className={`${field} text-left`} />
            <span className="block text-xs text-gray-600 mt-1">الرقم المسجّل لدى المدرسة في ملف الطالب.</span>
        </label>
    ) : (
        <label className="block">
            <span className="block text-sm font-bold text-gray-700 mb-1.5">كود الطالب</span>
            <input value={value} onChange={(e) => onChange(e.target.value)} required autoComplete="username"
                autoCapitalize="characters" dir="ltr" className={`${field} text-left`} />
        </label>
    );
}

// ------------------------------------------------------------- sign in

export function PortalSignIn() {
    const { school, theme } = useOutletContext();
    const navigate = useNavigate();
    useTitle(`تسجيل الدخول · ${school.name}`);
    const [kind, setKind] = useState('guardian');
    const [identifier, setIdentifier] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [checking, setChecking] = useState(true);

    // Already signed in to this school: straight to the home page.
    useEffect(() => {
        portalApi.me().then((me) => {
            if (me.school.slug === school.slug) navigate(`/portal/${school.slug}/home`, { replace: true });
            else setChecking(false);
        }).catch(() => setChecking(false));
    }, [school.slug, navigate]);

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await portalApi.login({ school: school.slug, kind, identifier, password });
            navigate(`/portal/${school.slug}/home`, { replace: true });
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    if (checking) return <Spinner />;
    return (
        <main className="page-in flex-1 w-full max-w-md mx-auto px-4 pt-10">
            <SchoolHeading school={school} theme={theme} subtitle="بوابة أولياء الأمور والطلاب" />
            <form onSubmit={submit} className="mt-8 bg-white rounded-3xl shadow-sm p-6 space-y-4">
                <KindTabs kind={kind} setKind={setKind} theme={theme} />
                <IdentifierField kind={kind} value={identifier} onChange={setIdentifier} />
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">كلمة المرور</span>
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
                        autoComplete="current-password" dir="ltr" className={`${field} text-left`} />
                </label>
                {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{error}</p>}
                <button type="submit" disabled={busy} className="w-full py-3.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                    {busy ? 'جارٍ الدخول…' : 'تسجيل الدخول'}
                </button>
            </form>
            <div className="mt-4 bg-white/70 rounded-2xl p-4 text-sm text-gray-600 space-y-2">
                <p className="flex gap-2"><KeyRound className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.main }} />
                    <span>أول مرة، أو نسيت كلمة المرور؟ اطلب رمز دخول من إدارة المدرسة ثم{' '}
                        <Link to={`/portal/${school.slug}/activate`} className="font-bold underline" style={{ color: theme.ink }}>فعّل حسابك بالرمز</Link>.
                    </span>
                </p>
            </div>
        </main>
    );
}

// ------------------------------------------------------------- activate with a code

export function PortalActivate() {
    const { school, theme } = useOutletContext();
    const navigate = useNavigate();
    useTitle(`تفعيل الحساب · ${school.name}`);
    const [kind, setKind] = useState('guardian');
    const [identifier, setIdentifier] = useState('');
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        if (password !== confirm) { setError('كلمتا المرور غير متطابقتين.'); return; }
        setBusy(true);
        try {
            await portalApi.activate({ school: school.slug, kind, identifier, code, password });
            navigate(`/portal/${school.slug}/home`, { replace: true });
        } catch (err) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <main className="page-in flex-1 w-full max-w-md mx-auto px-4 pt-10">
            <SchoolHeading school={school} theme={theme} subtitle="تفعيل الحساب برمز من المدرسة" />
            <form onSubmit={submit} className="mt-8 bg-white rounded-3xl shadow-sm p-6 space-y-4">
                <KindTabs kind={kind} setKind={setKind} theme={theme} />
                <IdentifierField kind={kind} value={identifier} onChange={setIdentifier} />
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">رمز الدخول</span>
                    <input value={code} onChange={(e) => setCode(toLatinDigits(e.target.value).replace(/\D/g, '').slice(0, 6))} required
                        inputMode="numeric" autoComplete="one-time-code" dir="ltr" placeholder="••••••"
                        className={`${field} text-center tracking-[0.5em] text-lg font-bold`} />
                    <span className="block text-xs text-gray-600 mt-1">6 أرقام من المدرسة، صالحة {countOf(school.code_valid_days || 7, ['يوماً واحداً', 'يومين', 'أيام', 'يوماً'])} ولمرة واحدة.</span>
                </label>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">كلمة مرور جديدة</span>
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
                        autoComplete="new-password" dir="ltr" className={`${field} text-left`} />
                    <span className="block text-xs text-gray-600 mt-1">8 أحرف على الأقل، ولا تكون أرقاماً فقط.</span>
                </label>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">أعد كتابة كلمة المرور</span>
                    <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required
                        autoComplete="new-password" dir="ltr" className={`${field} text-left`} />
                </label>
                {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{error}</p>}
                <button type="submit" disabled={busy} className="w-full py-3.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                    {busy ? 'جارٍ التفعيل…' : 'تفعيل والدخول'}
                </button>
            </form>
            <p className="mt-4 text-center text-sm">
                <Link to={`/portal/${school.slug}`} className="text-gray-600 underline">لديك كلمة مرور؟ سجّل الدخول</Link>
            </p>
        </main>
    );
}

// ------------------------------------------------------------- signed-in pages

/** Pages that need a session: loads the account, or goes back to sign-in. */
export function PortalSession() {
    const { school, theme } = useOutletContext();
    const navigate = useNavigate();
    const [me, setMe] = useState(null);
    const [lost, setLost] = useState(false);
    const [failed, setFailed] = useState('');

    // Only a real sign-out goes back to the sign-in page: on a weak
    // connection the parent keeps the session and gets a retry.
    const load = useCallback(() => {
        setFailed('');
        return portalApi.me().then(setMe).catch((err) => (isSignedOut(err) ? setLost(true) : setFailed(err.message)));
    }, []);
    useEffect(() => { load(); }, [load]);

    if (lost) return <Navigate to={`/portal/${school.slug}`} replace />;
    if (failed && !me) return <main className="max-w-3xl mx-auto px-4"><LoadError message={failed} onRetry={load} /></main>;
    if (!me) return <Spinner />;
    if (me.school.slug !== school.slug) return <Navigate to={`/portal/${me.school.slug}/home`} replace />;

    const signOut = async (everywhere) => {
        if (everywhere && !window.confirm('تسجيل الخروج من كل الأجهزة التي دخلت منها؟')) return;
        await disablePush().catch(() => {});
        try { await (everywhere ? portalApi.logoutAll() : portalApi.logout()); } catch { /* signed out anyway */ }
        navigate(`/portal/${school.slug}`, { replace: true });
    };

    return (
        <>
            <header className="text-white print:hidden" style={{ background: theme.dark }}>
                <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
                    <Link to={`/portal/${school.slug}/home`} className="flex items-center gap-3 min-w-0 flex-1">
                        <SchoolLogo school={school} className="w-10 h-10" />
                        <span className="min-w-0">
                            <span className="block font-bold truncate">{school.name}</span>
                            <span className="block text-xs text-white/70 truncate">{me.kind_display}{me.name ? `: ${me.name}` : ''}</span>
                        </span>
                    </Link>
                    <Link to={`/portal/${school.slug}/messages`} aria-label="الرسائل"
                        className="relative inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-bold">
                        <MessageSquare className="w-4 h-4" /> <span className="hidden sm:inline">الرسائل</span>
                        {me.unread_messages > 0 && (
                            <span className="absolute -top-1.5 -left-1.5 min-w-5 h-5 px-1 rounded-full bg-red-500 text-[11px] leading-5 text-center">{me.unread_messages}</span>
                        )}
                    </Link>
                    <button onClick={() => signOut(false)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-bold">
                        <LogOut className="w-4 h-4" /> خروج
                    </button>
                </div>
            </header>
            <main className="page-in flex-1 w-full max-w-3xl mx-auto px-4 py-6">
                <Outlet context={{ school, theme, me, reload: load, signOut }} />
            </main>
        </>
    );
}
