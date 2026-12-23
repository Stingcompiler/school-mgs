/** The school's announcements, as families read them. */
import { useEffect, useState } from 'react';
import { Link, useLocation, useOutletContext } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import portalApi from './api';
import LoadError from '../components/common/LoadError';
import { formatDate } from '../lib/format';
import { NotifyCard, Spinner, useTitle } from './shared';

const NewMark = () => <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">جديد</span>;

/** On the home page: the newest titles, each opening the full text. */
export function LatestAnnouncements({ data, slug }) {
    if (!data?.total) return null;
    const page = `/portal/${slug}/announcements`;
    return (
        <section className="rounded-3xl bg-white p-4 shadow-sm">
            <h2 className="font-bold text-gray-900">إعلانات المدرسة</h2>
            <ul className="mt-1 divide-y divide-gray-100">
                {data.latest.map((a) => (
                    <li key={a.id}>
                        <Link to={`${page}#a${a.id}`} className="flex items-start justify-between gap-3 py-2.5">
                            <span className="min-w-0">
                                <span className={`block break-words ${a.new ? 'font-bold text-gray-900' : 'text-gray-800'}`}>{a.title}</span>
                                <bdi className="block text-sm text-gray-600">{formatDate(a.published_at)}</bdi>
                            </span>
                            {a.new && <NewMark />}
                        </Link>
                    </li>
                ))}
            </ul>
            {data.total > data.latest.length && <Link to={page} className="inline-block py-1 text-sm font-medium text-primary-700 underline">كل الإعلانات ({data.total})</Link>}
        </section>
    );
}

export function PortalAnnouncements() {
    const { school, theme, me, reload } = useOutletContext();
    const { hash } = useLocation();
    const [rows, setRows] = useState(null);
    const [error, setError] = useState('');
    useTitle(`الإعلانات · ${school.name}`);
    const load = () => {
        setError('');
        // Opening the list marks them read: the home page's «new» marks follow.
        portalApi.announcements().then((r) => { setRows(r); reload(); }).catch((e) => setError(e.message));
    };
    useEffect(load, []);
    // From a title on the home page, or a notification: straight to that one.
    useEffect(() => { if (rows && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [rows, hash]);

    if (error) return <LoadError message={error} onRetry={load} />;
    if (!rows) return <Spinner />;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرئيسية
            </Link>
            <h1 className="text-xl font-extrabold text-gray-900">إعلانات المدرسة</h1>
            <NotifyCard theme={theme} />
            {rows.length === 0 ? <p className="py-6 text-gray-600">لا توجد إعلانات الآن.</p> : rows.map((a) => (
                <article key={a.id} id={`a${a.id}`} className="scroll-mt-4 rounded-3xl bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                        <h2 className="min-w-0 break-words text-lg font-bold text-gray-900">{a.title}</h2>
                        {a.new && <NewMark />}
                    </div>
                    <p className="text-sm text-gray-600">
                        <bdi>{formatDate(a.published_at)}</bdi>
                        {me.students.length > 1 && a.children.length > 0 && ` · يخص: ${a.children.join('، ')}`}
                        {a.edited_at && <> · عُدّل في <bdi>{formatDate(a.edited_at)}</bdi></>}
                    </p>
                    <p className="mt-3 whitespace-pre-line break-words text-gray-800">{a.body}</p>
                </article>
            ))}
        </div>
    );
}
