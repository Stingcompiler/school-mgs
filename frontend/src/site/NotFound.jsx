import { Link } from 'react-router-dom';
import { Home, SearchX } from 'lucide-react';
import SiteLayout, { PageHero, btnGhost, btnPrimary, usePageTitle } from './SiteLayout';

/** A link that leads nowhere: on the website, or inside the dashboard. */
export default function NotFound({ inDashboard = false }) {
    usePageTitle('الصفحة غير موجودة');
    if (inDashboard) {
        return (
            <div className="max-w-md mx-auto text-center py-16">
                <SearchX className="w-12 h-12 mx-auto text-gray-300" />
                <h1 className="mt-4 text-xl font-bold text-gray-800">الصفحة غير موجودة</h1>
                <p className="mt-2 text-gray-600">ربما تغيّر الرابط أو كُتب بشكل غير صحيح.</p>
                <Link to="/dashboard" className={`${btnPrimary} mt-6`}><Home className="w-4 h-4" /> لوحة التحكم</Link>
            </div>
        );
    }
    return (
        <SiteLayout>
            <PageHero eyebrow="404" title="الصفحة غير موجودة">
                ربما تغيّر الرابط أو كُتب بشكل غير صحيح.
            </PageHero>
            <div className="flex flex-wrap justify-center gap-3 pb-20 px-4">
                <Link to="/" className={btnPrimary}><Home className="w-4 h-4" /> الصفحة الرئيسية</Link>
                <Link to="/schools" className={btnGhost}>دليل المدارس</Link>
                <Link to="/contact" className={btnGhost}>تواصل معنا</Link>
            </div>
        </SiteLayout>
    );
}
