import { useEffect, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import api from '../api';
import SiteLayout, { PageHero, usePageTitle } from './SiteLayout';
import SchoolCard from './SchoolCard';
import { fieldClass } from './forms';
import LoadError from '../components/common/LoadError';
import { normalizeArabic } from '../lib/format';

export default function SchoolsDirectory() {
    usePageTitle('دليل المدارس');
    const [schools, setSchools] = useState(null);
    const [q, setQ] = useState('');

    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getPublicSchools().then(setSchools).catch(() => setFailed(true)); };
    useEffect(load, []);

    // «مدارس الامل» finds «مدارس الأمل»: spelling variants and spaces are ignored.
    const shown = (schools || []).filter((s) => !q.trim() || normalizeArabic(`${s.name} ${s.address} ${s.tagline}`).includes(normalizeArabic(q)));

    return (
        <SiteLayout>
            <PageHero title="دليل المدارس">
                ابحث باسم المدرسة أو المدينة للاطلاع على المراحل والتسجيل.
            </PageHero>
            <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
                <div className="relative max-w-md mx-auto mb-10">
                    <Search className="w-5 h-5 text-gray-600 absolute right-4 top-1/2 -translate-y-1/2" />
                    <input className={`${fieldClass} pr-11 placeholder:text-gray-600`} aria-label="ابحث في المدارس" placeholder="ابحث باسم المدرسة أو المدينة" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {failed ? (
                    <LoadError message="تعذر تحميل قائمة المدارس" onRetry={load} />
                ) : !schools ? (
                    <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-primary-600" /></div>
                ) : shown.length === 0 ? (
                    <p className="text-center text-gray-600 py-10">{schools.length ? 'لا توجد نتائج.' : 'لا توجد صفحات مدارس منشورة بعد.'}</p>
                ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {shown.map((s) => <SchoolCard key={s.slug} school={s} />)}
                    </div>
                )}
            </section>
        </SiteLayout>
    );
}
