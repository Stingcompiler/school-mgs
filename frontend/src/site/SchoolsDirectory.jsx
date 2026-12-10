import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, Loader2, MapPin, Search } from 'lucide-react';
import api from '../api';
import SiteLayout, { PageHero, usePageTitle } from './SiteLayout';
import { themeOf } from '../lib/schoolThemes';
import { fieldClass } from './forms';
import LoadError from '../components/common/LoadError';

export default function SchoolsDirectory() {
    usePageTitle('المدارس');
    const [schools, setSchools] = useState(null);
    const [q, setQ] = useState('');

    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getPublicSchools().then(setSchools).catch(() => setFailed(true)); };
    useEffect(load, []);

    const shown = (schools || []).filter((s) => !q.trim() || `${s.name} ${s.address} ${s.tagline}`.includes(q.trim()));

    return (
        <SiteLayout>
            <PageHero eyebrow="المدارس" title="مدارس على المنصة">
                تعرّف على المدارس التي تدير أعمالها عبر المنصة، وتواصل معها مباشرة.
            </PageHero>
            <section className="max-w-6xl mx-auto px-4 sm:px-6 pb-20">
                <div className="relative max-w-md mx-auto mb-10">
                    <Search className="w-5 h-5 text-gray-500 absolute right-4 top-1/2 -translate-y-1/2" />
                    <input className={`${fieldClass} pr-11 placeholder:text-gray-600`} aria-label="ابحث في المدارس" placeholder="ابحث باسم المدرسة أو المدينة" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                {failed ? (
                    <LoadError message="تعذر تحميل قائمة المدارس" onRetry={load} />
                ) : !schools ? (
                    <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-primary-600" /></div>
                ) : shown.length === 0 ? (
                    <p className="text-center text-gray-500 py-10">{schools.length ? 'لا توجد نتائج.' : 'لا توجد صفحات مدارس منشورة بعد.'}</p>
                ) : (
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
                        {shown.map((s) => {
                            const theme = themeOf(s.theme);
                            return (
                                <Link key={s.slug} to={`/s/${s.slug}`} className="group rounded-2xl ring-1 ring-gray-200 overflow-hidden hover:shadow-md transition-shadow bg-white">
                                    <div className="h-20" style={{ background: `linear-gradient(135deg, ${theme.dark}, ${theme.main})` }} />
                                    <div className="px-5 pb-5 -mt-10">
                                        <div className="w-20 h-20 rounded-2xl bg-white shadow-lg ring-1 ring-gray-100 flex items-center justify-center overflow-hidden">
                                            {s.logo ? <img src={s.logo} alt="" className="w-full h-full object-contain p-1.5" /> : <GraduationCap className="w-10 h-10" style={{ color: theme.main }} />}
                                        </div>
                                        <h3 className="mt-3 font-extrabold text-gray-900 group-hover:underline">{s.name}</h3>
                                        {s.tagline && <p className="text-sm text-gray-600 mt-1 line-clamp-2">{s.tagline}</p>}
                                        <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
                                            <span className="flex items-center gap-1">{s.address && <><MapPin className="w-3.5 h-3.5" /> {s.address}</>}</span>
                                            {s.admissions_open && <span className="rounded-full px-2 py-0.5 font-bold" style={{ background: theme.tint, color: theme.ink }}>التسجيل مفتوح</span>}
                                        </div>
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                )}
            </section>
        </SiteLayout>
    );
}
