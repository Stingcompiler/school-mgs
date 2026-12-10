import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
    AlertTriangle, ArrowRight, Award, CheckCircle2, ChevronLeft, FileText, GraduationCap, KeyRound, Loader2, LogOut,
    Bell, BellOff, MessageSquare, Paperclip, Phone, Plus, Printer, Search, Send, Share, UserRound, Wallet,
} from 'lucide-react';
import portalApi from './api';
import BrandMark from '../components/BrandMark';
import ColorModeSwitch from '../components/ColorModeSwitch';
import { PLATFORM_NAME } from '../lib/brand';
import { OUTCOME_LABELS, formatDate, formatMoney } from '../lib/format';
import { themeOf } from '../lib/schoolThemes';
import { ATTACH_ACCEPT, ATTACH_MAX, openBlob } from '../lib/openBlob';
import { disablePush, enablePush, pushState, registerWorker, setSchoolManifest } from './push';

const field = 'w-full px-4 py-3 rounded-xl border border-gray-200 bg-white focus:border-gray-400 focus:ring-2 focus:ring-gray-200 outline-none transition-all';

function useTitle(title) {
    useEffect(() => { document.title = title; }, [title]);
}

function Spinner() {
    return (
        <div className="flex items-center justify-center py-24">
            <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
        </div>
    );
}

function Footer() {
    return (
        <footer className="py-8 flex flex-col items-center gap-3 text-xs text-gray-400 print:hidden">
            <ColorModeSwitch />
            <Link to="/" className="inline-flex items-center gap-1.5 hover:text-gray-600">
                <BrandMark className="w-4 h-4" /> تعمل على {PLATFORM_NAME}
            </Link>
        </footer>
    );
}

// ------------------------------------------------------------- choose a school

