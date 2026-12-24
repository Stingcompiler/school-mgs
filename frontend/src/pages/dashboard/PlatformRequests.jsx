import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Building2, Inbox, Loader2, MessageCircle, Phone, Search } from 'lucide-react';
import LoadError from '../../components/common/LoadError';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { LOCALE, errorText, smallInputClass } from '../../lib/format';
import { whatsappLink } from '../../lib/schoolThemes';

const KIND_LABELS = { trial: 'تجربة مجانية', demo: 'عرض توضيحي', question: 'استفسار', upgrade: 'ترقية الباقة' };
const KIND_STYLES = {
    trial: 'bg-primary-100 text-primary-800', demo: 'bg-sky-100 text-sky-800', question: 'bg-amber-100 text-amber-800',
    upgrade: 'bg-violet-100 text-violet-800',
};
const STATUS_STYLES = {
    new: 'bg-red-100 text-red-700', contacted: 'bg-amber-100 text-amber-800', scheduled: 'bg-sky-100 text-sky-800',
    trial: 'bg-primary-100 text-primary-800', done: 'bg-gray-100 text-gray-700', closed: 'bg-gray-100 text-gray-600',
};
const STAGES = [
    { value: 'kg', label: 'رياض الأطفال' },
    { value: 'primary', label: 'الابتدائي' },
    { value: 'intermediate', label: 'المتوسط' },
    { value: 'secondary', label: 'الثانوي' },
];

const when = (value) => new Date(value).toLocaleString(LOCALE, {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});


