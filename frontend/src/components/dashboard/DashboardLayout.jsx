import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
    LayoutDashboard, Users, CreditCard, FileText,
    Settings, LogOut, Menu, X, Mail, Wallet, Building2, Gauge, BarChart3, Inbox, Globe, MessagesSquare, ShieldCheck, Eye, Wrench } from 'lucide-react';
import api from '../../api';
import { useEffect, useRef, useState } from 'react';
import BrandMark from '../BrandMark';
import ColorModeSwitch from '../ColorModeSwitch';
import { PLATFORM_NAME } from '../../lib/brand';
import { formatDate } from '../../lib/format';

function DashboardLayout() {
    const { user, logout, hasRole, isPlatformAdmin, schoolName, switchSchool } = useAuth();
    const navigate = useNavigate();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const menuButton = useRef(null);
    const closeButton = useRef(null);
    const wasOpen = useRef(false);
    const location = useLocation();
    // The operator: two-step sign-in first, then read-only in schools unless
    // a support session is on (the server enforces both; see support.py).
    const needsTwoStep = isPlatformAdmin && !user?.security?.mfa;
    const [support, setSupport] = useState(null);
    const onSchoolPage = isPlatformAdmin && !PLATFORM_PATHS.some((p) => location.pathname.startsWith(p));
    useEffect(() => {
        if (!isPlatformAdmin || needsTwoStep) return undefined;
        let live = true;
        const load = () => api.supportStatus().then((d) => live && setSupport(d)).catch(() => {});
        load();
        window.addEventListener('support-changed', load);
        return () => { live = false; window.removeEventListener('support-changed', load); };
    }, [isPlatformAdmin, needsTwoStep, location.pathname]);
    // An expired subscription is read-only for school staff (the server
    // refuses writes); the operator writes only inside a support session.
    const readOnly = (user?.subscription?.status === 'expired' && !isPlatformAdmin)
        || (onSchoolPage && !support?.session);
    const familyRoles = ['admin', 'finance', 'academic', 'registrar'];
    const seesFamily = !!user?.role && hasRole(...familyRoles);
    const [familyUnread, setFamilyUnread] = useState(0);

    // Unread family messages: on every page change and once a minute.
    useEffect(() => {
        if (!seesFamily) return undefined;
        let live = true;
        const load = () => api.familyMessagesSummary().then((d) => live && setFamilyUnread(d.unread)).catch(() => {});
        load();
        const timer = setInterval(load, 60_000);
        window.addEventListener('family-messages-read', load);
        return () => { live = false; clearInterval(timer); window.removeEventListener('family-messages-read', load); };
    }, [seesFamily, location.pathname]);

    // Move focus into the mobile menu when it opens and back when it closes;
    // Escape closes it.
    useEffect(() => {
        if (sidebarOpen) {
            // The panel becomes focusable once its visibility transition starts.
            const timer = setTimeout(() => closeButton.current?.focus(), 30);
            const onKey = (e) => e.key === 'Escape' && setSidebarOpen(false);
            document.addEventListener('keydown', onKey);
            wasOpen.current = true;
            return () => {
                clearTimeout(timer);
                document.removeEventListener('keydown', onKey);
            };
        }
        if (wasOpen.current) menuButton.current?.focus();
        wasOpen.current = false;
    }, [sidebarOpen]);

    // Stop write actions before they reach the server, with the reason.
    const blockWrites = (e) => {
        if (!readOnly) return;
        const target = e.type === 'submit' ? e.target : e.target.closest?.('[data-write]');
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
    };


    const handleLogout = async () => {
        await logout();
        navigate('/login');
    };

    // Operators see the platform's pages first, then the school they are looking at.
    const platformItems = isPlatformAdmin ? [
        { path: '/dashboard/platform', icon: Gauge, label: 'لوحة التشغيل' },
        { path: '/dashboard/requests', icon: Inbox, label: 'طلبات العملاء' },
        { path: '/dashboard/schools', icon: Building2, label: 'المدارس والاشتراكات' },
        { path: '/dashboard/analytics', icon: BarChart3, label: 'إحصائيات المنصة' },
        { path: '/dashboard/security', icon: ShieldCheck, label: 'أمان الحساب' },
    ] : [];
    const navItems = [
        { path: '/dashboard', icon: LayoutDashboard, label: 'لوحة التحكم', end: true },
        { path: '/dashboard/students', icon: Users, label: 'الطلاب', roles: ['admin', 'registrar', 'finance', 'academic'] },
        { path: '/dashboard/finance', icon: CreditCard, label: 'المالية', roles: ['admin', 'finance'] },
        { path: '/dashboard/expenses', icon: Wallet, label: 'المصروفات والرواتب', roles: ['admin', 'finance'] },
        { path: '/dashboard/exams', icon: FileText, label: 'الامتحانات والنتائج', roles: ['admin', 'academic', 'teacher'] },
        { path: '/dashboard/family-messages', icon: MessagesSquare, label: 'رسائل أولياء الأمور', roles: familyRoles, badge: familyUnread },
        { path: '/dashboard/messages', icon: Mail, label: 'رسائل الزوار', roles: ['admin', 'registrar'] },
        { path: '/dashboard/school-page', icon: Globe, label: 'صفحة المدرسة', roles: ['admin'] },
        { path: '/dashboard/settings', icon: Settings, label: 'الإعدادات', roles: ['admin'] },
    ].filter((item) => (!item.roles || hasRole(...item.roles))
        // Family messages are the school's; the operator sees them only if it allows.
        && !(isPlatformAdmin && item.path === '/dashboard/family-messages' && !support?.family_messages_allowed));

    // The tab shows the platform page's name there, the school's name elsewhere.
    const platformPage = platformItems.find((item) => location.pathname.startsWith(item.path));
    useEffect(() => {
        const head = platformPage?.label || schoolName;
        document.title = head ? `${head} · ${PLATFORM_NAME}` : PLATFORM_NAME;
    }, [platformPage?.label, schoolName]);
    const navSections = isPlatformAdmin
        ? [{ title: 'المنصة', items: platformItems }, { title: schoolName ? `مدرسة: ${schoolName}` : 'المدرسة', items: navItems }]
        : [{ items: navItems }];

    return (
        <div className="min-h-screen bg-gray-50 flex" dir="rtl">
            {/* Mobile Sidebar Overlay */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-black/50 z-40 lg:hidden"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Sidebar */}
            <aside id="dashboard-nav" aria-label="القائمة الرئيسية" className={`
        fixed top-0 right-0 h-full w-72 bg-white shadow-xl z-50 transform transition-[transform,visibility] duration-300
        lg:sticky lg:h-screen lg:translate-x-0 lg:visible
        ${sidebarOpen ? 'translate-x-0 visible' : 'translate-x-full invisible'}
        print:hidden
      `}>

                <div className="flex flex-col h-full">
                    {/* Logo */}
                    <div className="p-6 border-b border-gray-100">
                        <div className="flex items-center gap-3">
                            <BrandMark className="w-12 h-12 shrink-0 drop-shadow" />
                            <div className="min-w-0 flex-1">
                                <h1 className="font-bold text-gray-800">{schoolName || 'لا توجد مدرسة'}</h1>
                                <p className="text-xs text-gray-500">{PLATFORM_NAME}</p>
                            </div>
                            <button
                                ref={closeButton}
                                type="button"
                                onClick={() => setSidebarOpen(false)}
                                aria-label="إغلاق القائمة"
                                className="lg:hidden p-2 rounded-lg text-gray-500 hover:bg-gray-100"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    {isPlatformAdmin && user.schools.length > 1 && (
                        <div className="px-4 pt-4">
                            <label className="text-xs text-gray-500">المدرسة المعروضة
                                <select
                                    value={user.school?.id || ''}
                                    onChange={(e) => switchSchool(e.target.value)}
                                    className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-200 text-sm text-gray-800"
                                >
                                    {user.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                            </label>
                        </div>
                    )}

                    {/* Navigation */}
                    <nav className="flex-1 min-h-0 overflow-y-auto p-4 space-y-1">
                        {navSections.map((section) => (
                        <div key={section.title || 'main'} className="space-y-1">
                        {section.title && (
                            <p className="px-4 pt-3 pb-1 text-xs font-bold text-gray-400 truncate">{section.title}</p>
                        )}
                        {section.items.map((item) => (
                            <NavLink
                                key={item.path}
                                to={item.path}
                                end={item.end}
                                onClick={() => setSidebarOpen(false)}
                                className={({ isActive }) => `
                  flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all
                  ${isActive
                                        ? 'bg-primary-50 text-primary-700'
                                        : 'text-gray-600 hover:bg-gray-50'
                                    }
                `}
                            >
                                <item.icon className="w-5 h-5" />
                                <span className="flex-1">{item.label}</span>
                                {item.badge > 0 && (
                                    <span className="min-w-6 h-6 px-1.5 rounded-full bg-red-500 text-white text-xs font-bold leading-6 text-center"
                                        aria-label={`${item.badge} غير مقروءة`}>{item.badge}</span>
                                )}
                            </NavLink>
                        ))}
                        </div>
                        ))}
                    </nav>

                    {/* User Info & Logout */}
                    <div className="p-4 border-t border-gray-100">
                        <div className="flex items-center gap-3 mb-4 px-4">
                            <div className="w-10 h-10 rounded-xl gradient-accent flex items-center justify-center">
                                <span className="text-white font-bold">
                                    {user?.username?.[0]?.toUpperCase() || 'A'}
                                </span>
                            </div>
                            <div>
                                <p className="font-medium text-gray-800">{user?.username || 'Admin'}</p>
                                <p className="text-sm text-gray-500">{isPlatformAdmin ? 'مشغّل المنصة' : (user?.role_display || 'مسؤول النظام')}</p>
                            </div>
                        </div>
                        <button
                            onClick={handleLogout}
                            className="flex items-center gap-3 w-full px-4 py-3 rounded-xl text-red-600 hover:bg-red-50 transition-all font-medium"
                        >
                            <LogOut className="w-5 h-5" />
                            <span>تسجيل الخروج</span>
                        </button>
                    </div>
                </div>
            </aside>

            {/* Main Content */}
            <div className="flex-1 min-w-0 flex flex-col min-h-screen">
                {/* Top Bar */}
                <header className="bg-white shadow-sm sticky top-0 z-30 print:hidden">
                    <div className="flex items-center justify-between px-6 py-4">
                        <button
                            ref={menuButton}
                            type="button"
                            onClick={() => setSidebarOpen(true)}
                            aria-label="فتح القائمة"
                            aria-expanded={sidebarOpen}
                            aria-controls="dashboard-nav"
                            className="lg:hidden p-2 rounded-lg hover:bg-gray-100"
                        >
                            <Menu className="w-6 h-6" />
                        </button>
                        <div className="flex items-center gap-4">
                            <ColorModeSwitch />
                            <span className="hidden sm:inline text-sm text-gray-500">
                                مرحباً، <span className="font-medium text-gray-800">{user?.username || 'Admin'}</span>
                            </span>
                        </div>
                    </div>
                </header>

                <SubscriptionBanner subscription={user?.subscription} isAdmin={hasRole('admin')} />
                {onSchoolPage && !needsTwoStep && <SupportBanner support={support} />}

                {/* Page Content */}
                <main
                    className={`flex-1 min-w-0 p-4 sm:p-6 ${readOnly ? 'read-only' : ''}`}
                    onClickCapture={blockWrites}
                    onSubmitCapture={blockWrites}
                >
                    {needsTwoStep && location.pathname !== '/dashboard/security'
                        ? <Navigate to="/dashboard/security" replace />
                        : <Outlet />}
                </main>
            </div>
        </div>
    );
}

const PLATFORM_PATHS = ['/dashboard/platform', '/dashboard/requests', '/dashboard/schools', '/dashboard/analytics', '/dashboard/security'];

/**
 * For the operator inside a school: read-only by default, every visit
 * logged for the school's admin; a support session (with a reason, for an
 * hour) allows changes.
 */
function SupportBanner({ support }) {
    const [asking, setAsking] = useState(false);
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    if (!support?.school) return null;
    const changed = () => window.dispatchEvent(new Event('support-changed'));

    const start = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await api.startSupport(reason);
            setAsking(false);
            setReason('');
            changed();
        } catch (err) {
            setError(err.data?.reason?.[0] || err.message);
        } finally {
            setBusy(false);
        }
    };
    const end = async () => {
        setBusy(true);
        try { await api.endSupport(); changed(); } finally { setBusy(false); }
    };

    if (support.session) {
        const until = new Date(support.session.expires_at).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
        return (
            <div className="mx-4 sm:mx-6 mt-4 px-4 py-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-sm flex flex-wrap items-center gap-3 print:hidden">
                <Wrench className="w-5 h-5 shrink-0" />
                <span className="flex-1 min-w-48">
                    <strong>وضع الدعم مفعّل</strong> حتى {until} — {support.session.reason}. كل تعديل يُسجَّل ويراه مدير المدرسة.
                </span>
                <button type="button" onClick={end} disabled={busy}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold disabled:opacity-50">إنهاء وضع الدعم</button>
            </div>
        );
    }
    return (
        <div className="mx-4 sm:mx-6 mt-4 px-4 py-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-sm print:hidden">
            <div className="flex flex-wrap items-center gap-3">
                <Eye className="w-5 h-5 shrink-0" />
                <span className="flex-1 min-w-48">
                    تشاهد بيانات <strong>{support.school.name}</strong> للقراءة فقط. دخولك مسجّل ويراه مدير المدرسة.
                </span>
                {!asking && (
                    <button type="button" onClick={() => setAsking(true)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold">تفعيل وضع الدعم</button>
                )}
            </div>
            {asking && (
                <form onSubmit={start} className="mt-3 flex flex-wrap gap-2">
                    <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required autoFocus
                        placeholder="سبب الدعم، مثلاً: تصحيح رسوم طالب بطلب المدير"
                        className="flex-1 min-w-56 px-3 py-2 rounded-lg border border-blue-200 bg-white text-gray-800" />
                    <button type="submit" disabled={busy}
                        className="px-3 py-2 rounded-lg bg-blue-600 text-white font-bold disabled:opacity-50">
                        بدء ({support.session_minutes} دقيقة)
                    </button>
                    <button type="button" onClick={() => { setAsking(false); setError(''); }}
                        className="px-3 py-2 rounded-lg text-blue-800">إلغاء</button>
                    {error && <p className="w-full text-red-700">{error}</p>}
                </form>
            )}
        </div>
    );
}

/** Tells school staff when the subscription is ending, in grace, or read-only. */
function SubscriptionBanner({ subscription, isAdmin }) {
    if (!subscription) return null;
    const { status, days_left: daysLeft, grace_ends: graceEnds, plan, usage } = subscription;
    let tone = null;
    let text = null;
    if (status === 'expired') {
        tone = 'bg-red-50 text-red-800 border-red-200';
        text = 'انتهى اشتراك المدرسة: يمكنكم الاطلاع على كل البيانات وطباعتها، أما أزرار الإضافة والتعديل فمعطّلة حتى التجديد.';
    } else if (status === 'grace') {
        tone = 'bg-amber-50 text-amber-800 border-amber-200';
        text = `انتهى الاشتراك وأنتم في فترة سماح حتى ${formatDate(graceEnds)}. بعدها يصبح النظام للقراءة فقط.`;
    } else if ((status === 'trial' || status === 'active') && daysLeft !== null && daysLeft <= 7) {
        tone = 'bg-blue-50 text-blue-800 border-blue-200';
        text = status === 'trial'
            ? `تنتهي الفترة التجريبية بعد ${daysLeft} يوم.`
            : `ينتهي الاشتراك بعد ${daysLeft} يوم.`;
    } else if (plan?.max_students && usage.students >= plan.max_students * 0.9) {
        tone = 'bg-amber-50 text-amber-800 border-amber-200';
        text = `اقتربتم من حد الباقة: ${usage.students} من ${plan.max_students} طالب.`;
    }
    if (!text) return null;
    return (
        <div className={`mx-6 mt-4 px-4 py-3 rounded-xl border text-sm print:hidden ${tone}`}>
            {text}{isAdmin && ' للتجديد أو الترقية تواصلوا مع إدارة المنصة.'}
        </div>
    );
}

export default DashboardLayout;
