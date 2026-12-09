import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
import api from '../../api';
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
    name: '', slug: '', phone: '', address: '', stages: ['primary'], admin_username: '', admin_password: '', admin_email: '',
    plan: '', trial_days: 30,
});

/** Platform administration: add schools, give each its first admin, deactivate. */
function Schools() {
    const { isPlatformAdmin, user, switchSchool } = useAuth();
    const [schools, setSchools] = useState([]);
    const [plans, setPlans] = useState([]);
    const [form, setForm] = useState(emptyForm());
    const [saving, setSaving] = useState(false);
    const [toast, setToast] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    const load = () => api.getSchools().then(setSchools).catch(() => notify('error', 'تعذر تحميل المدارس'));
    useEffect(() => {
        if (!isPlatformAdmin) return;
        load();
        api.getPlans().then((list) => setPlans(list.filter((p) => p.is_active))).catch(() => {});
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
        <div className="space-y-6 animate-fadeIn">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div>
                <h1 className="text-2xl font-bold text-gray-800">المدارس</h1>
                <p className="text-gray-500">
                    كل مدرسة منفصلة ببياناتها وموظفيها. موظفو المدرسة لا يرون إلا مدرستهم؛ وأنت تتنقل بينها من القائمة الجانبية.
                </p>
            </div>

            <div className="bg-white rounded-2xl shadow-lg p-6">
                <div className="divide-y divide-gray-100">
                    {schools.map((s) => (
                        <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${s.is_active ? 'bg-primary-50 text-primary-600' : 'bg-gray-100 text-gray-400'}`}>
                                    <Building2 className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className={`font-bold ${s.is_active ? 'text-gray-800' : 'text-gray-400'}`}>
                                        {s.name}
                                        {user.school?.id === s.id && <span className="mr-2 px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-normal">الحالية</span>}
                                        {!s.is_active && <span className="mr-2 text-xs font-normal">(موقوفة)</span>}
                                    </p>
                                    <p className="text-xs text-gray-500">
                                        <span className="font-mono">{s.slug}</span> · {s.students_count} طالب · {s.staff_count} موظف · منذ {formatDate(s.created_at)}
                                    </p>
                                    {s.subscription && (
                                        <p className="text-xs text-gray-500 mt-1 flex items-center gap-2">
                                            <StatusBadge status={s.subscription.status} label={s.subscription.status_display} />
                                            {s.subscription.plan.name}
                                            {!s.subscription.complimentary && <span>· حتى {formatDate(s.subscription.period_end)}</span>}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Link to={`/dashboard/schools/${s.id}`} className="px-3 py-1.5 rounded-lg bg-primary-600 text-white text-sm">الاشتراك</Link>
                                {s.is_active && user.school?.id !== s.id && (
                                    <button onClick={() => switchSchool(s.id)} className="px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 text-sm">فتح</button>
                                )}
                                <button onClick={() => rename(s)} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm">تعديل الاسم</button>
                                <button onClick={() => toggleActive(s)} className={`px-3 py-1.5 rounded-lg text-sm ${s.is_active ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-700'}`}>
                                    {s.is_active ? 'إيقاف' : 'تفعيل'}
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <form onSubmit={create} className="bg-white rounded-2xl shadow-lg p-6 space-y-4">
                <h2 className="font-bold text-gray-800">إضافة مدرسة</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <label className="text-sm text-gray-600 sm:col-span-2">اسم المدرسة
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مدرسة النيل الخاصة" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">رمز قصير (إنجليزي)
                        <input required pattern="[a-z0-9-]+" title="حروف إنجليزية صغيرة وأرقام وشرطة" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} placeholder="nile" className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">الهاتف
                        <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={smallInputClass} dir="ltr" />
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
                    <p className="sm:col-span-2 text-sm text-gray-600">حساب مدير المدرسة الأول (يضيف بقية الموظفين بنفسه):</p>
                    <label className="text-sm text-gray-600">اسم الدخول
                        <input value={form.admin_username} onChange={(e) => setForm({ ...form, admin_username: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                    </label>
                    <label className="text-sm text-gray-600">البريد الإلكتروني (لاستعادة كلمة المرور)
                        <input type="email" value={form.admin_email} onChange={(e) => setForm({ ...form, admin_email: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                    </label>
                    <label className="text-sm text-gray-600">كلمة المرور
                        <input type="password" minLength={8} required={!!form.admin_username} value={form.admin_password} onChange={(e) => setForm({ ...form, admin_password: e.target.value })} className={smallInputClass} autoComplete="new-password" />
                    </label>
                </div>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl gradient-primary text-white font-medium disabled:opacity-50">
                    <Plus className="w-4 h-4" /> {saving ? 'جاري الإنشاء...' : 'إنشاء المدرسة'}
                </button>
            </form>
        </div>
    );
}

export default Schools;
