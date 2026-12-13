import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate, smallInputClass } from '../../lib/format';
import { StatusBadge } from './Platform';

const STAGES = [
    { value: 'kg', label: 'رياض الأطفال' },
    { value: 'primary', label: 'الابتدائي' },
    { value: 'intermediate', label: 'المتوسط' },
    { value: 'secondary', label: 'الثانوي' },
];

const emptyForm = () => ({
    name: '', slug: '', phone: '', address: '', stages: ['primary'], owner: '', admin_username: '', admin_password: '', admin_email: '',
    plan: '', trial_days: 30,
});

/** Platform administration: add schools, give each its first admin, deactivate. */
function Schools() {
    const { isPlatformAdmin } = useAuth();
    const [schools, setSchools] = useState(null);
    const [failed, setFailed] = useState(null);
    const [plans, setPlans] = useState([]);
    const [owners, setOwners] = useState([]);
    const [optionsFailed, setOptionsFailed] = useState(null);
    const [form, setForm] = useState(emptyForm());
    const [saving, setSaving] = useState(false);
    const [toast, setToast] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    // Once the list is on screen, a failed refresh after an action only warns; the list stays.
    const load = () => api.getSchools().then(setSchools).catch((err) => {
        const message = errorText(err, 'تعذر تحميل المدارس');
        if (schools) notify('error', message);
        else setFailed(message);
    });
    const retry = () => { setFailed(null); load(); };
    // Without plans and owners the form would offer no choices, as if none existed.
    const loadOptions = () => {
        setOptionsFailed(null);
        Promise.all([api.getPlans(), api.getOwners()])
            .then(([planList, ownerList]) => {
                setPlans(planList.filter((p) => p.is_active));
                setOwners(ownerList.filter((o) => o.is_active));
            })
            .catch((err) => setOptionsFailed(errorText(err, 'تعذر تحميل الباقات وحسابات الملاك')));
    };
    useEffect(() => {
        if (!isPlatformAdmin) return;
        load();
        loadOptions();
    }, [isPlatformAdmin]);

    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;

    const toggleStage = (stage) => setForm((f) => ({
        ...f,
        stages: f.stages.includes(stage) ? f.stages.filter((s) => s !== stage) : [...f.stages, stage],
    }));

    const create = async (e) => {
        e.preventDefault();
        if (!form.stages.length) {
            notify('error', 'اختر مرحلة واحدة على الأقل');
            return;
        }
        setSaving(true);
        try {
            const payload = { ...form, trial_days: Number(form.trial_days) };
            if (!payload.plan) delete payload.plan;
            if (payload.owner) {  // an existing owner runs it too: no new admin account
                payload.owner = Number(payload.owner);
                payload.admin_username = '';
                payload.admin_password = '';
                payload.admin_email = '';
            } else delete payload.owner;
            const school = await api.saveSchool(payload);
            notify('success', `أُنشئت «${school.name}» بصفوفها وموادها وفترة تجريبية ${payload.trial_days} يوماً`);
            setForm(emptyForm());
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء المدرسة'));
        } finally {
            setSaving(false);
        }
    };

    const rename = async (school) => {
        const name = window.prompt('اسم المدرسة (يظهر في الإيصالات والكشوف):', school.name);
        if (!name?.trim() || name === school.name) return;
        try {
            await api.saveSchool({ id: school.id, name: name.trim() });
            notify('success', 'تم تغيير الاسم');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    const toggleActive = async (school) => {
        const message = school.is_active
            ? `إيقاف «${school.name}»؟ لن يتمكن موظفوها من الدخول، وتبقى بياناتها محفوظة.`
            : `إعادة تفعيل «${school.name}»؟`;
        if (!window.confirm(message)) return;
        try {
            await api.saveSchool({ id: school.id, is_active: !school.is_active });
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    return (
        <div className="space-y-6">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div>
                <h1 className="text-2xl font-bold text-gray-800">المدارس</h1>
                <p className="text-gray-600">
                    كل مدرسة منفصلة ببياناتها وموظفيها. هنا الاشتراك والأعداد فقط؛ بيانات الطلاب والرسوم والرسائل تخص المدرسة ولا تُفتح من المنصة.
                </p>
            </div>

            {schools === null && failed ? <LoadError message={failed} onRetry={retry} /> : schools === null ? (
                <div className="p-10 text-center text-gray-600">جاري التحميل...</div>
            ) : (
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                <div className="divide-y divide-gray-100">
                    {schools.map((s) => (
                        <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${s.is_active ? 'bg-primary-50 text-primary-600' : 'bg-gray-100 text-gray-600'}`}>
                                    <Building2 className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className={`font-bold ${s.is_active ? 'text-gray-800' : 'text-gray-600'}`}>
                                        {s.name}
                                        {!s.is_active && <span className="mr-2 text-xs font-normal">(موقوفة)</span>}
                                    </p>
                                    <p className="text-xs text-gray-600">
                                        <span className="font-mono">{s.slug}</span> · {s.students_count} طالب · {s.staff_count} موظف · منذ {formatDate(s.created_at)}
                                    </p>
                                    {s.subscription && (
                                        <p className="text-xs text-gray-600 mt-1 flex items-center gap-2">
                                            <StatusBadge status={s.subscription.status} label={s.subscription.status_display} />
                                            {s.subscription.plan.name}
                                            {!s.subscription.complimentary && <span>· حتى {formatDate(s.subscription.period_end)}</span>}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Link to={`/dashboard/schools/${s.id}`} className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-sm">الاشتراك</Link>
                                <button onClick={() => rename(s)} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm">تعديل الاسم</button>
                                <button onClick={() => toggleActive(s)} className={`px-3 py-1.5 rounded-lg text-sm ${s.is_active ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-700'}`}>
                                    {s.is_active ? 'إيقاف' : 'تفعيل'}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
            )}

            {optionsFailed ? <LoadError message={optionsFailed} onRetry={loadOptions} /> : (
            <form onSubmit={create} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 space-y-4">
                <h2 className="font-bold text-gray-800">إضافة مدرسة</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <label className="text-sm text-gray-600 sm:col-span-2">اسم المدرسة
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مدرسة النيل الخاصة" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">رمز قصير (إنجليزي)
                        <input required pattern="[a-z0-9-]+" title="حروف إنجليزية صغيرة وأرقام وشرطة" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} placeholder="nile" className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">الهاتف
                        <input value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                </div>
                <div>
                    <p className="text-sm text-gray-600 mb-2">المراحل التي تدرّسها (تُفعَّل صفوفها، ويمكن تعديلها لاحقاً من الإعدادات):</p>
                    <div className="flex flex-wrap gap-4">
                        {STAGES.map((stage) => (
                            <label key={stage.value} className="flex items-center gap-2 text-sm text-gray-700">
                                <input type="checkbox" checked={form.stages.includes(stage.value)} onChange={() => toggleStage(stage.value)} />
                                {stage.label}
                            </label>
                        ))}
                    </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-sm text-gray-600">الباقة
                        <select value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} className={smallInputClass}>
                            <option value="">{plans[0] ? `${plans[0].name} (الافتراضية)` : '—'}</option>
                            {plans.slice(1).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">أيام الفترة التجريبية
                        <input type="number" min="0" max="365" required value={form.trial_days} onChange={(e) => setForm({ ...form, trial_days: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-gray-50">
                    <label className="sm:col-span-2 text-sm text-gray-600">مالك المدرسة
                        <select value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} className={smallInputClass}>
                            <option value="">مالك جديد: أنشئ حسابه أدناه</option>
                            {owners.map((o) => (
                                <option key={o.id} value={o.id} disabled={!o.multi_school}>
                                    مالك حالي: {o.name || o.username} (@{o.username}) — {o.schools.map((s) => s.name).join('، ')}{!o.multi_school && ' · ليست Enterprise'}
                                </option>
                            ))}
                        </select>
                        <span className="block text-xs text-gray-600 mt-1">
                            تُربط المدرسة بالمالك عند إنشائها فقط، ولمالك على باقة المؤسسات (Enterprise): يديرها من حسابه نفسه ويتنقّل بين مدارسه من أعلى لوحته.
                        </span>
                    </label>
                    {!form.owner && <p className="sm:col-span-2 text-sm text-gray-600">حساب مدير المدرسة الأول (يضيف بقية الموظفين بنفسه):</p>}
                    {!form.owner && <>
                    <label className="text-sm text-gray-600">اسم الدخول
                        <input value={form.admin_username} onChange={(e) => setForm({ ...form, admin_username: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                    </label>
                    <label className="text-sm text-gray-600">البريد الإلكتروني (لاستعادة كلمة المرور)
                        <input type="email" value={form.admin_email} onChange={(e) => setForm({ ...form, admin_email: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                    </label>
                    <label className="text-sm text-gray-600">كلمة المرور
                        <input type="password" minLength={8} required={!!form.admin_username} value={form.admin_password} onChange={(e) => setForm({ ...form, admin_password: e.target.value })} className={smallInputClass} autoComplete="new-password" />
                    </label>
                    </>}
                </div>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">
                    <Plus className="w-4 h-4" /> {saving ? 'جاري الإنشاء...' : 'إنشاء المدرسة'}
                </button>
            </form>
            )}
        </div>
    );
}

export default Schools;
