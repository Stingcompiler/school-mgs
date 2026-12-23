import { Suspense } from 'react';
import { BrowserRouter as Router, useLocation } from 'react-router-dom';
import { PageTracker } from './lib/analytics';
import lazyArea from './lib/lazyArea';

// Three downloads instead of one: a parent does not load the dashboard, nor a
// visitor of the website the portal.
const SiteArea = lazyArea(() => import('./areas/SiteArea'));
const PortalArea = lazyArea(() => import('./areas/PortalArea'));
const StaffArea = lazyArea(() => import('./areas/StaffArea'));

const areaOf = (path) => {
    if (/^\/portal(\/|$)/.test(path)) return PortalArea;
    if (/^\/(dashboard|login|forgot-password|reset-password|unauthorized)(\/|$)/.test(path)) return StaffArea;
    return SiteArea;
};

function CurrentArea() {
    const Area = areaOf(useLocation().pathname);
    return <Area />;
}

const loading = (
    <div role="status" aria-label="جارٍ التحميل" className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent" />
    </div>
);

export default function App() {
    return (
        <Router>
            <PageTracker />
            <Suspense fallback={loading}><CurrentArea /></Suspense>
        </Router>
    );
}
