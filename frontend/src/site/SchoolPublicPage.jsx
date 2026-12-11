import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import api from '../api';
import { themeOf, whatsappLink } from '../lib/schoolThemes';
import { NotFound, pageFacts } from './schoolPage/parts';
import ClassicLayout from './schoolPage/ClassicLayout';
import ModernLayout from './schoolPage/ModernLayout';
import FormalLayout from './schoolPage/FormalLayout';
import CorporateLayout from './schoolPage/CorporateLayout';
import CampusLayout from './schoolPage/CampusLayout';

const LAYOUTS = {
    classic: ClassicLayout, modern: ModernLayout, formal: FormalLayout, corporate: CorporateLayout, campus: CampusLayout,
};

/** A school's public page at /s/<slug>, in the layout the school picked. */
export default function SchoolPublicPage() {
    const { slug } = useParams();
    const [page, setPage] = useState(null);
    const [missing, setMissing] = useState(false);

    useEffect(() => {
        setPage(null);
        setMissing(false);
        api.getPublicSchoolPage(slug).then(setPage).catch(() => setMissing(true));
    }, [slug]);

    useEffect(() => {
        if (page) document.title = `${page.name}${page.tagline ? ` · ${page.tagline}` : ''}`;
    }, [page]);

    if (missing) return <NotFound />;
    if (!page) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-gray-600" /></div>;

    const theme = themeOf(page.theme);
    const Layout = LAYOUTS[page.layout] || ClassicLayout;
    return (
        <div className="site-page school-page min-h-screen bg-white text-gray-800" dir="rtl" style={{ '--school-main': theme.main, '--school-tint': theme.tint }}>
            <Layout page={page} theme={theme} wa={whatsappLink(page.whatsapp)} facts={pageFacts(page)} />
        </div>
    );
}
