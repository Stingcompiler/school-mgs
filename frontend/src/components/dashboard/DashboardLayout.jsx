import { Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
    LayoutDashboard, Users, CreditCard, FileText,
    Settings, LogOut, Menu, X, Mail, Wallet, Building2, Gauge, BarChart3, Inbox, Globe, MessagesSquare, ShieldCheck, UserCog, CalendarCheck, CalendarDays, Bus, Megaphone, History } from 'lucide-react';
import api from '../../api';
import { useEffect, useRef, useState } from 'react';
import BrandMark from '../BrandMark';
import StageSwitch from './StageSwitch';
import SchoolSwitch from './SchoolSwitch';
import OfflineBanner from './OfflineBanner';
import ColorModeSwitch from '../ColorModeSwitch';
import { PLATFORM_NAME } from '../../lib/brand';
import { countOf, formatDate } from '../../lib/format';
import { newScreen, waitingSlips } from '../../lib/offline';
import { pageTitle } from '../../lib/pageTitles';
import ConfirmDialog from '../common/ConfirmDialog';
import useKeepOwing from './useKeepOwing';

function DashboardLayout() {
    const { user, logout, hasRole, isPlatformAdmin, schoolName, isOwner, stageLimited, readOnly } = useAuth();
    const navigate = useNavigate();
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const menuButton = useRef(null);
    const closeButton = useRef(null);
    const wasOpen = useRef(false);
    const content = useRef(null);
    const location = useLocation();
    // Saved-copy notices belong to the screen that showed them.
    useEffect(() => { newScreen(); }, [location.pathname]);
    // The operator runs the platform and never opens a school's own pages
    // (the server refuses them too, see operator_auth.py). Two-step sign-in
    // comes first.
    const needsTwoStep = isPlatformAdmin && !user?.security?.mfa;
    // An expired subscription is read-only for school staff (the server refuses writes).
    useKeepOwing(!isPlatformAdmin && hasRole('admin', 'finance'));
    const [leaving, setLeaving] = useState(false);
    const familyRoles = ['admin', 'finance', 'academic', 'registrar'];
    const seesFamily = !isPlatformAdmin && !!user?.role && hasRole(...familyRoles);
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
            // The page behind the open menu can be neither tabbed into nor scrolled.
            if (content.current) content.current.inert = true;
            const overflow = document.body.style.overflow;
            document.body.style.overflow = 'hidden';
            wasOpen.current = true;
            // At desktop width the sidebar is always shown: close the phone
            // state so the page is not left locked behind it.
            const desktop = window.matchMedia('(min-width: 1024px)');
            const onWide = (e) => e.matches && setSidebarOpen(false);
            desktop.addEventListener('change', onWide);
            return () => {
                clearTimeout(timer);
                document.removeEventListener('keydown', onKey);
                desktop.removeEventListener('change', onWide);
                if (content.current) content.current.inert = false;
                document.body.style.overflow = overflow;
            };
        }
        if (wasOpen.current) menuButton.current?.focus();
        wasOpen.current = false;
    }, [sidebarOpen]);

    // Stop write actions before they reach the server, with the reason.
    const blockWrites = (e) => {
        if (!readOnly || (e.type === 'submit' && e.target.matches('form[role="search"]'))) return;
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
        { path: '/dashboard/owners', icon: UserCog, label: 'حسابات الملاك' },
        { path: '/dashboard/analytics', icon: BarChart3, label: 'إحصائيات المنصة' },
        { path: '/dashboard/security', icon: ShieldCheck, label: 'أمان الحساب' },
    ] : [];
    const navItems = [
        { path: '/dashboard', icon: LayoutDashboard, label: 'لوحة التحكم', end: true },
        { path: '/dashboard/students', icon: Users, label: 'الطلاب', roles: ['admin', 'registrar', 'finance', 'academic'] },
        { path: '/dashboard/attendance', icon: CalendarCheck, label: 'الحضور', roles: ['admin', 'registrar', 'academic', 'teacher'] },
        { path: '/dashboard/timetable', icon: CalendarDays, label: 'جدول الحصص', roles: ['admin', 'registrar', 'academic', 'teacher'] },
        { path: '/dashboard/finance', icon: CreditCard, label: 'المالية', roles: ['admin', 'finance'] },
        { path: '/dashboard/expenses', icon: Wallet, label: 'المصروفات والرواتب', roles: ['admin', 'finance'] },
        { path: '/dashboard/transport', icon: Bus, label: 'الترحيل', roles: ['admin', 'registrar', 'finance'] },
        { path: '/dashboard/exams', icon: FileText, label: 'الامتحانات والنتائج', roles: ['admin', 'academic', 'teacher'] },
        { path: '/dashboard/announcements', icon: Megaphone, label: 'الإعلانات', roles: ['admin', 'registrar', 'academic'] },
        { path: '/dashboard/family-messages', icon: MessagesSquare, label: 'رسائل أولياء الأمور', roles: familyRoles, badge: familyUnread },
        { path: '/dashboard/messages', icon: Mail, label: 'رسائل الزوار', roles: ['admin', 'registrar'], schoolWide: true },
        { path: '/dashboard/school-page', icon: Globe, label: 'صفحة المدرسة', roles: ['admin'], ownerOnly: true },
        { path: '/dashboard/changes', icon: History, label: 'سجل التعديلات', roles: ['admin'] },
        { path: '/dashboard/settings', icon: Settings, label: 'الإعدادات', roles: ['admin'] },
    ].filter((item) => (!item.roles || hasRole(...item.roles))
        && !(item.ownerOnly && !isOwner) && !(item.schoolWide && stageLimited));

    const platformPage = platformItems.find((item) => location.pathname.startsWith(item.path));
    // The page, then the school: tabs open side by side can be told apart.
    const title = platformPage?.label || pageTitle(location.pathname, navItems);
    useEffect(() => {
        document.title = [title, schoolName, PLATFORM_NAME].filter(Boolean).join(' · ');
    }, [title, schoolName]);
    const navSections = [{ items: isPlatformAdmin ? platformItems : navItems }];
    // Where the operator may be: the platform's pages only.
    const operatorTarget = !isPlatformAdmin ? null
        : needsTwoStep ? (location.pathname === '/dashboard/security' ? null : '/dashboard/security')
            : (platformPage ? null : '/dashboard/platform');

    return (
        <div className="min-h-screen bg-gray-50 flex" dir="rtl">
            <ConfirmDialog isOpen={leaving} onClose={() => setLeaving(false)} onConfirm={handleLogout} title="دفعات لم تُسجَّل بعد"
                message="على هذا الجهاز دفعات بسند مؤقت لم تصل إلى الخادم. تبقى محفوظة إن خرجت، لكنها لا تُرسل حتى تدخل بحسابك من هذا الجهاز نفسه، والدخول يحتاج اتصالاً."
                confirmLabel="تسجيل الخروج" />
            {/* Mobile Sidebar Overlay */}
            {sidebarOpen && (
                <div
                    className="fixed inset-0 bg-black/50 z-40 lg:hidden backdrop-in"
                    onClick={() => setSidebarOpen(false)}
                />
            )}

            {/* Sidebar */}
            <aside id="dashboard-nav" aria-label="القائمة الرئيسية" className={`
        fixed inset-y-0 right-0 h-[100dvh] w-72 max-w-[85vw] bg-white shadow-lg z-50 transform transition-[transform,visibility] duration-300
        lg:sticky lg:h-screen lg:translate-x-0 lg:visible lg:shadow-none lg:border-l lg:border-gray-200
        ${sidebarOpen ? 'translate-x-0 visible' : 'translate-x-full invisible'}
        print:hidden
      `}>

                {/* On a phone the whole panel scrolls as one column, so the sections
                    never get squeezed by the colours and sign-out below them; on a
                    desktop the sections scroll and the footer stays put. */}
                <div className="flex flex-col h-full overflow-y-auto overscroll-contain lg:overflow-hidden">
                    {/* Logo */}
                    <div className="p-6 border-b border-gray-100">
                        <div className="flex items-center gap-3">
                            <BrandMark className="w-12 h-12 shrink-0 drop-shadow" />
                            <div className="min-w-0 flex-1">
                                <p className="font-bold text-gray-800">{isPlatformAdmin ? 'إدارة المنصة' : (schoolName || 'لا توجد مدرسة')}</p>
                                {!isPlatformAdmin && user?.subscription?.plan ? (
                                    <p className="mt-1 inline-flex flex-wrap items-center gap-1 rounded-lg bg-primary-50 px-2 py-0.5 text-xs font-bold text-primary-700">
                                        الباقة: {user.subscription.plan.name}
                                        {user.subscription.is_trial && <span className="font-medium text-gray-600">· تجربة</span>}
                                    </p>
                                ) : (
                                    <p className="text-xs text-gray-600">{PLATFORM_NAME}</p>
                                )}
                            </div>
                            <button
                                ref={closeButton}
                                type="button"
                                onClick={() => setSidebarOpen(false)}
                                aria-label="إغلاق القائمة"
                                className="lg:hidden p-2 rounded-lg text-gray-600 hover:bg-gray-100"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                    </div>

                    {/* Navigation */}
                    <nav className="p-4 space-y-1 lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
                        {navSections.map((section) => (
                        <div key={section.title || 'main'} className="space-y-1">
                        {section.title && (
                            <p className="px-4 pt-3 pb-1 text-xs font-bold text-gray-600 truncate">{section.title}</p>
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
                    <div className="mt-auto p-4 border-t border-gray-100">
                        {/* On phones the header has no room for the colour switch. */}
                        <div className="sm:hidden px-4 mb-4">
                            <p className="text-sm text-gray-600">ألوان الواجهة</p>
                            <ColorModeSwitch className="mt-2 flex-wrap" />
                        </div>
                        <div className="flex items-center gap-3 mb-4 px-4">
                            <div className="w-10 h-10 rounded-xl bg-accent-600 flex items-center justify-center">
                                <span className="text-white font-bold">
                                    {user?.username?.[0]?.toUpperCase() || 'A'}
                                </span>
                            </div>
                            <div>
                                <p className="font-medium text-gray-800">{user?.username || 'Admin'}</p>
                                <p className="text-sm text-gray-600">{isPlatformAdmin ? 'مشغّل المنصة' : (user?.role_display || 'مسؤول النظام')}
                                    {user?.stages?.length > 0 && ` · ${user.stages.map((s) => s.name).join('، ')}`}</p>
                            </div>
                        </div>
                        <button
                            onClick={() => (waitingSlips().length ? setLeaving(true) : handleLogout())}
                            className="flex items-center gap-3 w-full px-4 py-3 rounded-xl text-red-600 hover:bg-red-50 transition-all font-medium"
                        >
                            <LogOut className="w-5 h-5" />
                            <span>تسجيل الخروج</span>
                        </button>
                    </div>
                </div>
            </aside>

            {/* Main Content */}
            <div ref={content} className="flex-1 min-w-0 flex flex-col min-h-screen">
                {/* Top Bar */}
                <header className="bg-white border-b border-gray-200 sticky top-0 z-30 print:hidden">
                    <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-2 sm:py-3">
                        <button
                            ref={menuButton}
                            type="button"
                            onClick={() => setSidebarOpen(true)}
                            aria-label="فتح القائمة"
                            aria-expanded={sidebarOpen}
                            aria-controls="dashboard-nav"
                            className="lg:hidden p-2 rounded-lg text-gray-800 hover:bg-gray-100"
                        >
                            <Menu className="w-6 h-6" />
                        </button>
                        {(isPlatformAdmin || !(user?.schools?.length > 1)) && (
                            <span className="lg:hidden flex-1 truncate text-sm font-bold text-gray-800">
                                {isPlatformAdmin ? 'إدارة المنصة' : schoolName}
                            </span>
                        )}
                        {/* An owner of several schools sees two pickers: they wrap on a phone. */}
                        <div className="min-w-0 flex flex-wrap items-center justify-end gap-2 sm:gap-4">
                            {!isPlatformAdmin && <SchoolSwitch />}
                            {!isPlatformAdmin && <StageSwitch />}
                            <ColorModeSwitch className="hidden sm:inline-flex" labelClass="hidden xl:inline" />
                            <span className="hidden sm:inline text-sm text-gray-600">
                                {user?.username}
                            </span>
                        </div>
                    </div>
                </header>

                <OfflineBanner />
                <SubscriptionBanner subscription={user?.subscription} isAdmin={hasRole('admin')} />
                {user?.platform_notices?.length > 0 && (
                    <div className="mx-4 sm:mx-6 mt-4 px-4 py-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-sm print:hidden">
                        {user.platform_notices.map((n) => (
                            <p key={n.id}>
                                أرسلت إدارة المنصة رابط تعيين كلمة مرور جديدة للحساب <strong dir="ltr">{n.account}</strong> بتاريخ {formatDate(n.created_at)}.
                            </p>
                        ))}
                        <p className="mt-1 text-blue-800">إن لم يطلبه أحد في مدرستكم فتواصلوا مع إدارة المنصة.</p>
                    </div>
                )}

                {/* Page Content */}
                <main
                    className={`flex-1 min-w-0 p-4 sm:p-6 ${readOnly ? 'read-only' : ''}`}
                    onClickCapture={blockWrites}
                    onSubmitCapture={blockWrites}
                >
                    {operatorTarget ? <Navigate to={operatorTarget} replace /> : (
                        // Keyed by section (not tab), so a page eases in once when opened.
                        <div key={location.pathname.split('/').slice(0, 3).join('/')} className="page-in"><Outlet /></div>
                    )}
                </main>
            </div>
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
        text = 'انتهى اشتراك المدرسة: العرض والطباعة متاحان، والإضافة والتعديل معطّلان حتى التجديد.';
    } else if (status === 'grace') {
        tone = 'bg-amber-50 text-amber-800 border-amber-200';
        text = `انتهى الاشتراك وأنتم في فترة سماح حتى ${formatDate(graceEnds)}. بعدها يصبح النظام للقراءة فقط.`;
    } else if ((status === 'trial' || status === 'active') && daysLeft !== null && daysLeft <= 7) {
        tone = 'bg-blue-50 text-blue-800 border-blue-200';
        text = status === 'trial'
            ? `تنتهي الفترة التجريبية بعد ${countOf(daysLeft, ['يوم واحد', 'يومين', 'أيام', 'يوماً'])}.`
            : `ينتهي الاشتراك بعد ${countOf(daysLeft, ['يوم واحد', 'يومين', 'أيام', 'يوماً'])}.`;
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
