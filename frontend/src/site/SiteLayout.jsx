import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowLeft, Mail, Menu, MessageCircle, Phone, X } from 'lucide-react';
import BrandMark from '../components/BrandMark';
import { MAKER, PLATFORM_CONTACT, PLATFORM_NAME } from '../lib/brand';
import ColorModeSwitch from '../components/ColorModeSwitch';

const LINKS = [
    { to: '/#features', label: 'المزايا' },
    { to: '/pricing', label: 'باقات المدارس' },
    { to: '/schools', label: 'دليل المدارس' },
    { to: '/track', label: 'تتبع طلبك' },
    { to: '/contact', label: 'تواصل معنا' },
];

export const btnPrimary =
    'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-primary-700 text-white font-bold shadow-sm hover:bg-primary-800 transition-colors disabled:opacity-60';
export const btnGhost =
    'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-gray-300 bg-white text-gray-800 font-bold hover:border-primary-400 hover:text-primary-800 transition-colors';

/** Sets the tab title for a website page. */
export function usePageTitle(title) {
    useEffect(() => {
        document.title = title ? `${title} · ${PLATFORM_NAME}` : `${PLATFORM_NAME} · نظام إدارة المدارس السودانية`;
    }, [title]);
}

// The phone menu's sign-in buttons: smaller than btnGhost so two fit side by side on 320 px.
const menuBtn = 'inline-flex items-center justify-center rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm font-bold text-gray-800 whitespace-nowrap';

function Header() {
    const [open, setOpen] = useState(false);
    const { pathname, hash } = useLocation();
    const menuButton = useRef(null);
    const closeButton = useRef(null);
    const wasOpen = useRef(false);

    useEffect(() => setOpen(false), [pathname, hash]);

    // The phone menu covers the screen: the page behind neither scrolls nor
    // takes focus, Escape closes it, and focus returns to the menu button.
    useEffect(() => {
        if (!open) {
            if (wasOpen.current) menuButton.current?.focus();
            wasOpen.current = false;
            return undefined;
        }
        wasOpen.current = true;
        const onKey = (e) => e.key === 'Escape' && setOpen(false);
        document.addEventListener('keydown', onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const behind = [...document.querySelectorAll('.site-page > main, .site-page > footer')];
        behind.forEach((el) => { el.inert = true; });
        const timer = setTimeout(() => closeButton.current?.focus(), 30);
        // Widened to desktop (rotation, resized window): the phone menu is
        // gone there, so close it rather than leave the page locked behind it.
        const desktop = window.matchMedia('(min-width: 1280px)');
        const onWide = (e) => e.matches && setOpen(false);
        desktop.addEventListener('change', onWide);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('keydown', onKey);
            desktop.removeEventListener('change', onWide);
            document.body.style.overflow = overflow;
            behind.forEach((el) => { el.inert = false; });
        };
    }, [open]);

    // "المزايا" is a section of the home page, never the "current" page.
    const linkClass = (to) => ({ isActive }) =>
        `px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isActive && !to.includes('#') ? 'text-primary-700' : 'text-gray-700 hover:text-primary-700'}`;

    const brand = (
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <BrandMark className="w-9 h-9" />
            <span className="font-extrabold text-lg text-gray-900">{PLATFORM_NAME}</span>
        </Link>
    );

    return (
        <header className="sticky top-0 z-40 bg-white border-b border-gray-200">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
                {brand}

                <nav className="hidden xl:flex items-center gap-1 whitespace-nowrap" aria-label="أقسام الموقع">
                    {LINKS.map((l) => (
                        <NavLink key={l.to} to={l.to} end className={linkClass(l.to)}>{l.label}</NavLink>
                    ))}
                </nav>

                <div className="flex items-center gap-2 whitespace-nowrap">
                    <ColorModeSwitch className="hidden md:inline-flex" labelClass="hidden 2xl:inline" />
                    <Link to="/portal" className="hidden xl:inline-flex px-3 py-2 text-sm font-bold text-gray-700 hover:text-primary-700">ولي الأمر</Link>
                    <Link to="/login" className="hidden xl:inline-flex px-3 py-2 text-sm font-bold text-gray-700 hover:text-primary-700">دخول المدارس</Link>
                    <Link to="/trial" className="px-3 sm:px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-bold hover:bg-primary-800 transition-colors">
                        اطلب تجربة
                    </Link>
                    <button ref={menuButton} className="xl:hidden p-2 -ml-1 text-gray-800" onClick={() => setOpen(true)}
                        aria-label="فتح القائمة" aria-expanded={open} aria-controls="site-menu">
                        <Menu className="w-6 h-6" />
                    </button>
                </div>
            </div>

            {open && (
                <div id="site-menu" role="dialog" aria-modal="true" aria-label="القائمة"
                    className="xl:hidden fixed inset-0 h-[100dvh] z-50 flex flex-col bg-white backdrop-in">
                    <div className="h-16 shrink-0 px-4 sm:px-6 flex items-center justify-between border-b border-gray-200">
                        {brand}
                        <button ref={closeButton} className="p-2 -ml-2 text-gray-800" onClick={() => setOpen(false)} aria-label="إغلاق القائمة">
                            <X className="w-6 h-6" />
                        </button>
                    </div>
                    <nav className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 menu-in" aria-label="أقسام الموقع">
                        <ul className="divide-y divide-gray-200 border-b border-gray-200">
                            {LINKS.map((l) => (
                                <li key={l.to}>
                                    <Link to={l.to} className="flex items-center justify-between py-4 text-xl font-bold text-gray-900">
                                        {l.label} <ArrowLeft className="w-5 h-5 text-gray-600" aria-hidden />
                                    </Link>
                                </li>
                            ))}
                        </ul>
                        <div className="pt-6">
                            <p className="text-sm font-bold text-gray-700">ألوان الواجهة</p>
                            <ColorModeSwitch className="mt-2 flex-wrap" />
                        </div>
                    </nav>
                    {/* Compact enough not to wrap on a 320 px phone. */}
                    <div className="shrink-0 grid grid-cols-2 gap-2 px-4 sm:px-6 py-3 border-t border-gray-200 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                        <Link to="/login" className={menuBtn}>دخول المدارس</Link>
                        <Link to="/portal" className={menuBtn}>ولي الأمر</Link>
                        <Link to="/trial" className="col-span-2 inline-flex items-center justify-center rounded-xl bg-primary-700 px-4 py-3 font-bold text-white">اطلب تجربة مجانية</Link>
                    </div>
                </div>
            )}
        </header>
    );
}