export function PortalSchools() {
    useTitle(`بوابة أولياء الأمور · ${PLATFORM_NAME}`);
    const [schools, setSchools] = useState(null);
    const [q, setQ] = useState('');
    useEffect(() => { portalApi.schools().then(setSchools).catch(() => setSchools([])); }, []);
    const shown = (schools || []).filter((s) => s.name.includes(q.trim()));
    return (
        <div className="min-h-screen bg-gray-50" dir="rtl">
            <div className="max-w-lg mx-auto px-4 pt-12">
                <div className="text-center">
                    <BrandMark className="w-14 h-14 mx-auto" />
                    <h1 className="mt-4 text-2xl font-extrabold text-gray-900">بوابة أولياء الأمور والطلاب</h1>
                    <p className="mt-2 text-gray-500">اختر مدرستك لتسجيل الدخول ومتابعة الرسوم والإيصالات.</p>
                </div>
                <label className="relative block mt-8">
                    <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم المدرسة"
                        aria-label="ابحث باسم المدرسة" className={`${field} pr-12 placeholder:text-gray-600`} />
                </label>
                {schools === null ? <Spinner /> : shown.length === 0 ? (
                    <p className="text-center text-gray-500 py-16">لا توجد مدرسة بهذا الاسم مفعّلة فيها البوابة.</p>
                ) : (
                    <ul className="mt-4 space-y-2">
                        {shown.map((s) => (
                            <li key={s.slug}>
                                <Link to={`/portal/${s.slug}`} className="flex items-center gap-3 p-4 rounded-2xl bg-white shadow-sm hover:shadow-md transition-shadow">
                                    <SchoolLogo school={s} className="w-12 h-12" />
                                    <span className="flex-1 font-bold text-gray-800">{s.name}</span>
                                    <ChevronLeft className="w-5 h-5 text-gray-400" />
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

function SchoolLogo({ school, className = 'w-12 h-12' }) {
    const theme = themeOf(school.theme);
    return (
        <span className={`${className} shrink-0 rounded-xl bg-white ring-1 ring-gray-100 flex items-center justify-center overflow-hidden`}>
            {school.logo
                ? <img src={school.logo} alt="" className="w-full h-full object-contain p-1" />
                : <GraduationCap className="w-1/2 h-1/2" style={{ color: theme.main }} />}
        </span>
    );
}

// ------------------------------------------------------------- frame for one school

/** Loads the school's name and colours; every page under /portal/:slug uses them. */
export function PortalFrame() {
    const { slug } = useParams();
    const [school, setSchool] = useState(null);
    const [error, setError] = useState('');
    useEffect(() => {
        setSchool(null);
        portalApi.school(slug).then(setSchool).catch((e) => setError(e.status === 404 ? 'المدرسة غير موجودة.' : 'تعذر التحميل. حاول مرة أخرى.'));
    }, [slug]);

    if (error || (school && !school.enabled)) {
        return (
            <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center px-4 text-center" dir="rtl">
                <AlertTriangle className="w-10 h-10 text-amber-500" />
                <p className="mt-4 font-bold text-gray-800">{error || 'بوابة أولياء الأمور غير متاحة لهذه المدرسة حالياً.'}</p>
                <p className="mt-2 text-sm text-gray-500">للاستفسار تواصل مع المدرسة مباشرة.</p>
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

function SchoolHeading({ school, theme, subtitle }) {
    return (
        <div className="text-center">
            <SchoolLogo school={school} className="w-16 h-16 mx-auto shadow-sm" />
            <h1 className="mt-4 text-xl font-extrabold" style={{ color: theme.ink }}>{school.name}</h1>
            <p className="mt-1 text-gray-500">{subtitle}</p>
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
            <span className="block text-xs text-gray-400 mt-1">الرقم المسجّل لدى المدرسة في ملف الطالب.</span>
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
        <main className="flex-1 w-full max-w-md mx-auto px-4 pt-10">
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
                    {busy ? 'جاري الدخول...' : 'تسجيل الدخول'}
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
        <main className="flex-1 w-full max-w-md mx-auto px-4 pt-10">
            <SchoolHeading school={school} theme={theme} subtitle="تفعيل الحساب برمز من المدرسة" />
            <form onSubmit={submit} className="mt-8 bg-white rounded-3xl shadow-sm p-6 space-y-4">
                <KindTabs kind={kind} setKind={setKind} theme={theme} />
                <IdentifierField kind={kind} value={identifier} onChange={setIdentifier} />
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">رمز الدخول</span>
                    <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} required
                        inputMode="numeric" autoComplete="one-time-code" dir="ltr" placeholder="••••••"
                        className={`${field} text-center tracking-[0.5em] text-lg font-bold`} />
                    <span className="block text-xs text-gray-400 mt-1">6 أرقام تعطيك إياها المدرسة، صالحة 7 أيام ولمرة واحدة.</span>
                </label>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">كلمة مرور جديدة</span>
                    <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
                        autoComplete="new-password" dir="ltr" className={`${field} text-left`} />
                    <span className="block text-xs text-gray-400 mt-1">8 أحرف على الأقل، ولا تكون أرقاماً فقط.</span>
                </label>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">أعد كتابة كلمة المرور</span>
                    <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required
                        autoComplete="new-password" dir="ltr" className={`${field} text-left`} />
                </label>
                {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{error}</p>}
                <button type="submit" disabled={busy} className="w-full py-3.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                    {busy ? 'جاري التفعيل...' : 'تفعيل والدخول'}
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

    const load = useCallback(() => portalApi.me().then(setMe).catch(() => setLost(true)), []);
    useEffect(() => { load(); }, [load]);

    if (lost) return <Navigate to={`/portal/${school.slug}`} replace />;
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
            <main className="flex-1 w-full max-w-3xl mx-auto px-4 py-6">
                <Outlet context={{ school, theme, me, reload: load, signOut }} />
            </main>
        </>
    );
}

function Money({ value, className = '' }) {
    return <span className={className}>{formatMoney(value)} <span className="text-xs font-normal">ج.س</span></span>;
}

export function PortalHome() {
    const { school, theme, me, signOut } = useOutletContext();
    useTitle(`الرئيسية · ${school.name}`);
    return (
        <div className="space-y-5">
            <h1 className="text-xl font-extrabold text-gray-900">مرحباً{me.name ? ` ${me.name}` : ''}</h1>
            {me.students.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-500">
                    لا يوجد طلاب مرتبطون بهذا الحساب. تأكد مع المدرسة من رقم الهاتف المسجّل في ملف الطالب.
                </div>
            ) : me.students.map((s) => {
                const e = s.enrollment;
                const fees = me.can_see_fees && e;
                const overdue = fees && Number(e.overdue) > 0;
                const base = `/portal/${school.slug}/students/${s.id}`;
                return (
                    <div key={s.id} className="bg-white rounded-3xl shadow-sm p-5">
                        <div className="flex items-start gap-3">
                            <span className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-bold shrink-0" style={{ background: theme.main }}>
                                {s.name.trim()[0]}
                            </span>
                            <span className="flex-1 min-w-0">
                                <span className="block font-bold text-gray-900">{s.name}</span>
                                <span className="block text-sm text-gray-500">
                                    {e ? `${e.grade} · ${e.year}` : 'لا يوجد قيد'} · <span dir="ltr">{s.student_code}</span>
                                </span>
                            </span>
                        </div>
                        {fees && (
                            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                                <div className="rounded-2xl bg-gray-50 p-3">
                                    <p className="text-gray-500">المدفوع</p>
                                    <Money value={e.total_paid} className="font-bold text-gray-800" />
                                </div>
                                <div className="rounded-2xl bg-gray-50 p-3">
                                    <p className="text-gray-500">المتبقي</p>
                                    <Money value={e.remaining} className={`font-bold ${Number(e.remaining) > 0 ? 'text-gray-800' : 'text-green-700'}`} />
                                </div>
                            </div>
                        )}
                        {overdue && (
                            <p className="mt-3 flex items-center gap-2 text-sm font-bold text-red-700 bg-red-50 rounded-2xl px-3 py-2">
                                <AlertTriangle className="w-4 h-4 shrink-0" /> متأخر السداد: <Money value={e.overdue} />
                            </p>
                        )}
                        {fees && Number(e.remaining) <= 0 && Number(e.total_charges) > 0 && (
                            <p className="mt-3 flex items-center gap-2 text-sm font-bold text-green-700">
                                <CheckCircle2 className="w-4 h-4" /> رسوم هذا العام مسددة بالكامل
                            </p>
                        )}
                        <div className={`mt-4 grid gap-2 ${me.can_see_fees ? 'grid-cols-2' : 'grid-cols-1'}`}>
                            {me.can_see_fees && (
                                <Link to={base} className="inline-flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-sm text-white" style={{ background: theme.main }}>
                                    <Wallet className="w-4 h-4" /> الرسوم والإيصالات
                                </Link>
                            )}
                            <Link to={`${base}/results`} className="inline-flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-sm ring-1 ring-gray-200 text-gray-800">
                                <Award className="w-4 h-4" style={{ color: theme.main }} /> النتائج
                            </Link>
                        </div>
                    </div>
                );
            })}

            <NotifyCard theme={theme} />
            <ContactSchool school={school} />

            <div className="text-center print:hidden">
                <button onClick={() => signOut(true)} className="text-sm text-gray-500 underline">تسجيل الخروج من كل الأجهزة</button>
            </div>
        </div>
    );
}

function ContactSchool({ school }) {
    if (!school.phone) return null;
    return (
        <a href={`tel:${school.phone}`} className="flex items-center gap-3 bg-white/70 rounded-2xl p-4 text-sm text-gray-600">
            <Phone className="w-4 h-4 shrink-0" />
            <span>لأي استفسار عن الرسوم اتصل بالمدرسة: <span dir="ltr" className="font-bold">{school.phone}</span></span>
        </a>
    );
}

const chargeState = (c) => {
    if (Number(c.remaining) <= 0) return { label: 'مسدد', cls: 'bg-green-50 text-green-700' };
    if (c.overdue) return { label: 'متأخر', cls: 'bg-red-50 text-red-700' };
    if (Number(c.paid) > 0) return { label: 'مسدد جزئياً', cls: 'bg-amber-50 text-amber-700' };
    return { label: 'مستحق', cls: 'bg-gray-100 text-gray-600' };
};

export function PortalFees() {
    const { school, theme } = useOutletContext();
    const { studentId } = useParams();
    const [enrollmentId, setEnrollmentId] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    useTitle(`الرسوم · ${school.name}`);

    useEffect(() => {
        setError('');
        portalApi.fees(studentId, enrollmentId).then(setData).catch((e) => setError(e.message));
    }, [studentId, enrollmentId]);

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!data) return <Spinner />;
    const e = data.enrollment;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرئيسية
            </Link>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-extrabold text-gray-900">{data.student.name}</h1>
                    {e && <p className="text-gray-500">{e.grade} · {e.status_display}</p>}
                </div>
                <Link to={`/portal/${school.slug}/students/${studentId}/results`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                    <Award className="w-4 h-4" style={{ color: theme.main }} /> النتائج
                </Link>
                {data.enrollments.length > 1 && (
                    <select value={e?.id || ''} onChange={(ev) => setEnrollmentId(ev.target.value)} aria-label="العام الدراسي"
                        className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white">
                        {data.enrollments.map((x) => <option key={x.id} value={x.id}>{x.year}{x.is_current ? ' (الحالي)' : ''}</option>)}
                    </select>
                )}
            </div>

            {!e ? (
                <p className="bg-white rounded-3xl p-8 text-center text-gray-500">لا يوجد قيد دراسي لهذا الطالب بعد.</p>
            ) : (
                <>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        {[['المطلوب', e.totals.total_charges, 'text-gray-800'], ['المدفوع', e.totals.total_paid, 'text-green-700'],
                            ['المتبقي', e.totals.remaining, Number(e.totals.remaining) > 0 ? 'text-red-700' : 'text-green-700']].map(([label, value, cls]) => (
                            <div key={label} className="bg-white rounded-2xl shadow-sm p-3 sm:p-4">
                                <p className="text-xs sm:text-sm text-gray-500">{label}</p>
                                <p className={`mt-1 font-extrabold text-sm sm:text-lg ${cls}`}>{formatMoney(value)}</p>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-gray-500 -mt-2">المبالغ بالجنيه السوداني، العام الدراسي {e.year}.</p>

                    <section className="bg-white rounded-3xl shadow-sm overflow-hidden">
                        <h2 className="px-5 pt-5 pb-3 font-bold text-gray-900">الأقساط والرسوم</h2>
                        {e.charges.length === 0 ? <p className="px-5 pb-5 text-gray-500">لا توجد رسوم مسجلة.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {e.charges.map((c) => {
                                    const st = chargeState(c);
                                    return (
                                        <li key={c.id} className="px-5 py-4">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-gray-800">{c.description}</p>
                                                    <p className="text-xs text-gray-500 mt-0.5">
                                                        {c.due_date ? `يستحق في ${formatDate(c.due_date)}` : 'بلا موعد محدد'}
                                                        {Number(c.discount) > 0 && ` · خصم ${formatMoney(c.discount)}`}
                                                    </p>
                                                </div>
                                                <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${st.cls}`}>{st.label}</span>
                                            </div>
                                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600">
                                                <span>المبلغ: <b className="text-gray-800">{formatMoney(c.net)}</b></span>
                                                <span>المدفوع: <b className="text-gray-800">{formatMoney(c.paid)}</b></span>
                                                {Number(c.remaining) > 0 && <span>المتبقي: <b className={c.overdue ? 'text-red-700' : 'text-gray-800'}>{formatMoney(c.remaining)}</b></span>}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>

                    <section className="bg-white rounded-3xl shadow-sm overflow-hidden">
                        <h2 className="px-5 pt-5 pb-3 font-bold text-gray-900">الإيصالات</h2>
                        {e.receipts.length === 0 ? <p className="px-5 pb-5 text-gray-500">لا توجد إيصالات في هذا العام.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {e.receipts.map((r) => (
                                    <li key={r.id}>
                                        <Link to={`/portal/${school.slug}/receipts/${r.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-gray-50">
                                            <FileText className="w-5 h-5 shrink-0" style={{ color: theme.main }} />
                                            <span className="flex-1 min-w-0">
                                                <span className={`block font-bold ${r.voided ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                                                    {formatMoney(r.amount)} ج.س
                                                </span>
                                                <span className="block text-xs text-gray-500">{formatDate(r.paid_at)} · {r.method_display}</span>
                                            </span>
                                            {r.voided && <span className="text-xs font-bold text-red-600">ملغى</span>}
                                            <ChevronLeft className="w-5 h-5 text-gray-400" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                    <ContactSchool school={school} />
                </>
            )}
        </div>
    );
}

export function PortalReceipt() {
    const { school } = useOutletContext();
    const { receiptId } = useParams();
    const [r, setR] = useState(null);
    const [error, setError] = useState('');
    useTitle(`إيصال · ${school.name}`);
    useEffect(() => { portalApi.receipt(receiptId).then(setR).catch((e) => setError(e.message)); }, [receiptId]);

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!r) return <Spinner />;
    const Row = ({ label, value }) => (
        <div className="flex justify-between gap-4 py-2 border-b border-gray-100 text-sm">
            <span className="text-gray-500">{label}</span><span className="font-medium text-gray-800 text-left">{value}</span>
        </div>
    );
    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between print:hidden">
                <button onClick={() => window.history.back()} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                    <ArrowRight className="w-4 h-4" /> رجوع
                </button>
                <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                    <Printer className="w-4 h-4" /> طباعة
                </button>
            </div>
            <div className="relative overflow-hidden bg-white rounded-3xl shadow-sm p-6 sm:p-8 print:shadow-none print:border print:border-gray-800">
                {r.voided && (
                    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="-rotate-12 border-4 border-red-500/60 text-red-500/60 text-5xl font-extrabold px-6 py-2 rounded-2xl">ملغى</span>
                    </div>
                )}
                <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
                    <p className="text-lg font-bold">{r.school.name}</p>
                    <p className="font-bold mt-1">إيصال استلام مبلغ</p>
                    <p className="font-mono text-[11px] text-gray-500 mt-2 break-all">رقم الإيصال: {r.receipt_number}</p>
                </div>
                {r.voided && (
                    <p className="mb-3 text-sm font-bold text-red-700 bg-red-50 rounded-xl px-3 py-2">
                        هذا الإيصال ملغى بتاريخ {formatDate(r.voided_at)}، ولا يُحتسب مبلغه. للاستفسار تواصل مع المدرسة.
                    </p>
                )}
                <Row label="اسم الطالب" value={r.student_name} />
                <Row label="العام / الصف" value={`${r.year} — ${r.grade}`} />
                <Row label="تاريخ الدفع" value={formatDate(r.paid_at)} />
                <Row label="طريقة الدفع" value={r.method_display + (r.reference ? ` (${r.reference})` : '')} />
                <div className="my-4 p-4 rounded-2xl bg-gray-50 text-center">
                    <p className="text-sm text-gray-500">مبلغ هذه الدفعة</p>
                    <p className="text-3xl font-extrabold text-gray-900">{formatMoney(r.amount)} ج.س</p>
                </div>
                {r.allocations.length > 0 && (
                    <div className="mb-3">
                        <p className="text-sm font-bold text-gray-700 mb-1">سُدد عن:</p>
                        {r.allocations.map((a, i) => (
                            <div key={i} className="flex justify-between text-sm py-1"><span>{a.description}</span><span>{formatMoney(a.amount)}</span></div>
                        ))}
                    </div>
                )}
                <Row label="إجمالي المدفوع للعام عند الإصدار" value={`${formatMoney(r.total_paid)} ج.س`} />
                <Row label="المتبقي للعام عند الإصدار" value={`${formatMoney(r.remaining_amount)} ج.س`} />
            </div>
        </div>
    );
}

const markText = (subject) => {
    if (subject.status === 'absent') return 'غائب';
    if (subject.status === 'exempt') return 'معفى';
    return subject.score ?? '—';
};

export function PortalResults() {
    const { school, theme, me } = useOutletContext();
    const { studentId } = useParams();
    const [yearId, setYearId] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    useTitle(`النتائج · ${school.name}`);

    useEffect(() => {
        setError('');
        portalApi.results(studentId, yearId).then(setData).catch((e) => setError(e.message));
    }, [studentId, yearId]);

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!data) return <Spinner />;
    return (
        <div className="space-y-5">
            <div className="flex items-center justify-between print:hidden">
                <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                    <ArrowRight className="w-4 h-4" /> الرئيسية
                </Link>
                {data.exams.length > 0 && (
                    <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                        <Printer className="w-4 h-4" /> طباعة
                    </button>
                )}
            </div>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-extrabold text-gray-900">نتائج {data.student.name}</h1>
                    <p className="text-gray-500">
                        {data.grade ? `${data.grade}${data.specialization ? ` · ${data.specialization}` : ''} · ${data.year}` : 'لا يوجد قيد في هذا العام'}
                    </p>
                </div>
                <div className="flex gap-2 print:hidden">
                    {me.can_see_fees && (
                        <Link to={`/portal/${school.slug}/students/${studentId}`}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                            <Wallet className="w-4 h-4" style={{ color: theme.main }} /> الرسوم
                        </Link>
                    )}
                    {data.years.length > 1 && (
                        <select value={data.year_id || ''} onChange={(ev) => setYearId(ev.target.value)} aria-label="العام الدراسي"
                            className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm">
                            {data.years.map((y) => <option key={y.id} value={y.id}>{y.name}{y.is_current ? ' (الحالي)' : ''}</option>)}
                        </select>
                    )}
                </div>
            </div>

            {data.exams.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-500">
                    <Award className="w-10 h-10 mx-auto text-gray-300" />
                    <p className="mt-3">لم تُعلن نتائج بعد لهذا العام. تظهر هنا فور اعتمادها ونشرها من المدرسة.</p>
                </div>
            ) : data.exams.slice().reverse().map((exam) => {
                const outcome = OUTCOME_LABELS[exam.outcome];
                return (
                    <section key={exam.id} className="bg-white rounded-3xl shadow-sm overflow-hidden print:shadow-none print:border print:border-gray-300 break-inside-avoid">
                        <div className="px-5 pt-5 pb-4 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h2 className="font-bold text-gray-900">{exam.name}</h2>
                                <p className="text-xs text-gray-500 mt-0.5">{exam.kind_display}{exam.exam_date ? ` · ${formatDate(exam.exam_date)}` : ''}</p>
                            </div>
                            {outcome && <span className={`shrink-0 text-sm font-extrabold ${outcome.className}`}>{outcome.label}</span>}
                        </div>
                        <div className="mx-5 mb-4 grid grid-cols-2 gap-2 text-center">
                            <div className="rounded-2xl p-3" style={{ background: theme.tint }}>
                                <p className="text-xs text-gray-500">النسبة</p>
                                <p className="text-2xl font-extrabold" style={{ color: theme.ink }}>{exam.percentage != null ? `${Number(exam.percentage)}%` : '—'}</p>
                            </div>
                            <div className="rounded-2xl bg-gray-50 p-3">
                                <p className="text-xs text-gray-500">{exam.rank ? 'الترتيب' : 'المجموع'}</p>
                                <p className="text-lg font-extrabold text-gray-800 mt-1">
                                    {exam.rank ? `${exam.rank} من ${exam.class_size}` : `${exam.total ?? '—'} / ${exam.max_total}`}
                                </p>
                            </div>
                        </div>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="bg-gray-50 text-gray-500 text-xs">
                                    <th className="text-right font-medium px-5 py-2">المادة</th>
                                    <th className="font-medium px-2 py-2">الدرجة</th>
                                    <th className="font-medium px-5 py-2">من</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                                {exam.subjects.map((sub) => (
                                    <tr key={sub.name}>
                                        <td className="px-5 py-2.5 text-gray-800">{sub.name}</td>
                                        <td className={`px-2 py-2.5 text-center font-bold ${sub.passed === false ? 'text-red-600' : 'text-gray-900'}`}>{markText(sub)}</td>
                                        <td className="px-5 py-2.5 text-center text-gray-500">{sub.max_score}</td>
                                    </tr>
                                ))}
                            </tbody>
                            {exam.rank && (
                                <tfoot>
                                    <tr className="bg-gray-50 font-bold">
                                        <td className="px-5 py-2.5">المجموع</td>
                                        <td className="px-2 py-2.5 text-center">{exam.total ?? '—'}</td>
                                        <td className="px-5 py-2.5 text-center text-gray-500">{exam.max_total}</td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                        {exam.failed_subjects?.length > 0 && (
                            <p className="px-5 py-3 text-xs text-red-700 bg-red-50">المواد بالأحمر دون درجة النجاح.</p>
                        )}
                    </section>
                );
            })}
            <ContactSchool school={school} />
        </div>
    );
}

// ------------------------------------------------------------- messages

function AttachInput({ file, setFile, setError }) {
    return (
        <div className="flex items-center gap-2 text-sm">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 font-medium cursor-pointer">
                <Paperclip className="w-4 h-4" /> {file ? 'تغيير المرفق' : 'إرفاق صورة أو PDF'}
                <input type="file" accept={ATTACH_ACCEPT} className="sr-only" onChange={(e) => {
                    const f = e.target.files[0];
                    e.target.value = '';
                    if (f && f.size > ATTACH_MAX) { setError('المرفق أكبر من 3 ميجابايت.'); return; }
                    setFile(f || null);
                }} />
            </label>
            {file && (
                <span className="min-w-0 flex items-center gap-1 text-gray-600">
                    <span className="truncate max-w-40" dir="ltr">{file.name}</span>
                    <button type="button" onClick={() => setFile(null)} className="text-red-600 font-bold px-1" aria-label="إزالة المرفق">×</button>
                </span>
            )}
        </div>
    );
}

const STATUS_CLS = { open: 'bg-amber-50 text-amber-700', answered: 'bg-green-50 text-green-700', closed: 'bg-gray-100 text-gray-500' };
const FAMILY_STATUS = { open: 'بانتظار رد المدرسة', answered: 'ردّت المدرسة', closed: 'مغلقة' };

export function PortalMessages() {
    const { school, theme } = useOutletContext();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    useTitle(`الرسائل · ${school.name}`);
    useEffect(() => { portalApi.conversations().then(setData).catch((e) => setError(e.message)); }, []);

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!data) return <Spinner />;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرئيسية
            </Link>
            <div className="flex items-center justify-between gap-3">
                <h1 className="text-xl font-extrabold text-gray-900">الرسائل مع المدرسة</h1>
                {data.enabled && (
                    <Link to={`/portal/${school.slug}/messages/new`} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-sm font-bold" style={{ background: theme.main }}>
                        <Plus className="w-4 h-4" /> رسالة جديدة
                    </Link>
                )}
            </div>
            {!data.enabled && (
                <p className="text-sm text-amber-800 bg-amber-50 rounded-2xl px-4 py-3">
                    {data.notice || 'إرسال الرسائل متوقف حالياً. يمكنك قراءة المحادثات السابقة.'}
                </p>
            )}
            {data.conversations.length > 0 && <NotifyCard theme={theme} />}
            {data.conversations.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-500">
                    <MessageSquare className="w-10 h-10 mx-auto text-gray-300" />
                    <p className="mt-3">لا توجد رسائل بعد. اسأل المدرسة عن الرسوم أو النتائج أو التسجيل، ويصل سؤالك إلى القسم المختص.</p>
                </div>
            ) : (
                <ul className="bg-white rounded-3xl shadow-sm divide-y divide-gray-100 overflow-hidden">
                    {data.conversations.map((c) => (
                        <li key={c.id}>
                            <Link to={`/portal/${school.slug}/messages/${c.id}`} className="flex items-start gap-3 px-5 py-4 hover:bg-gray-50">
                                <span className="flex-1 min-w-0">
                                    <span className={`block truncate ${c.unread ? 'font-extrabold text-gray-900' : 'font-bold text-gray-800'}`}>{c.subject}</span>
                                    <span className="block text-xs text-gray-500 mt-0.5">{c.student.name} · {c.topic_display} · {formatDate(c.last_message_at)}</span>
                                </span>
                                <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${c.unread ? 'bg-red-500 text-white' : STATUS_CLS[c.status]}`}>
                                    {c.unread ? 'رد جديد' : FAMILY_STATUS[c.status]}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function PortalNewMessage() {
    const { school, theme, me } = useOutletContext();
    const navigate = useNavigate();
    const [topics, setTopics] = useState([]);
    const [student, setStudent] = useState(me.students.length === 1 ? String(me.students[0].id) : '');
    const [topic, setTopic] = useState('');
    const [subject, setSubject] = useState('');
    const [body, setBody] = useState('');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useTitle(`رسالة جديدة · ${school.name}`);
    useEffect(() => { portalApi.conversations().then((d) => setTopics(d.topics)).catch(() => {}); }, []);

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const form = new FormData();
        Object.entries({ student, topic, subject, body }).forEach(([k, v]) => form.append(k, v));
        if (file) form.append('attachment', file);
        try {
            const conv = await portalApi.startConversation(form);
            navigate(`/portal/${school.slug}/messages/${conv.id}`, { replace: true });
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    const office = topics.find((t) => t.key === topic)?.office;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/messages`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرسائل
            </Link>
            <h1 className="text-xl font-extrabold text-gray-900">رسالة جديدة إلى المدرسة</h1>
            <form onSubmit={submit} className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
                {me.students.length > 1 && (
                    <label className="block">
                        <span className="block text-sm font-bold text-gray-700 mb-1.5">عن الطالب</span>
                        <select value={student} onChange={(e) => setStudent(e.target.value)} required className={field}>
                            <option value="">اختر</option>
                            {me.students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </label>
                )}
                <fieldset>
                    <legend className="block text-sm font-bold text-gray-700 mb-1.5">الموضوع</legend>
                    <div className="grid grid-cols-2 gap-2">
                        {topics.map((t) => (
                            <button type="button" key={t.key} onClick={() => setTopic(t.key)} aria-pressed={topic === t.key}
                                className={`py-2.5 rounded-xl text-sm font-bold ring-1 ${topic === t.key ? 'text-white ring-transparent' : 'text-gray-700 ring-gray-200'}`}
                                style={topic === t.key ? { background: theme.main } : undefined}>
                                {t.label}
                            </button>
                        ))}
                    </div>
                    {office && <p className="text-xs text-gray-500 mt-1.5">تصل رسالتك إلى: {office}</p>}
                </fieldset>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">العنوان</span>
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={150} className={field} />
                </label>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">الرسالة</span>
                    <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000} rows={5} className={field} />
                </label>
                <AttachInput file={file} setFile={setFile} setError={setError} />
                {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{error}</p>}
                <button type="submit" disabled={busy || !topic || !student} className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                    <Send className="w-4 h-4" /> {busy ? 'جاري الإرسال...' : 'إرسال'}
                </button>
            </form>
        </div>
    );
}

/**
 * One message. The family's own messages sit on one side in the card colour;
 * the school's sit on the other in the school's colour (schoolColor, or the
 * platform green), so the two stay apart in light, dark and warm modes.
 */
export function MessageBubble({ m, mineSide, schoolColor }) {
    const mine = mineSide(m);
    return (
        <div className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? 'bg-white ring-1 ring-gray-200' : `text-white shadow-sm ${schoolColor ? '' : 'bg-primary-700'}`}`}
                style={!mine && schoolColor ? { background: schoolColor } : undefined}>
                <p className={`text-xs mb-1 ${mine ? 'text-gray-500' : 'text-white/70'}`}>
                    {m.sender}{m.staff_name ? ` · ${m.staff_name}` : ''} · {formatDate(m.created_at)}
                </p>
                <p className="whitespace-pre-line break-words text-sm leading-relaxed">{m.body}</p>
                {m.attachment && (
                    <button type="button" onClick={() => openBlob(m.loadAttachment)}
                        className={`mt-2 inline-flex items-center gap-1.5 text-xs font-bold underline ${mine ? 'text-gray-700' : 'text-white'}`}>
                        <Paperclip className="w-3.5 h-3.5" /> <span dir="ltr" className="truncate max-w-48">{m.attachment.name}</span>
                    </button>
                )}
            </div>
        </div>
    );
}

export function PortalConversation() {
    const { school, theme, reload } = useOutletContext();
    const { conversationId } = useParams();
    const [c, setC] = useState(null);
    const [error, setError] = useState('');
    const [body, setBody] = useState('');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [sendError, setSendError] = useState('');
    useTitle(`محادثة · ${school.name}`);

    const load = useCallback(() => portalApi.conversation(conversationId).then((d) => { setC(d); reload(); })
        .catch((e) => setError(e.message)), [conversationId, reload]);
    useEffect(() => { load(); }, [load]);

    const send = async (e) => {
        e.preventDefault();
        setBusy(true);
        setSendError('');
        const form = new FormData();
        form.append('body', body);
        if (file) form.append('attachment', file);
        try {
            await portalApi.reply(conversationId, form);
            setBody('');
            setFile(null);
            await load();
        } catch (err) {
            setSendError(err.message);
        } finally {
            setBusy(false);
        }
    };

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!c) return <Spinner />;
    return (
        <div className="space-y-4">
            <Link to={`/portal/${school.slug}/messages`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرسائل
            </Link>
            <div>
                <h1 className="text-xl font-extrabold text-gray-900 break-words">{c.subject}</h1>
                <p className="text-sm text-gray-500">{c.student.name} · {c.topic_display} · يرد عليها: {c.office}</p>
            </div>
            <div className="space-y-3">
                {c.messages.map((m) => (
                    <MessageBubble key={m.id} m={{ ...m, loadAttachment: () => portalApi.attachment(m.attachment.url) }}
                        schoolColor={`color-mix(in srgb, ${theme.main} 75%, black)`}
                        mineSide={(x) => !x.from_school} />
                ))}
            </div>
            {c.status === 'closed' ? (
                <p className="text-sm text-gray-600 bg-white rounded-2xl px-4 py-3">
                    أُغلقت هذه المحادثة. إن احتجت شيئاً آخر{' '}
                    <Link to={`/portal/${school.slug}/messages/new`} className="font-bold underline" style={{ color: theme.ink }}>ابدأ رسالة جديدة</Link>.
                </p>
            ) : !c.enabled ? (
                <p className="text-sm text-amber-800 bg-amber-50 rounded-2xl px-4 py-3">{c.notice || 'إرسال الرسائل متوقف حالياً.'}</p>
            ) : (
                <form onSubmit={send} className="bg-white rounded-3xl shadow-sm p-4 space-y-3">
                    <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000} rows={3}
                        placeholder="اكتب ردك" aria-label="اكتب ردك" className={field} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <AttachInput file={file} setFile={setFile} setError={setSendError} />
                        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                            <Send className="w-4 h-4" /> {busy ? 'جاري الإرسال...' : 'إرسال'}
                        </button>
                    </div>
                    {sendError && <p role="alert" className="text-sm text-red-600">{sendError}</p>}
                </form>
            )}
        </div>
    );
}

// ------------------------------------------------------------- notifications

export function NotifyCard({ theme }) {
    const [state, setState] = useState(null);
    const [busy, setBusy] = useState(false);
    useEffect(() => { pushState().then(setState).catch(() => setState('unsupported')); }, []);

    const turnOn = async () => {
        setBusy(true);
        try { setState(await enablePush()); } catch { setState('unsupported'); } finally { setBusy(false); }
    };
    const turnOff = async () => {
        setBusy(true);
        await disablePush();
        setState('off');
        setBusy(false);
    };

    if (!state || state === 'unsupported') return null;
    if (state === 'install') {
        return (
            <div className="flex gap-3 bg-white/70 rounded-2xl p-4 text-sm text-gray-600">
                <Share className="w-4 h-4 mt-0.5 shrink-0" style={{ color: theme.main }} />
                <span>لتصلك إشعارات ردود المدرسة على الآيفون: اضغط زر المشاركة في Safari ثم «إضافة إلى الشاشة الرئيسية»، وافتح البوابة من أيقونتها.</span>
            </div>
        );
    }
    if (state === 'on') {
        return (
            <p className="flex items-center gap-2 text-sm text-gray-600 px-1">
                <Bell className="w-4 h-4" style={{ color: theme.main }} /> إشعارات ردود المدرسة مفعّلة على هذا الجهاز.
                <button onClick={turnOff} disabled={busy} className="underline text-gray-500">إيقاف</button>
            </p>
        );
    }
    if (state === 'denied') {
        return (
            <p className="flex gap-2 text-sm text-gray-500 bg-white/70 rounded-2xl p-4">
                <BellOff className="w-4 h-4 mt-0.5 shrink-0" /> الإشعارات محظورة في هذا المتصفح. اسمح بها من إعدادات الموقع إن أردتها.
            </p>
        );
    }
    return (
        <div className="flex items-center gap-3 bg-white rounded-2xl shadow-sm p-4">
            <Bell className="w-5 h-5 shrink-0" style={{ color: theme.main }} />
            <p className="flex-1 text-sm text-gray-700">اعرف فور رد المدرسة على رسائلك.</p>
            <button onClick={turnOn} disabled={busy} className="shrink-0 px-4 py-2 rounded-xl text-white text-sm font-bold disabled:opacity-60" style={{ background: theme.main }}>
                {busy ? '...' : 'تفعيل الإشعارات'}
            </button>
        </div>
    );
}
