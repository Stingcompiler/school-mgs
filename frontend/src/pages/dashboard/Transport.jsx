/** School transport: the bus routes, their riders, a list to print for the driver, and the month's charges. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Printer } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { SecondGuardianLine } from '../../components/students/SecondGuardian';
import { useAuth } from '../../context/AuthContext';
import { STUDENTS, countOf, errorText, formatMoney } from '../../lib/format';
import MonthCharge from './transport/MonthCharge';
import RiderForm from './transport/RiderForm';
import RouteForm from './transport/RouteForm';

const quiet = 'inline-flex items-center gap-2 rounded-xl bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200';

function Route({ route, canEditRoute, onEdit, onRider, onPrint, printing, schoolName }) {
    const full = route.seats && route.taken > route.seats;
    const hidden = route.taken - route.riders.length;
    return (
        <section className={`bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:shadow-none print:ring-0 ${printing ? '' : 'print:hidden'}`}>
            <p className="hidden font-bold print:block">{schoolName}</p>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="text-sm text-gray-600">
                    <h2 className="text-base font-bold text-gray-800">{route.name}</h2>
                    <p className={full ? 'font-bold text-red-700' : ''}>{route.seats ? `${route.taken} من ${route.seats} مقعداً` : countOf(route.taken, STUDENTS)}{full && '، أكثر من المقاعد'}</p>
                    <p className="print:hidden">الرسوم الشهرية {formatMoney(route.monthly_fee)} ج.س</p>
                    {(route.driver_name || route.driver_phone || route.vehicle) && (
                        <p>{[route.driver_name && `السائق ${route.driver_name}`, route.vehicle].filter(Boolean).join(' · ')}{route.driver_phone && <> <a href={`tel:${route.driver_phone}`} className="text-primary-700 underline"><bdi dir="ltr">{route.driver_phone}</bdi></a></>}</p>
                    )}
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                    <button data-write type="button" onClick={() => onRider(null)} className={quiet}><Plus className="h-4 w-4" aria-hidden /> راكب</button>
                    {route.riders.length > 0 && <button type="button" onClick={onPrint} className={quiet}><Printer className="h-4 w-4" aria-hidden /> كشف السائق</button>}
                    {canEditRoute && <button data-write type="button" onClick={onEdit} className={quiet}>تعديل الخط</button>}
                </div>
            </div>
            {route.riders.length > 0 && (
                <ul className="mt-3 divide-y divide-gray-200 text-sm">
                    {route.riders.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 break-inside-avoid">
                            <span className="min-w-0 text-gray-600">
                                <Link to={`/dashboard/students/${r.student}`} className="font-bold text-gray-900 hover:text-primary-700">{r.name}</Link> · {r.class_name}
                                <span className="block">{r.stop && <b className="text-gray-800">{r.stop} · </b>}{r.parent_name} <a href={`tel:${r.parent_phone}`} className="text-primary-700 underline"><bdi dir="ltr">{r.parent_phone}</bdi></a></span>
                                <SecondGuardianLine of={r} />
                            </span>
                            <span className="flex items-center gap-3 print:hidden">
                                {r.own_fee !== null && <span className="text-gray-700">{Number(r.own_fee) ? `رسومه ${formatMoney(r.own_fee)}` : 'بلا رسوم'}</span>}
                                <button data-write type="button" onClick={() => onRider(r)} aria-label={`تعديل ${r.name}`} className="inline-flex min-h-9 items-center px-2 -mx-2 font-medium text-primary-700 underline">تعديل</button>
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            {hidden > 0 && <p className="mt-2 text-sm text-gray-600">معهم {countOf(hidden, STUDENTS)} من مراحل أخرى.</p>}
        </section>
    );
}

export default function Transport() {
    const { hasRole, stageLimited, schoolName } = useAuth();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [form, setForm] = useState(null); // { route } or { rider, of }
    const [printing, setPrinting] = useState(null);
    const [version, setVersion] = useState(0);
    const load = () => { setFailed(''); api.getTransport().then(setData).catch((err) => setFailed(errorText(err, 'تعذر تحميل خطوط الترحيل'))); };
    useEffect(load, []);
    useEffect(() => {
        if (!printing) return;
        window.print();
        setPrinting(null);
    }, [printing]);
    const saved = (next) => { setData(next); setForm(null); setVersion((n) => n + 1); };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <h1 className="text-2xl font-bold text-gray-800">الترحيل</h1>
                {data && !stageLimited && <button data-write type="button" onClick={() => setForm({ route: null })} className="inline-flex items-center gap-2 rounded-xl bg-primary-700 px-4 py-2 text-sm font-medium text-white"><Plus className="h-4 w-4" aria-hidden /> خط جديد</button>}
            </div>
            {failed ? <LoadError message={failed} onRetry={load} /> : !data ? <p className="py-12 text-center text-gray-600">جارٍ التحميل…</p> : (
                <>
                    {hasRole('admin', 'finance') && data.routes.some((r) => r.riders.length) && <MonthCharge year={data.year} version={version} />}
                    {data.routes.length === 0 && <p className="py-12 text-center text-gray-600">لا توجد خطوط بعد. أضف الخط ورسومه، ثم أضف ركابه.</p>}
                    {data.routes.map((r) => (
                        <Route key={r.id} route={r} canEditRoute={!stageLimited} schoolName={schoolName} printing={printing === r.id}
                            onEdit={() => setForm({ route: r })} onRider={(rider) => setForm({ rider, of: r })} onPrint={() => setPrinting(r.id)} />
                    ))}
                </>
            )}
            {form && 'route' in form && <RouteForm route={form.route} onClose={() => setForm(null)} onSaved={saved} />}
            {form && 'of' in form && <RiderForm rider={form.rider} route={form.of} routes={data.routes} onClose={() => setForm(null)} onSaved={saved} />}
        </div>
    );
}
