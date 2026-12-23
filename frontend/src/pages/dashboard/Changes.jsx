/** The change log: who changed fees, discounts and student details, when, and what they were before. */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import api from '../../api';
import ExportButton from '../../components/common/ExportButton';
import LoadError from '../../components/common/LoadError';
import ChangeLines from '../../components/dashboard/ChangeLines';
import SectionNav from '../../components/dashboard/SectionNav';
import { STUDENTS, countOf, errorText, formatDateTime, khartoumToday, smallInputClass } from '../../lib/format';

const TABS = [{ key: '', label: 'الكل' }, { key: 'money', label: 'الرسوم والخصومات' }, { key: 'data', label: 'البيانات والقيد' }];
const FILTERS = ['student', 'type', 'user', 'q', 'from', 'to'];
const more = 'rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50';

const Subject = ({ row }) => (row.student
    ? <Link to={`/dashboard/students/${row.student}`} className="font-bold text-gray-900 hover:text-primary-600">{row.subject}</Link>
    : <b className="text-gray-900">{row.subject}</b>);

/** An operation on many students: who they are, and what changed for each, when asked for. */
function Batch({ row, filters }) {
    const [data, setData] = useState(null); // {rows, page, more}
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const load = async (page) => {
        setBusy(true);
        setError('');
        try {
            const r = await api.getChanges({ ...filters, batch: row.batch, page });
            setData((d) => ({ rows: [...(page > 1 ? d.rows : []), ...r.changes], page, more: r.more }));
        } catch (err) {
            setError(errorText(err, 'تعذر تحميل الطلاب'));
        } finally {
            setBusy(false);
        }
    };
    return (
        <>
            <p className="font-bold text-gray-900">{countOf(row.count, STUDENTS)}</p>
            {data && (
                <ul className="mt-1 max-h-96 divide-y divide-gray-100 overflow-y-auto">
                    {data.rows.map((r) => <li key={r.id} className="py-2"><Subject row={r} /><ChangeLines items={r.items} /></li>)}
                </ul>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            {(!data || data.more) && <button type="button" disabled={busy} onClick={() => load(data ? data.page + 1 : 1)} className="py-1 text-sm text-primary-700 underline">{busy ? 'جارٍ التحميل…' : data ? 'عرض المزيد من الطلاب' : 'عرض الطلاب وما تغيّر'}</button>}
        </>
    );
}

export default function Changes() {
    const [params, setParams] = useSearchParams();
    const filters = Object.fromEntries(FILTERS.map((k) => [k, params.get(k)]).filter(([, v]) => v));
    const key = JSON.stringify(filters);
    const [data, setData] = useState(null); // {key, rows, page, more}: which filters the rows are for
    const [users, setUsers] = useState([]);
    const [failed, setFailed] = useState('');
    const [busy, setBusy] = useState(false);
    const [q, setQ] = useState(filters.q || '');
    const request = useRef(0);

    const load = async (page) => {
        const id = ++request.current;
        setBusy(true);
        setFailed('');
        try {
            const r = await api.getChanges({ ...filters, page });
            if (request.current !== id) return;
            setUsers(r.users);
            setData((d) => {
                // A change made meanwhile moves the pages down by one: no line is shown twice.
                const before = page > 1 ? d.rows : [];
                const known = new Set(before.map((x) => x.batch));
                return { key, rows: [...before, ...r.changes.filter((x) => !known.has(x.batch))], page, more: r.more };
            });
        } catch (err) {
            if (request.current === id) setFailed(errorText(err, 'تعذر تحميل سجل التعديلات'));
        } finally {
            if (request.current === id) setBusy(false);
        }
    };
    useEffect(() => { load(1); }, [key]);

    const set = (changes) => setParams(Object.fromEntries(Object.entries({ ...filters, ...changes }).filter(([, v]) => v)), { replace: true });
    const shown = data?.key === key ? data : null;
    const today = khartoumToday();
    const onlyStudent = filters.student && shown?.rows[0];

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">سجل التعديلات</h1>
                    <p className="text-sm text-gray-600">من غيّر الرسوم أو الخصومات أو بيانات الطلاب، ومتى. لا يُعدَّل السجل ولا يُحذف منه، ولا يشمل ما عُدّل قبل إضافته إلى النظام.</p>
                </div>
                <ExportButton load={() => api.exportChanges(filters)} disabled={!shown?.rows.length} />
            </div>
            <SectionNav label="نوع التعديل" tabs={TABS} value={filters.type || ''} onChange={(type) => set({ type })} />
            {filters.student ? (
                <p className="text-sm text-gray-700">تعديلات طالب واحد{onlyStudent && <>: <b>{onlyStudent.subject}</b></>}. <button type="button" onClick={() => set({ student: '' })} className="text-primary-700 underline">عرض كل الطلاب</button></p>
            ) : (
                <form role="search" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() }); }} className="relative">
                    <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600" aria-hidden />
                    <input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) set({ q: '' }); }} placeholder="اسم الطالب أو كوده، ثم Enter" aria-label="بحث في السجل" className={`${smallInputClass} pr-9 placeholder:text-gray-600`} />
                </form>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="col-span-2 text-sm text-gray-700 sm:col-span-1">المستخدم
                    <select value={filters.user || ''} onChange={(e) => set({ user: e.target.value })} className={`${smallInputClass} mt-1`}>
                        <option value="">كل المستخدمين</option>
                        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                </label>
                <label className="text-sm text-gray-700">من تاريخ
                    <input type="date" max={filters.to || today} value={filters.from || ''} onChange={(e) => set({ from: e.target.value })} className={`${smallInputClass} mt-1`} />
                </label>
                <label className="text-sm text-gray-700">إلى تاريخ
                    <input type="date" min={filters.from} max={today} value={filters.to || ''} onChange={(e) => set({ to: e.target.value })} className={`${smallInputClass} mt-1`} />
                </label>
            </div>

            {failed && !shown ? <LoadError message={failed} onRetry={() => load(1)} /> : !shown ? <p role="status" className="text-gray-600">جارٍ التحميل…</p> : (
                <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm">
                    {shown.rows.length === 0 ? <p className="p-6 text-gray-600">{key === '{}' ? 'لم يُعدَّل شيء منذ إضافة السجل.' : 'لا توجد تعديلات بهذه الشروط.'}</p> : (
                        <ul className="divide-y divide-gray-100">
                            {shown.rows.map((r) => (
                                <li key={r.batch} className="p-4 sm:grid sm:grid-cols-[13rem_1fr] sm:gap-4">
                                    <div className="mb-1 text-sm text-gray-600">
                                        <p className="font-bold text-gray-800">{r.action}</p>
                                        <p><bdi>{r.user || 'مستخدم محذوف'}</bdi></p>
                                        <p><bdi>{formatDateTime(r.at)}</bdi></p>
                                    </div>
                                    <div className="min-w-0">
                                        {r.count > 1 ? <Batch key={key} row={r} filters={filters} /> : <>
                                            <p className="break-words"><Subject row={r} />{r.code && <span className="text-sm text-gray-600"> · <bdi>{r.code}</bdi></span>}</p>
                                            <ChangeLines items={r.items} />
                                        </>}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    {(shown.more || failed) && (
                        <div className="border-t border-gray-100 p-4">
                            {failed && <p role="alert" className="mb-2 text-sm text-red-700">{failed}</p>}
                            <button type="button" disabled={busy} onClick={() => load(shown.page + 1)} className={more}>{busy ? 'جارٍ التحميل…' : 'عرض الأقدم'}</button>
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}
