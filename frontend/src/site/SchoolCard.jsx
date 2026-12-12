import { Link } from 'react-router-dom';
import { GraduationCap, MapPin } from 'lucide-react';
import { themeOf } from '../lib/schoolThemes';

/** A school with a published page: its colour, logo, name, plan and town. */
export default function SchoolCard({ school: s }) {
    const theme = themeOf(s.theme);
    return (
        <Link to={`/s/${s.slug}`} className="group flex items-start gap-3 p-4 rounded-lg ring-1 ring-gray-200 overflow-hidden hover:ring-gray-400 transition-colors bg-white">
            <div className="w-12 h-12 shrink-0 rounded-lg bg-gray-50 flex items-center justify-center overflow-hidden">
                {s.logo ? <img src={s.logo} alt="" className="w-full h-full object-contain p-1.5" /> : <GraduationCap className="w-10 h-10" style={{ color: theme.main }} />}
            </div>
            <div className="min-w-0 flex-1">
                <h3 className="font-extrabold text-gray-900 group-hover:underline">{s.name}</h3>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-600">
                    <span className="flex items-center gap-1">{s.address && <><MapPin className="w-3.5 h-3.5" /> {s.address}</>}</span>
                    {s.admissions_open && <span className="font-bold text-xs" style={{ color: theme.ink }}>التسجيل مفتوح</span>}
                </div>
                {s.tagline && <p className="text-sm text-gray-600 mt-1 line-clamp-2">{s.tagline}</p>}
                {s.plan && <p className="mt-2 text-xs text-gray-500">الباقة · {s.plan}</p>}
            </div>
        </Link>
    );
}
