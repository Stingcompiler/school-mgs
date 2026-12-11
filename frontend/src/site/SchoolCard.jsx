import { Link } from 'react-router-dom';
import { GraduationCap, MapPin } from 'lucide-react';
import { themeOf } from '../lib/schoolThemes';

/** A school with a published page: its colour, logo, name, plan and town. */
export default function SchoolCard({ school: s }) {
    const theme = themeOf(s.theme);
    return (
        <Link to={`/s/${s.slug}`} className="group rounded-2xl ring-1 ring-gray-200 overflow-hidden hover:ring-gray-400 transition-colors bg-white">
            <div className="h-20" style={{ background: theme.main }} />
            <div className="px-5 pb-5 -mt-10">
                <div className="w-20 h-20 rounded-2xl bg-white shadow-sm ring-1 ring-gray-200 flex items-center justify-center overflow-hidden">
                    {s.logo ? <img src={s.logo} alt="" className="w-full h-full object-contain p-1.5" /> : <GraduationCap className="w-10 h-10" style={{ color: theme.main }} />}
                </div>
                <h3 className="mt-3 font-extrabold text-gray-900 group-hover:underline">{s.name}</h3>
                {s.tagline && <p className="text-sm text-gray-600 mt-1 line-clamp-2">{s.tagline}</p>}
                {s.plan && <p className="mt-2 inline-block rounded-md bg-gray-100 px-2 py-0.5 text-xs font-bold text-gray-700">الباقة: {s.plan}</p>}
                <div className="mt-3 flex items-center justify-between text-xs text-gray-600">
                    <span className="flex items-center gap-1">{s.address && <><MapPin className="w-3.5 h-3.5" /> {s.address}</>}</span>
                    {s.admissions_open && <span className="rounded-full px-2 py-0.5 font-bold" style={{ background: theme.tint, color: theme.ink }}>التسجيل مفتوح</span>}
                </div>
            </div>
        </Link>
    );
}
