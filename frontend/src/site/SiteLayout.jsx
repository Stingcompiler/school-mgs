import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Mail, Menu, MessageCircle, Phone, X } from 'lucide-react';
import BrandMark from '../components/BrandMark';
import { PLATFORM_CONTACT, PLATFORM_NAME, PLATFORM_TAGLINE } from '../lib/brand';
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

function Header() {
    const [open, setOpen] = useState(false);
    const { pathname, hash } = useLocation();
    const menuButton = useRef(null);

    useEffect(() => setOpen(false), [pathname, hash]);

    // Escape closes the menu and gives focus back to its button.
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') { setOpen(false); menuButton.current?.focus(); }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open]);

    // "المزايا" is a section of the home page, never the "current" page.
    const linkClass = (to) => ({ isActive }) =>
        `px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isActive && !to.includes('#') ? 'text-primary-700' : 'text-gray-600 hover:text-primary-700'}`;

    return (
        <header className="sticky top-0 z-40 bg-white border-b border-gray-200">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                <Link to="/" className="flex items-center gap-2.5 shrink-0">
                    <BrandMark className="w-9 h-9" />
                    <span className="font-extrabold text-lg text-gray-900">{PLATFORM_NAME}</span>
                </Link>

                <nav className="hidden xl:flex items-center gap-1 whitespace-nowrap">
                    {LINKS.map((l) => (
                        <NavLink key={l.to} to={l.to} end className={linkClass(l.to)}>{l.label}</NavLink>
                    ))}
                </nav>

                <div className="hidden xl:flex items-center gap-2 whitespace-nowrap">
                    <ColorModeSwitch />
                    <Link to="/portal" className="px-3 py-2 text-sm font-bold text-gray-700 hover:text-primary-700">ولي الأمر</Link>
                    <Link to="/login" className="px-3 py-2 text-sm font-bold text-gray-700 hover:text-primary-700">دخول المدارس</Link>
                    <Link to="/trial" className="px-4 py-2 rounded-lg bg-primary-700 text-white text-sm font-bold hover:bg-primary-800 transition-colors">
                        اطلب تجربة
                    </Link>
                </div>

                {/* On phones and tablets the main action stays in view, not only inside the menu. */}
                <div className="xl:hidden flex items-center gap-1">
                    <Link to="/trial" className="px-3 py-2 rounded-lg bg-primary-700 text-white text-sm font-bold whitespace-nowrap">اطلب تجربة</Link>
                    <button ref={menuButton} className="p-2 -ml-2 text-gray-700" onClick={() => setOpen((v) => !v)}
                        aria-label="القائمة" aria-expanded={open} aria-controls="site-menu">
                        {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
                    </button>
                </div>
            </div>

            {open && (
                <div id="site-menu" className="xl:hidden border-t border-gray-100 bg-white px-4 pb-4 menu-in">
                    {LINKS.map((l) => (
                        <Link key={l.to} to={l.to} className="block py-3 text-gray-700 font-medium border-b border-gray-50">{l.label}</Link>
                    ))}
                    <div className="pt-4">
                        <p className="text-sm text-gray-700">ألوان الواجهة</p>
                        <ColorModeSwitch className="mt-2 flex-wrap" />
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-4">
                        <Link to="/login" className={btnGhost}>دخول المدارس</Link>
                        <Link to="/portal" className={btnGhost}>دخول ولي الأمر</Link>
                        <Link to="/trial" className={`${btnPrimary} col-span-2`}>اطلب تجربة</Link>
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
                        {PLATFORM_TAGLINE}. نظام سحابي لإدارة المدارس السودانية: الطلاب والرسوم والامتحانات والرواتب في مكان واحد.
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
                    <h4 className="text-white font-bold mb-3">ابدأ معنا</h4>
                    <ul className="space-y-2 text-sm">
                        <li><Link to="/trial" className="hover:text-white">اطلب تجربة مجانية</Link></li>
                        <li><Link to="/trial?type=demo" className="hover:text-white">اطلب عرضاً توضيحياً</Link></li>
                        <li><Link to="/track" className="hover:text-white">تتبع طلبك</Link></li>
                        <li><Link to="/portal" className="hover:text-white">بوابة أولياء الأمور</Link></li>
                        <li><Link to="/contact" className="hover:text-white">تواصل معنا</Link></li>
                    </ul>
                </div>
            </div>
            <div className="border-t border-white/10 py-5 text-center text-xs">
                © {new Date().getFullYear()} {PLATFORM_NAME} · صُنع في السودان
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
        <section className="border-b border-dashed border-gray-300">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-14 pb-10 text-center">
                {eyebrow && <p className="text-primary-700 font-bold text-sm mb-3">{eyebrow}</p>}
                <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 leading-tight">{title}</h1>
                {children && <div className="mt-4 text-gray-600 text-lg leading-8">{children}</div>}
            </div>
        </section>
    );
}
