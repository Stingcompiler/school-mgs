import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, KeyRound } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate, formatMoney, smallInputClass } from '../../lib/format';
import { Events, StatusBadge, Usage } from './Platform';
import ExtendForm from './subscription/ExtendForm';
import LoadError from '../../components/common/LoadError';

const METHODS = [
    { value: 'bank', label: 'تحويل بنكي' },
    { value: 'cash', label: 'نقداً' },
    { value: 'other', label: 'أخرى' },
];

/** One school's subscription: plan, payments, extensions and history. */
function SchoolSubscription() {
    const { id } = useParams();
    const { isPlatformAdmin } = useAuth();
    const [school, setSchool] = useState(null);
    const [sub, setSub] = useState(null);
    const [plans, setPlans] = useState([]);
    const [pay, setPay] = useState({ plan: '', months: 1, amount: '', method: 'bank', reference: '' });
    const [busy, setBusy] = useState(false);
    const [toast, setToast] = useState(null);
    const [loadError, setLoadError] = useState('');

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    const load = () => Promise.all([api.getSchool(id), api.getSubscription(id), api.getPlans()])
        .then(([s, subscription, planList]) => {
            setSchool(s);
            setSub(subscription);
            setPlans(planList);
            setPay((p) => ({ ...p, plan: p.plan || subscription.plan.id }));
            setLoadError('');
        })
        .catch((err) => {
            const message = errorText(err, 'تعذر تحميل الاشتراك');
            // Before the first load there is nothing to show: replace the page with a retry.
            if (sub) notify('error', message); else setLoadError(message);
        });

    useEffect(() => { if (isPlatformAdmin) load(); }, [id, isPlatformAdmin]);

    // Suggest the amount from the chosen plan's price.
    const selectedPlan = plans.find((p) => String(p.id) === String(pay.plan));
    useEffect(() => {
        if (selectedPlan && Number(selectedPlan.monthly_price)) {
            setPay((p) => ({ ...p, amount: (Number(selectedPlan.monthly_price) * Number(p.months || 0)).toFixed(2) }));
        }
    }, [pay.plan, pay.months, plans.length]);

    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;
    if (loadError && !sub) return <LoadError message={loadError} onRetry={load} />;
    if (!sub || !school) return <div className="p-10 text-center text-gray-600">جارٍ التحميل…</div>;

    // True when it worked, so a form can close.
    const run = async (fn, success) => {
        setBusy(true);
        try {
            await fn();
            notify('success', success);
            await load();
            return true;
        } catch (err) {
            notify('error', errorText(err, 'تعذر تنفيذ العملية'));
            return false;
        } finally {
            setBusy(false);
        }
    };

    const recordPayment = (e) => {
        e.preventDefault();
        if (!window.confirm(`تسجيل دفعة ${formatMoney(pay.amount)} عن ${pay.months} شهر لـ«${school.name}»؟`)) return;
        run(() => api.recordSubscriptionPayment(id, { ...pay, months: Number(pay.months) }), 'تم تسجيل الدفعة وتمديد الاشتراك');
    };

    const voidPayment = (payment) => {
        const reason = window.prompt('سبب إلغاء الدفعة (يعود تاريخ الانتهاء كما كان قبلها):');
        if (!reason?.trim()) return;
        run(() => api.voidSubscriptionPayment(id, payment.id, reason), 'تم إلغاء الدفعة');
    };

    const extend = (days, reason) => run(() => api.extendSubscription(id, days, reason), `تم التمديد ${days} يوماً`);

    const changePlan = (planId) => {
        if (String(planId) === String(sub.plan.id)) return;
        run(() => api.updateSubscription(id, { plan: Number(planId) }), 'تم تغيير الباقة');
    };

    const toggleComplimentary = () => {
        const message = sub.complimentary
            ? 'إلغاء المجانية؟ سيخضع الاشتراك لتاريخ الانتهاء من جديد.'
            : 'جعل هذه المدرسة مجانية؟ لن ينتهي اشتراكها ولن تُطبق عليها حدود الباقة.';
        if (window.confirm(message)) run(() => api.updateSubscription(id, { complimentary: !sub.complimentary }), 'تم الحفظ');
    };

    const togglePortalAddon = () => run(() => api.updateSubscription(id, { portal_addon: !sub.portal.addon }),
        sub.portal.addon ? 'أُلغيت إضافة بوابة أولياء الأمور' : 'فُعّلت إضافة بوابة أولياء الأمور');
    const togglePageAddon = () => run(() => api.updateSubscription(id, { page_addon: !sub.page.addon }),
        sub.page.addon ? 'أُلغيت إضافة الصفحة التعريفية' : 'فُعّلت إضافة الصفحة التعريفية');

    const latestActive = sub.payments.find((p) => !p.voided_at);

    return (
        <div className="space-y-6">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <Link to="/dashboard/schools" className="text-sm text-primary-700 inline-flex items-center gap-1">
                        <ArrowRight className="w-4 h-4" /> المدارس
                    </Link>
                    <h1 className="text-2xl font-bold text-gray-800">{school.name}</h1>
                    <p className="text-gray-600 text-sm">
                        <span className="font-mono">{school.slug}</span>
                        {!school.is_active && <span className="text-red-600"> · موقوفة</span>}
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 space-y-2">
                    <p className="text-xs text-gray-600">الحالة</p>
                    <div className="flex items-center gap-2">
                        <StatusBadge status={sub.status} label={sub.status_display} />
                    </div>
                    {!sub.complimentary && (
                        <p className="text-sm text-gray-700">
                            {sub.is_trial ? 'تنتهي التجربة' : 'مدفوع حتى'} {formatDate(sub.period_end)}
                            {sub.days_left >= 0 ? ` (بعد ${sub.days_left} يوم)` : ` (منذ ${-sub.days_left} يوم)`}
                        </p>
                    )}
                    {sub.status === 'grace' && <p className="text-xs text-amber-700">فترة السماح حتى {formatDate(sub.grace_ends)}</p>}
                    <div className="flex flex-wrap gap-2 pt-2">
                        <ExtendForm busy={busy} onExtend={extend} />
                        <button disabled={busy} onClick={toggleComplimentary} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm">
                            {sub.complimentary ? 'إلغاء المجانية' : 'جعلها مجانية'}
                        </button>
                    </div>
                </div>
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 space-y-2">
                    <p className="text-xs text-gray-600">الباقة</p>
                    <select value={sub.plan.id} disabled={busy} onChange={(e) => changePlan(e.target.value)} className={smallInputClass}>
                        {plans.filter((p) => p.is_active || p.id === sub.plan.id).map((p) => (
                            <option key={p.id} value={p.id}>{p.name} — {Number(p.monthly_price) ? formatMoney(p.monthly_price) : 'بلا سعر'} شهرياً</option>
                        ))}
                    </select>
                    <p className="text-xs text-gray-600">تغيير الباقة لا يغيّر تاريخ الانتهاء؛ يطبَّق السعر الجديد في الدفعة القادمة.</p>
                </div>
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 space-y-3">
                    <p className="text-xs text-gray-600">الاستخدام</p>
                    <div className="flex justify-between text-sm"><span>طلاب العام الحالي</span><Usage used={sub.usage.students} limit={sub.complimentary ? null : sub.plan.max_students} /></div>
                    <div className="flex justify-between text-sm"><span>حسابات الموظفين</span><Usage used={sub.usage.staff} limit={sub.complimentary ? null : sub.plan.max_staff} /></div>
                    <div className="border-t border-gray-100 pt-3">
                        <div className="flex justify-between items-center text-sm">
                            <span>الصفحة التعريفية</span>
                            <span className={sub.page.enabled ? 'text-primary-700 font-bold' : 'text-gray-600'}>
                                {sub.page.source === 'plan' ? 'مضمّنة في الباقة' : sub.page.source === 'complimentary' ? 'مفعّلة (مجانية)' : sub.page.source === 'addon' ? 'مفعّلة كإضافة' : 'غير مفعّلة'}
                            </span>
                        </div>
                        {!sub.page.included && !sub.complimentary && (
                            <button disabled={busy} onClick={togglePageAddon} className="mt-2 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm">
                                {sub.page.addon ? 'إلغاء الإضافة' : 'تفعيل الصفحة كإضافة'}
                            </button>
                        )}
                    </div>
                    {sub.portal && (
                        <div className="border-t border-gray-100 pt-3">
                            <div className="flex justify-between items-center text-sm">
                                <span>بوابة أولياء الأمور</span>
                                <span className={sub.portal.enabled ? 'text-primary-700 font-bold' : 'text-gray-600'}>
                                    {sub.portal.source === 'plan' ? 'مضمّنة في الباقة' : sub.portal.source === 'complimentary' ? 'مفعّلة (مجانية)' : sub.portal.source === 'addon' ? 'مفعّلة كإضافة' : 'غير مفعّلة'}
                                </span>
                            </div>
                            {!sub.portal.included && !sub.complimentary && (
                                <button disabled={busy} onClick={togglePortalAddon} className="mt-2 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm">
                                    {sub.portal.addon ? 'إلغاء الإضافة' : 'تفعيل البوابة كإضافة'}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            <form onSubmit={recordPayment} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 space-y-3">
                <h2 className="font-bold text-gray-800">تسجيل دفعة</h2>
                <p className="text-xs text-gray-600">
                    إن كان الاشتراك سارياً تبدأ المدة من نهايته، وإلا تبدأ من اليوم.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <label className="text-sm text-gray-600">الباقة
                        <select value={pay.plan} onChange={(e) => setPay({ ...pay, plan: e.target.value })} className={smallInputClass}>
                            {plans.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">عدد الأشهر
                        <input type="number" min="1" max="36" required value={pay.months} onChange={(e) => setPay({ ...pay, months: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">المبلغ
                        <input type="number" min="0.01" step="0.01" required value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">طريقة الدفع
                        <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })} className={smallInputClass}>
                            {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">رقم العملية / المرجع
                        <input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                </div>
                <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-primary-700 text-white disabled:opacity-50">تسجيل الدفعة</button>
            </form>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-x-auto">
                <h2 className="font-bold text-gray-800 p-4 pb-0">المدفوعات</h2>
                {sub.payments.length === 0 ? (
                    <p className="p-4 text-sm text-gray-600">لا توجد مدفوعات بعد.</p>
                ) : (
                    <table className="w-full text-sm mt-2">
                        <thead className="bg-gray-50 text-gray-600">
                            <tr>
                                <th className="text-right p-3">التاريخ</th>
                                <th className="text-right p-3">المبلغ</th>
                                <th className="text-right p-3">الباقة / المدة</th>
                                <th className="text-right p-3">الفترة</th>
                                <th className="text-right p-3">الطريقة</th>
                                <th className="text-right p-3">سجّلها</th>
                                <th className="p-3"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {sub.payments.map((p) => (
                                <tr key={p.id} className={p.voided_at ? 'text-gray-600 line-through' : ''}>
                                    <td className="p-3">{formatDate(p.paid_at)}</td>
                                    <td className="p-3 font-medium">{formatMoney(p.amount)}</td>
                                    <td className="p-3">{p.plan_name} · {p.months} شهر</td>
                                    <td className="p-3 whitespace-nowrap">{formatDate(p.period_start)} ← {formatDate(p.period_end)}</td>
                                    <td className="p-3">{p.method_display}{p.reference && <span className="font-mono text-xs"> {p.reference}</span>}</td>
                                    <td className="p-3">{p.recorded_by_name}</td>
                                    <td className="p-3 no-underline">
                                        {p.voided_at
                                            ? <span className="text-xs no-underline" title={p.void_reason}>ملغاة</span>
                                            : p.id === latestActive?.id && (
                                                <button disabled={busy} onClick={() => voidPayment(p)} className="px-3 py-1 rounded-lg bg-red-50 text-red-600 text-xs">إلغاء</button>
                                            )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            <AdminAccess schoolId={school.id} notify={notify} onSent={load} />

            <div>
                <h2 className="font-bold text-gray-800 mb-2">السجل</h2>
                <Events events={sub.events} />
            </div>
        </div>
    );
}

/**
 * A school admin who can't sign in: send a single-use link to set a new
 * password, to the account's own email only. The operator never sees the
 * link. The school's admins are told it was sent.
 */
function AdminAccess({ schoolId, notify, onSent }) {
    const [admins, setAdmins] = useState(null);
    const [busy, setBusy] = useState(false);
    const [form, setForm] = useState({ username: '', email: '', first_name: '' });
    const loadAdmins = () => api.getSchoolAdmins(schoolId).then(setAdmins).catch(() => setAdmins([]));
    useEffect(() => { loadAdmins(); }, [schoolId]);

    const create = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
            const res = await api.createSchoolAdmin(schoolId, form);
            notify('success', 'أُنشئ الحساب وأُرسل رابط اختيار كلمة المرور إلى بريده');
            setForm({ username: '', email: '', first_name: '' });
            await loadAdmins();
            onSent();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الحساب'));
        } finally {
            setBusy(false);
        }
    };

    const send = async (admin) => {
        if (!window.confirm(`إرسال رابط تعيين كلمة مرور جديدة للحساب ${admin.username}؟\nسيُرسل إلى بريد الحساب.\nسيظهر لمديري المدرسة أن المنصة أرسلت الرابط.`)) return;
        setBusy(true);
        try {
            const res = await api.sendAdminResetLink(schoolId, admin.id);
            notify('success', `أُرسل الرابط إلى بريد الحساب (صالح ${res.minutes} دقيقة)`);
            onSent();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الرابط'));
        } finally {
            setBusy(false);
        }
    };

    if (admins === null) return null;
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            <h2 className="flex items-center gap-2 font-bold text-gray-800"><KeyRound className="w-5 h-5 text-primary-600" /> حسابات مديري المدرسة</h2>
            <p className="text-sm text-gray-600 mt-1 mb-4">
                إن تعذّر على المدير الدخول، أرسل له رابطاً لمرة واحدة يعيّن به كلمة مرور جديدة. لا تظهر هنا بيانات المدرسة.
            </p>
            {!admins.some((a) => a.is_active) && (
                <form onSubmit={create} className="mb-4 p-4 rounded-xl bg-gray-50 space-y-3">
                    <p className="text-sm text-gray-700">
                        لا يوجد مدير نشط لهذه المدرسة. أنشئ حساب المدير الأول؛ يختار المدير كلمة المرور بنفسه من رابط
                        يصل إلى بريده. بعدها يضيف هو بقية الموظفين من داخل المدرسة.
                    </p>
                    <div className="grid sm:grid-cols-3 gap-3">
                        <label className="text-sm text-gray-600">اسم الدخول
                            <input required dir="ltr" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })}
                                className={`${smallInputClass} mt-1 w-full`} autoComplete="off" />
                        </label>
                        <label className="text-sm text-gray-600">البريد الإلكتروني
                            <input required type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                                className={`${smallInputClass} mt-1 w-full`} autoComplete="off" />
                        </label>
                        <label className="text-sm text-gray-600">اسم المدير
                            <input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                                className={`${smallInputClass} mt-1 w-full`} autoComplete="off" />
                        </label>
                    </div>
                    <button type="submit" disabled={busy}
                        className="px-4 py-2 rounded-xl bg-primary-600 text-white text-sm font-medium disabled:opacity-50">
                        إنشاء حساب المدير
                    </button>
                </form>
            )}
            {admins.length === 0 ? null : (
                <ul className="divide-y divide-gray-100">
                    {admins.map((a) => (
                        <li key={a.id} className="py-3 flex flex-wrap items-center gap-3">
                            <span className="flex-1 min-w-40">
                                <span className="font-medium text-gray-800" dir="ltr">{a.username}</span>
                                <span className="block text-xs text-gray-600">
                                    {a.has_email ? 'له بريد' : 'بلا بريد'} · {a.last_login ? `آخر دخول ${formatDate(a.last_login)}` : 'لم يدخل بعد'}
                                    {!a.is_active && ' · موقوف'}
                                </span>
                            </span>
                            {a.is_active && a.has_email && (
                                <button type="button" onClick={() => send(a)} disabled={busy}
                                    className="px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 text-sm font-medium disabled:opacity-50">
                                    إرسال رابط كلمة مرور جديدة
                                </button>
                            )}
                            {a.is_active && !a.has_email && (
                                <span className="text-xs text-gray-600">يضيف مدير آخر بريداً لهذا الحساب أولاً</span>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export default SchoolSubscription;