export function ContactChannels({ className = '' }) {
    const { whatsapp, phone, email } = PLATFORM_CONTACT;
    if (!whatsapp && !phone && !email) return null;
    const item = 'flex items-center gap-2 hover:text-primary-700 transition-colors';
    return (
        <div className={`flex flex-wrap gap-x-6 gap-y-2 ${className}`}>
            {whatsapp && <a className={item} href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> واتساب</a>}
            {phone && <a className={item} href={`tel:${phone}`} dir="ltr"><Phone className="w-4 h-4" /> {phone}</a>}
            {email && <a className={item} href={`mailto:${email}`}><Mail className="w-4 h-4" /> {email}</a>}
        </div>
    );
}

function Footer() {
    return (
        <footer className="bg-gray-950 text-gray-400">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 grid gap-10 md:grid-cols-4">
                <div className="md:col-span-2">
                    <div className="flex items-center gap-2.5 mb-3">
                        <BrandMark className="w-9 h-9" />
                        <span className="font-extrabold text-lg text-white">{PLATFORM_NAME}</span>
                    </div>
                    <p className="text-sm leading-7 max-w-sm">
                        نظام لإدارة المدارس السودانية: القيد والرسوم والنتائج والرواتب.
                    </p>
                    <ContactChannels className="mt-4 text-sm" />
                </div>
                <div>
                    <h4 className="text-white font-bold mb-3">المنصة</h4>
                    <ul className="space-y-2 text-sm">
                        <li><Link to="/#features" className="hover:text-white">المزايا</Link></li>
                        <li><Link to="/pricing" className="hover:text-white">الأسعار والباقات</Link></li>
                        <li><Link to="/login" className="hover:text-white">دخول المدارس</Link></li>
                    </ul>
                </div>
                <div>
                    <h4 className="text-white font-bold mb-3">الطلبات</h4>
                    <ul className="space-y-2 text-sm">
                        <li><Link to="/trial" className="hover:text-white">اطلب تجربة مجانية</Link></li>
                        <li><Link to="/trial?type=demo" className="hover:text-white">اطلب عرضاً توضيحياً</Link></li>
                        <li><Link to="/track" className="hover:text-white">تتبع طلبك</Link></li>
                        <li><Link to="/portal" className="hover:text-white">بوابة أولياء الأمور</Link></li>
                        <li><Link to="/verify" className="hover:text-white">التحقق من شهادة</Link></li>
                        <li><Link to="/contact" className="hover:text-white">تواصل معنا</Link></li>
                    </ul>
                </div>
            </div>
            <div className="border-t border-white/10 py-5 text-center text-xs">
                © {new Date().getFullYear()} {PLATFORM_NAME} · مدعوم من{' '}
                <a href={MAKER.url} target="_blank" rel="noopener noreferrer" className="font-bold text-gray-300 hover:text-white underline underline-offset-4">{MAKER.name}</a>
            </div>
        </footer>
    );
}

export default function SiteLayout({ children }) {
    const { pathname, hash } = useLocation();

    // Scroll to the anchor (or the top) on navigation.
    useEffect(() => {
        if (hash) {
            const el = document.getElementById(hash.slice(1));
            if (el) { el.scrollIntoView({ behavior: 'smooth' }); return; }
        }
        window.scrollTo(0, 0);
    }, [pathname, hash]);

    return (
        <div className="site-page min-h-screen flex flex-col bg-gray-50 text-gray-800" dir="rtl">
            <Header />
            <main className="flex-1 page-in">{children}</main>
            <Footer />
        </div>
    );
}

/** The heading block shared by the website's inner pages. */
export function PageHero({ eyebrow, title, children }) {
    return (
        <section className="border-b border-gray-200">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-10 sm:pt-16 sm:pb-12">
                {eyebrow && (
                    <p className="mb-4 inline-flex items-center rounded-full bg-primary-50 px-3 py-1 text-sm font-bold text-primary-800">{eyebrow}</p>
                )}
                <h1 className="max-w-3xl text-[2.1rem] leading-[1.25] sm:text-5xl font-extrabold text-gray-900">{title}</h1>
                {children && <div className="mt-4 max-w-2xl text-lg leading-8 text-gray-700">{children}</div>}
            </div>
        </section>
    );
}
