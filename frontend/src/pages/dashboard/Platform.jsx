import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { AlertTriangle, Inbox, Plus } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { LOCALE, PLATFORM_EVENT_LABELS, SUBSCRIPTION_STATUS_STYLES, errorText, formatDate, formatMoney, monthLabel, smallInputClass } from '../../lib/format';

const TABS = [
    { key: 'overview', label: 'نظرة عامة' },
    { key: 'plans', label: 'الباقات' },
    { key: 'events', label: 'سجل العمليات' },
];

const STATUS_ORDER = ['trial', 'active', 'grace', 'expired', 'complimentary'];
const STATUS_LABELS = {
    trial: 'تجريبي', active: 'ساري', grace: 'فترة سماح', expired: 'منتهٍ', complimentary: 'مجاني',
};

export function StatusBadge({ status, label }) {
    return (
        <span className={`px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${SUBSCRIPTION_STATUS_STYLES[status] || 'bg-gray-100 text-gray-600'}`}>
            {label || STATUS_LABELS[status]}
        </span>
    );
}

export function Usage({ used, limit }) {
    if (!limit) return <span>{used}</span>;
    const ratio = used / limit;
    const color = ratio >= 1 ? 'bg-red-500' : ratio >= 0.9 ? 'bg-amber-500' : 'bg-primary-500';
    return (
        <div className="min-w-[90px]">
            <span className="text-xs">{used} / {limit}</span>
            <div className="h-1.5 bg-gray-100 rounded-full mt-1">
                <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
            </div>
        </div>
    );
}

function daysText(row) {
    if (row.status === 'complimentary' || row.days_left === null) return '—';
    if (row.days_left >= 0) return `${row.days_left} يوم`;
    return <span className="text-red-600">منذ {-row.days_left} يوم</span>;
}

/** The platform owner's operations console: health of every school and the revenue. */
function Platform() {
    const { isPlatformAdmin } = useAuth();
    const [tab, setTab] = useState('overview');
    const [data, setData] = useState(null);
    const [plans, setPlans] = useState([]);
    const [failed, setFailed] = useState(null);
    const [toast, setToast] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    // Once the console is on screen, a failed refresh after an action only warns; the figures stay.
    const load = () => Promise.all([api.getPlatformOverview(), api.getPlans()])
        .then(([overview, planList]) => { setData(overview); setPlans(planList); })
        .catch((err) => {
            const message = errorText(err, 'تعذر تحميل لوحة التشغيل');
            if (data) notify('error', message);
            else setFailed(message);
        });
    const retry = () => { setFailed(null); load(); };

    useEffect(() => { if (isPlatformAdmin) load(); }, [isPlatformAdmin]);

    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;
    if (!data && failed) return <LoadError message={failed} onRetry={retry} />;
    if (!data) return <div className="p-10 text-center text-gray-600">جاري التحميل...</div>;

    return (
        <div className="space-y-6">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div>
                <h1 className="text-2xl font-bold text-gray-800">لوحة التشغيل</h1>
                <p className="text-gray-600">المدارس المشتركة، حالة اشتراكاتها، والإيرادات.</p>
            </div>

            {data.unpriced_plans > 0 && (
                <div className="px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm">
                    {data.unpriced_plans} من الباقات بلا سعر بعد. حدّد الأسعار من تبويب «الباقات».
                </div>
            )}

            <div className="flex gap-2 border-b border-gray-200">
                {TABS.map((t) => (
                    <button key={t.key} onClick={() => setTab(t.key)}
                        className={`px-4 py-2 -mb-px border-b-2 text-sm font-medium ${tab === t.key ? 'border-primary-600 text-primary-700' : 'border-transparent text-gray-600'}`}>
                        {t.label}
                    </button>
                ))}
            </div>

            {tab === 'overview' && <Overview data={data} />}
            {tab === 'plans' && <Plans plans={plans} reload={load} notify={notify} />}
            {tab === 'events' && <Events events={data.events} />}
        </div>
    );
}