function Badge({ className, children }) {
    return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${className}`}>{children}</span>;
}

function Info({ label, children }) {
    if (!children && children !== 0) return null;
    return (
        <div>
            <p className="text-xs text-gray-600">{label}</p>
            <p className="text-sm text-gray-800 font-medium mt-0.5">{children}</p>
        </div>
    );
}

function ProgressForm({ lead, statuses, onSaved, notify }) {
    const [status, setStatus] = useState(lead.status);
    const [note, setNote] = useState('');
    const [internal, setInternal] = useState(lead.internal_notes);
    const [saving, setSaving] = useState(false);

    useEffect(() => { setStatus(lead.status); setNote(''); setInternal(lead.internal_notes); }, [lead]);

    const save = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const updated = await api.progressPlatformRequest(lead.id, { status, note, internal_notes: internal });
            onSaved(updated);
            notify('success', note || status !== lead.status ? 'حُفظ التحديث وظهر للعميل في صفحة التتبع' : 'حُفظت الملاحظات');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={save} className="space-y-3">
            <h3 className="font-bold text-gray-800">المتابعة</h3>
            <div className="grid sm:grid-cols-[180px_1fr] gap-3">
                <select className={smallInputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
                    {statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
                <input className={smallInputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500}
                    placeholder="رسالة للعميل تظهر في صفحة التتبع (اختياري)" />
            </div>
            <textarea className={`${smallInputClass} min-h-[70px]`} value={internal} onChange={(e) => setInternal(e.target.value)}
                placeholder="ملاحظات داخلية، لا يراها العميل" />
            <button disabled={saving} className="px-4 py-2 rounded-lg bg-primary-700 text-white text-sm font-bold disabled:opacity-60">
                {saving ? 'جارٍ الحفظ…' : 'حفظ'}
            </button>
        </form>
    );
}

function ConvertForm({ lead, plans, onSaved, notify }) {
    const owner = lead.owner_account;
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState({
        slug: '', admin_username: '', admin_email: lead.email || '', stages: ['primary'], trial_days: 30, plan: lead.plan || '',
    });
    const [saving, setSaving] = useState(false);
    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const toggleStage = (stage) => setForm((f) => ({
        ...f, stages: f.stages.includes(stage) ? f.stages.filter((s) => s !== stage) : [...f.stages, stage],
    }));

    if (lead.kind === 'upgrade') {
        return (
            <Link to={`/dashboard/schools/${lead.school}`} className="flex items-center gap-2 rounded-xl bg-violet-50 text-violet-800 p-4 text-sm font-bold">
                <Building2 className="w-5 h-5" /> ترقية «{lead.school_display}» إلى {lead.plan_name || 'باقة المؤسسات'}: غيّر الباقة من صفحة الاشتراك ←
            </Link>
        );
    }
    if (lead.school) {
        return (
            <Link to={`/dashboard/schools/${lead.school}`} className="flex items-center gap-2 rounded-xl bg-primary-50 text-primary-800 p-4 text-sm font-bold">
                <Building2 className="w-5 h-5" /> أُنشئت مدرسة لهذا الطلب: {lead.school_display} ← الاشتراك
            </Link>
        );
    }
    if (lead.kind === 'question' && !lead.school_name) return null;
    if (!open) {
        return (
            <button onClick={() => setOpen(true)} className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-primary-200 text-primary-700 p-3 text-sm font-bold hover:bg-primary-50">
                <Building2 className="w-5 h-5" /> إنشاء المدرسة وبدء التجربة
            </button>
        );
    }

    const save = async (e) => {
        e.preventDefault();
        if (!form.stages.length) { notify('error', 'اختر مرحلة واحدة على الأقل'); return; }
        setSaving(true);
        try {
            const updated = await api.convertPlatformRequest(lead.id, {
                ...form, trial_days: Number(form.trial_days), plan: form.plan ? Number(form.plan) : undefined,
            });
            onSaved(updated);
            notify('success', owner
                ? `أُنشئت «${updated.school_display}» وأُضيفت إلى حساب ${owner.username}.`
                : `أُنشئت «${updated.school_display}» وبدأت تجربتها. وصل إلى بريد المدير اسم الدخول ورابط اختيار كلمة المرور.`);
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء المدرسة'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <form onSubmit={save} className="rounded-xl ring-1 ring-primary-200 bg-primary-50/40 p-4 space-y-3">
            <h3 className="font-bold text-gray-800">إنشاء «{lead.school_name}» وبدء التجربة</h3>
            <div className="grid sm:grid-cols-2 gap-3">
                <label className="text-xs text-gray-600">المعرّف (بالإنجليزية)
                    <input className={`${smallInputClass} mt-1`} dir="ltr" value={form.slug} onChange={set('slug')} placeholder="nilain-school" required />
                </label>
                <label className="text-xs text-gray-600">الباقة
                    <select className={`${smallInputClass} mt-1`} value={form.plan} onChange={set('plan')}>
                        <option value="">الافتراضية</option>
                        {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                </label>
                {owner ? (
                    <p className="sm:col-span-2 text-sm rounded-lg bg-white ring-1 ring-primary-100 p-3 text-primary-800">
                        طلب من مالك حالي: <b dir="ltr">@{owner.username}</b> (مدرسة {owner.school}). ستُضاف المدرسة إلى حسابه نفسه
                        ويتنقّل إليها من أعلى لوحته؛ لا حاجة لحساب مدير جديد.
                        {!owner.multi_school && <span className="block mt-1 text-red-600">باقته الحالية ليست Enterprise: رقِّ باقة مدرسته الأولى قبل الإنشاء.</span>}
                    </p>
                ) : <>
                <label className="text-xs text-gray-600">اسم دخول مدير المدرسة
                    <input className={`${smallInputClass} mt-1`} dir="ltr" value={form.admin_username} onChange={set('admin_username')} required autoComplete="off" />
                </label>
                <label className="text-xs text-gray-600">بريد مدير المدرسة
                    <input type="email" className={`${smallInputClass} mt-1`} dir="ltr" value={form.admin_email} onChange={set('admin_email')} required autoComplete="off" />
                </label>
                </>}
                <label className="text-xs text-gray-600">أيام التجربة
                    <input className={`${smallInputClass} mt-1`} type="number" min="0" max="365" value={form.trial_days} onChange={set('trial_days')} />
                </label>
                <div className="text-xs text-gray-600">المراحل
                    <div className="flex flex-wrap gap-3 mt-2">
                        {STAGES.map((s) => (
                            <label key={s.value} className="flex items-center gap-1.5 text-sm text-gray-700">
                                <input type="checkbox" checked={form.stages.includes(s.value)} onChange={() => toggleStage(s.value)} /> {s.label}
                            </label>
                        ))}
                    </div>
                </div>
            </div>
            {!owner && <p className="text-xs text-gray-600">يصل المدير على هذا البريد اسم الدخول ورابط يختار به كلمة المرور بنفسه. لا تراها إدارة المنصة.</p>}
            <div className="flex gap-2">
                <button disabled={saving} className="px-4 py-2 rounded-lg bg-primary-700 text-white text-sm font-bold disabled:opacity-60">
                    {saving ? 'جارٍ الإنشاء…' : 'إنشاء المدرسة'}
                </button>
                <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg bg-gray-100 text-gray-700 text-sm">إلغاء</button>
            </div>
        </form>
    );
}

function Detail({ lead, statuses, plans, onSaved, notify }) {
    const wa = whatsappLink(lead.phone);
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2">
                        <Badge className={KIND_STYLES[lead.kind]}>{lead.kind_display}</Badge>
                        <Badge className={STATUS_STYLES[lead.status]}>{lead.status_display}</Badge>
                    </div>
                    <h2 className="text-xl font-bold text-gray-800 mt-2">{lead.school_name || lead.contact_name}</h2>
                    <p className="text-xs text-gray-600 mt-1" dir="ltr">{lead.code}</p>
                </div>
                <div className="flex gap-2">
                    <a href={`tel:${lead.phone}`} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gray-100 text-gray-700 text-sm font-bold hover:bg-gray-200">
                        <Phone className="w-4 h-4" /> اتصال
                    </a>
                    {wa && (
                        <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-green-700 text-white text-sm font-bold hover:bg-green-800">
                            <MessageCircle className="w-4 h-4" /> واتساب
                        </a>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <Info label="الاسم">{lead.contact_name}{lead.role && ` · ${lead.role}`}</Info>
                <Info label="الهاتف"><span dir="ltr">{lead.phone}</span></Info>
                <Info label="البريد">{lead.email && <span dir="ltr">{lead.email}</span>}</Info>
                <Info label="الولاية">{lead.city}</Info>
                <Info label="عدد الطلاب تقريباً">{lead.students_estimate}</Info>
                <Info label="الباقة">{lead.plan_name}</Info>
                <Info label="أنسب وقت">{lead.preferred_time}</Info>
                <Info label="أُرسل">{when(lead.created_at)}</Info>
            </div>

            {lead.message && (
                <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-700 leading-7 whitespace-pre-line">{lead.message}</div>
            )}

            <ConvertForm key={`c-${lead.id}`} lead={lead} plans={plans} onSaved={onSaved} notify={notify} />
            <ProgressForm lead={lead} statuses={statuses} onSaved={onSaved} notify={notify} />

            <div>
                <h3 className="font-bold text-gray-800 mb-3">السجل</h3>
                <ol className="space-y-3">
                    {[...lead.updates].reverse().map((u) => (
                        <li key={u.id} className="flex gap-3 text-sm">
                            <Badge className={STATUS_STYLES[u.status]}>{u.status_display}</Badge>
                            <div className="flex-1">
                                {u.note && <p className="text-gray-700">{u.note}</p>}
                                <p className="text-xs text-gray-600">{when(u.created_at)}{u.user_name && ` · ${u.user_name}`}</p>
                            </div>
                        </li>
                    ))}
                </ol>
            </div>
        </div>
    );
}

export default function PlatformRequests() {
    const { isPlatformAdmin } = useAuth();
    const [filter, setFilter] = useState({ status: 'open', kind: '', q: '' });
    const [data, setData] = useState(null);
    const [plans, setPlans] = useState([]);
    const [selectedId, setSelectedId] = useState(null);
    const [toast, setToast] = useState(null);
    const [failed, setFailed] = useState(false);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    const load = useCallback(() => api.getPlatformRequests(filter)
        .then((res) => {
            setFailed(false);
            setData(res);
            setSelectedId((id) => (id && res.results.some((r) => r.id === id) ? id : res.results[0]?.id ?? null));
        })
        .catch(() => { setData(null); setFailed(true); }), [filter]);

    useEffect(() => {
        if (!isPlatformAdmin) return undefined;
        const t = setTimeout(load, filter.q ? 300 : 0);
        return () => clearTimeout(t);
    }, [isPlatformAdmin, load, filter.q]);
    useEffect(() => { if (isPlatformAdmin) api.getPlans().then((p) => setPlans(p.filter((x) => x.is_active))).catch(() => {}); }, [isPlatformAdmin]);

    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;

    const onSaved = (updated) => setData((d) => ({
        ...d,
        results: d.results.map((r) => (r.id === updated.id ? updated : r)),
    }));

    const selected = data?.results.find((r) => r.id === selectedId);
    const counts = data?.counts || {};
    const openCount = ['new', 'contacted', 'scheduled', 'trial'].reduce((n, k) => n + (counts[k] || 0), 0);
    const tabs = [
        { value: 'open', label: 'المفتوحة', count: openCount },
        ...(data?.statuses || []).map((s) => ({ ...s, count: counts[s.value] || 0 })),
        { value: '', label: 'الكل' },
    ];

    return (
        <div className="space-y-6">
            {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}

            <div>
                <h1 className="text-2xl font-bold text-gray-800">طلبات العملاء</h1>
                <p className="text-gray-600 mt-1">طلبات التجربة والعروض والاستفسارات من موقع المنصة. كل تحديث بملاحظة يظهر للعميل في صفحة التتبع.</p>
            </div>

            <div className="flex flex-wrap gap-2">
                {tabs.map((t) => (
                    <button key={t.value || 'all'} onClick={() => setFilter((f) => ({ ...f, status: t.value }))}
                        className={`px-3 py-1.5 rounded-lg text-sm font-medium ${filter.status === t.value ? 'bg-primary-700 text-white' : 'bg-white text-gray-600 shadow-sm hover:bg-gray-50'}`}>
                        {t.label}{t.count !== undefined && <span className="opacity-70"> ({t.count})</span>}
                    </button>
                ))}
            </div>

            <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6 items-start">
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-hidden">
                    <div className="p-3 border-b border-gray-100 flex gap-2">
                        <div className="relative flex-1">
                            <Search className="w-4 h-4 text-gray-600 absolute right-3 top-1/2 -translate-y-1/2" />
                            <input className={`${smallInputClass} pr-9 placeholder:text-gray-600`} aria-label="بحث في الطلبات" placeholder="بحث بالاسم أو الهاتف أو الرقم" value={filter.q}
                                onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))} />
                        </div>
                        <select aria-label="نوع الطلب" className={`${smallInputClass} !w-auto shrink-0`} value={filter.kind} onChange={(e) => setFilter((f) => ({ ...f, kind: e.target.value }))}>
                            <option value="">كل الأنواع</option>
                            {Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                    </div>
                    {failed ? <div className="px-4"><LoadError message="تعذر تحميل الطلبات" onRetry={() => { setFailed(false); load(); }} /></div> : !data ? (
                        <div className="flex justify-center p-10"><Loader2 className="w-6 h-6 animate-spin text-primary-700" /></div>
                    ) : data.results.length === 0 ? (
                        <div className="text-center text-gray-600 p-10">
                            <Inbox className="w-10 h-10 mx-auto mb-2" />
                            لا توجد طلبات هنا
                        </div>
                    ) : (
                        <ul className="divide-y divide-gray-50 max-h-[70vh] overflow-y-auto">
                            {data.results.map((r) => (
                                <li key={r.id}>
                                    <button onClick={() => setSelectedId(r.id)}
                                        className={`w-full text-right p-4 hover:bg-gray-50 transition-colors ${r.id === selectedId ? 'bg-primary-50' : ''}`} aria-current={r.id === selectedId ? 'true' : undefined}>
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-gray-800 truncate">{r.school_name || r.contact_name}</span>
                                            <Badge className={STATUS_STYLES[r.status]}>{r.status_display}</Badge>
                                        </div>
                                        <div className="flex items-center gap-2 mt-1.5 text-xs text-gray-600">
                                            <Badge className={KIND_STYLES[r.kind]}>{r.kind_display}</Badge>
                                            <span>{r.city}</span>
                                            <span className="mr-auto">{when(r.created_at)}</span>
                                        </div>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                {selected ? (
                    <Detail lead={selected} statuses={data.statuses} plans={plans} onSaved={onSaved} notify={notify} />
                ) : data && data.results.length > 0 ? null : (
                    <div className="hidden lg:block bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-10 text-center text-gray-600">
                        تصل الطلبات من صفحات «احجز تجربة» و«تواصل معنا» في موقع المنصة.
                    </div>
                )}
            </div>
        </div>
    );
}