function Kpi({ label, value, hint }) {
    return (
        <div className="py-2">
            <dt className="text-sm text-gray-600">{label}</dt>
            <dd className="font-bold text-xl text-gray-900">{value}</dd>
            {hint && <dd className="text-xs text-gray-600">{hint}</dd>}
        </div>
    );
}

function Overview({ data }) {
    const { totals, by_status: byStatus, revenue_by_month: months, attention, schools } = data;
    const peak = Math.max(1, ...months.map((m) => Number(m.total)));
    return (
        <div className="space-y-6">
            {data.requests_open > 0 && (
                <Link to="/dashboard/requests" className="flex items-center justify-between gap-3 border-b border-gray-200 py-3 hover:underline">
                    <span className="flex items-center gap-3 text-gray-800 font-bold">
                        <Inbox className="w-5 h-5 text-primary-600" />
                        {data.requests_new > 0 ? `${data.requests_new} طلب جديد من الموقع بانتظار التواصل` : `${data.requests_open} طلب مفتوح قيد المتابعة`}
                    </span>
                    <span className="text-sm text-primary-700 font-bold">عرض الطلبات ←</span>
                </Link>
            )}
            {attention.length > 0 && (
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                    <h2 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-amber-500" /> تحتاج متابعة
                    </h2>
                    <div className="divide-y divide-gray-100">
                        {attention.map((row) => (
                            <Link key={row.id} to={`/dashboard/schools/${row.id}`} className="py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-gray-50 px-2 rounded-lg">
                                <span className="font-medium text-gray-800">{row.name}</span>
                                <span className="flex items-center gap-3 text-sm text-gray-600">
                                    <StatusBadge status={row.status} />
                                    {row.status !== 'complimentary' && <span>ينتهي {formatDate(row.period_end)}</span>}
                                    {row.max_students && row.usage.students >= row.max_students * 0.9 && (
                                        <span className="text-amber-600">{row.usage.students}/{row.max_students} طالب</span>
                                    )}
                                </span>
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 border-y border-gray-200 py-1">
                <Kpi label="مدارس نشطة" value={totals.active_schools}
                    hint={totals.suspended_schools ? `${totals.suspended_schools} موقوفة` : null} />
                <Kpi label="طلاب في العام الحالي" value={formatMoney(totals.students)} />
                <Kpi label="الإيراد الشهري المتكرر (ج.س)" value={formatMoney(totals.mrr)} hint="مجموع أسعار الباقات المدفوعة السارية" />
                <Kpi label="المحصّل هذا الشهر (ج.س)" value={formatMoney(totals.revenue_this_month)} />
            </dl>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                    <h2 className="font-bold text-gray-800 mb-4">الاشتراكات حسب الحالة</h2>
                    <div className="flex flex-wrap gap-3">
                        {STATUS_ORDER.map((key) => (
                            <div key={key} className="flex items-center gap-2">
                                <StatusBadge status={key} />
                                <span className="font-bold text-gray-800">{byStatus[key]}</span>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-gray-600 mt-4">
                        بعد انتهاء الاشتراك تُمنح المدرسة {data.grace_days} أيام سماح، ثم تصبح للقراءة فقط حتى التجديد.
                    </p>
                </div>
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                    <h2 className="font-bold text-gray-800 mb-4">المحصّل آخر ستة أشهر</h2>
                    <div className="flex items-end gap-1 sm:gap-3 h-32">
                        {months.map((m) => (
                            <div key={m.month} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full">
                                <span className="text-[10px] text-gray-600 mb-1 max-w-full truncate">{Number(m.total) ? formatMoney(m.total) : ''}</span>
                                <div className="w-full rounded-t-md bg-primary-500" style={{ height: `${(Number(m.total) / peak) * 100}%`, minHeight: Number(m.total) ? 4 : 1 }} />
                                <span className="text-[10px] text-gray-600 mt-1 max-w-full truncate">{monthLabel(m.month)}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-gray-600">
                        <tr>
                            <th className="text-right p-3">المدرسة</th>
                            <th className="text-right p-3">الباقة</th>
                            <th className="text-right p-3">الحالة</th>
                            <th className="text-right p-3">المتبقي</th>
                            <th className="text-right p-3">الطلاب</th>
                            <th className="text-right p-3">الموظفون</th>
                            <th className="text-right p-3">آخر دخول</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {schools.map((row) => (
                            <tr key={row.id} className={row.is_active ? '' : 'opacity-50'}>
                                <td className="p-3">
                                    <Link to={`/dashboard/schools/${row.id}`} className="font-medium text-primary-700 hover:underline">{row.name}</Link>
                                    {!row.is_active && <span className="mr-2 text-xs text-gray-600">(موقوفة)</span>}
                                </td>
                                <td className="p-3">{row.plan || '—'}</td>
                                <td className="p-3"><StatusBadge status={row.status} /></td>
                                <td className="p-3">{daysText(row)}</td>
                                <td className="p-3"><Usage used={row.usage.students} limit={row.max_students} /></td>
                                <td className="p-3"><Usage used={row.usage.staff} limit={row.max_staff} /></td>
                                <td className="p-3 text-gray-600">{row.last_login ? formatDate(row.last_login) : 'لم يدخل أحد'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

const emptyPlan = { name: '', monthly_price: '', max_students: '', max_staff: '', description: '', includes_page: false, includes_portal: false, includes_multi_school: false };

function Plans({ plans, reload, notify }) {
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(emptyPlan);

    const startEdit = (plan) => {
        setEditing(plan?.id || 'new');
        setForm(plan ? {
            ...plan,
            max_students: plan.max_students ?? '',
            max_staff: plan.max_staff ?? '',
        } : emptyPlan);
    };

    const save = async (e) => {
        e.preventDefault();
        const payload = {
            ...form,
            max_students: form.max_students === '' ? null : Number(form.max_students),
            max_staff: form.max_staff === '' ? null : Number(form.max_staff),
        };
        try {
            await api.savePlan(editing === 'new' ? { ...payload, id: undefined } : payload);
            notify('success', 'تم حفظ الباقة');
            setEditing(null);
            reload();
        } catch (err) {
            notify('error', errorText(err, 'تعذر حفظ الباقة'));
        }
    };

    const toggle = async (plan) => {
        try {
            await api.savePlan({ id: plan.id, is_active: !plan.is_active });
            reload();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    return (
        <div className="space-y-4">
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-gray-600">
                        <tr>
                            <th className="text-right p-3">الباقة</th>
                            <th className="text-right p-3">السعر الشهري</th>
                            <th className="text-right p-3">حد الطلاب</th>
                            <th className="text-right p-3">حد الموظفين</th>
                            <th className="text-right p-3">المدارس</th>
                            <th className="p-3"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {plans.map((plan) => (
                            <tr key={plan.id} className={plan.is_active ? '' : 'opacity-50'}>
                                <td className="p-3">
                                    <p className="font-medium text-gray-800">{plan.name}{!plan.is_active && ' (موقوفة)'}</p>
                                    <p className="text-xs text-gray-600">{plan.description}</p>
                                    {plan.includes_page && <p className="text-xs text-primary-700">+ صفحة تعريفية للمدرسة</p>}
                                    {plan.includes_portal && <p className="text-xs text-primary-700">+ بوابة أولياء الأمور</p>}
                                    {plan.includes_multi_school && <p className="text-xs text-primary-700">+ إدارة أكثر من مدرسة (Enterprise)</p>}
                                </td>
                                <td className="p-3">{Number(plan.monthly_price) ? formatMoney(plan.monthly_price) : <span className="text-amber-600">غير محدد</span>}</td>
                                <td className="p-3">{plan.max_students ?? 'بلا حد'}</td>
                                <td className="p-3">{plan.max_staff ?? 'بلا حد'}</td>
                                <td className="p-3">{plan.schools_count}</td>
                                <td className="p-3 whitespace-nowrap">
                                    <button onClick={() => startEdit(plan)} className="px-3 py-1 rounded-lg bg-gray-100 text-gray-700 ml-2">تعديل</button>
                                    <button onClick={() => toggle(plan)} className="px-3 py-1 rounded-lg bg-gray-100 text-gray-700">
                                        {plan.is_active ? 'إيقاف' : 'تفعيل'}
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p className="text-xs text-gray-600">
                الباقة الموقوفة لا تُعرض للمدارس الجديدة، والمدارس المشتركة فيها تبقى عليها. تغيير السعر لا يغيّر المدفوع سابقاً.
            </p>

            {editing ? (
                <form onSubmit={save} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                    <label className="text-sm text-gray-600">اسم الباقة
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">السعر الشهري
                        <input required type="number" min="0" step="0.01" value={form.monthly_price} onChange={(e) => setForm({ ...form, monthly_price: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">حد الطلاب (فارغ = بلا حد)
                        <input type="number" min="1" value={form.max_students} onChange={(e) => setForm({ ...form, max_students: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">حد الموظفين (فارغ = بلا حد)
                        <input type="number" min="1" value={form.max_staff} onChange={(e) => setForm({ ...form, max_staff: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">وصف قصير
                        <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-700 lg:col-span-5">
                        <input type="checkbox" checked={!!form.includes_page} onChange={(e) => setForm({ ...form, includes_page: e.target.checked })} />
                        تشمل الصفحة التعريفية للمدرسة (بدونها تُفعَّل كإضافة لكل مدرسة)
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-700 lg:col-span-5">
                        <input type="checkbox" checked={!!form.includes_portal} onChange={(e) => setForm({ ...form, includes_portal: e.target.checked })} />
                        تشمل بوابة أولياء الأمور والطلاب (بدونها تُفعَّل كإضافة لكل مدرسة)
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-700 lg:col-span-5">
                        <input type="checkbox" checked={!!form.includes_multi_school} onChange={(e) => setForm({ ...form, includes_multi_school: e.target.checked })} />
                        Enterprise: يدير المالك أكثر من مدرسة من حساب واحد (لكل مدرسة اشتراكها)
                    </label>
                    <div className="flex gap-2 lg:col-span-5">
                        <button type="submit" className="px-5 py-2 rounded-xl bg-primary-700 text-white">حفظ</button>
                        <button type="button" onClick={() => setEditing(null)} className="px-5 py-2 rounded-xl bg-gray-100 text-gray-700">إلغاء</button>
                    </div>
                </form>
            ) : (
                <button onClick={() => startEdit(null)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-50 text-primary-700 text-sm">
                    <Plus className="w-4 h-4" /> باقة جديدة
                </button>
            )}
        </div>
    );
}

export function Events({ events }) {
    if (!events.length) return <p className="text-gray-600 text-sm">لا توجد عمليات بعد.</p>;
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm divide-y divide-gray-100">
            {events.map((e) => (
                <div key={e.id} className="p-3 flex flex-wrap justify-between gap-2 text-sm">
                    <div>
                        <span className="font-medium text-gray-800">{PLATFORM_EVENT_LABELS[e.action] || e.action}</span>
                        {e.school_name && <span className="text-gray-600"> · {e.school_name}</span>}
                        {e.details && <p className="text-xs text-gray-600 mt-0.5">{e.details}</p>}
                    </div>
                    <span className="text-xs text-gray-600">{e.user_name} · {new Date(e.created_at).toLocaleString(LOCALE)}</span>
                </div>
            ))}
        </div>
    );
}

export default Platform;
