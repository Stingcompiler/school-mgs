import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import api, { OWNER_SCHOOL_KEY, STAGE_KEY } from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, formatMoney, smallInputClass } from '../../../lib/format';

/** Ask the platform for another school; when it is created it joins this account. */
function RequestSchool({ onDone }) {
    const [form, setForm] = useState({ school_name: '', city: '', phone: '', students_estimate: '', message: '' });
    const [state, setState] = useState(null);
    const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
    const send = async (e) => {
        e.preventDefault();
        setState('sending');
        try {
            const res = await api.requestSchool(form);
            setState({ code: res.code });
        } catch (err) {
            setState({ error: errorText(err, 'تعذر إرسال الطلب') });
        }
    };
    if (state?.code) {
        return (
            <div className="mt-4 p-4 rounded-xl bg-green-50 text-green-800 text-sm">
                وصل طلبك (رقم <b dir="ltr">{state.code}</b>). سنتواصل معك، وحين نجهّز المدرسة تُضاف إلى حسابك هذا
                وتختارها من أعلى لوحتك. <button onClick={onDone} className="underline">إغلاق</button>
            </div>
        );
    }
    return (
        <form onSubmit={send} className="mt-4 p-4 rounded-xl bg-gray-50 grid sm:grid-cols-2 gap-3">
            <p className="sm:col-span-2 text-sm text-gray-600">مدرسة أخرى تديرها من هذا الحساب نفسه، باشتراكها الخاص وفترة تجربة مجانية.</p>
            <label className="text-sm text-gray-600">اسم المدرسة
                <input required value={form.school_name} onChange={set('school_name')} className={smallInputClass} />
            </label>
            <label className="text-sm text-gray-600">المدينة
                <input value={form.city} onChange={set('city')} className={smallInputClass} />
            </label>
            <label className="text-sm text-gray-600">هاتف للتواصل
                <input required inputMode="tel" value={form.phone} onChange={set('phone')} className={smallInputClass} dir="ltr" placeholder="0912345678" />
            </label>
            <label className="text-sm text-gray-600">عدد الطلاب التقريبي
                <input type="text" inputMode="numeric" min="0" value={form.students_estimate} onChange={set('students_estimate')} className={smallInputClass} />
            </label>
            <label className="sm:col-span-2 text-sm text-gray-600">ملاحظات (المراحل، الفروع...)
                <textarea rows={2} value={form.message} onChange={set('message')} className={smallInputClass} />
            </label>
            {state?.error && <p className="sm:col-span-2 text-sm text-red-600">{state.error}</p>}
            <div className="sm:col-span-2 flex gap-2">
                <button disabled={state === 'sending'} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">
                    {state === 'sending' ? 'جاري الإرسال...' : 'إرسال الطلب'}
                </button>
                <button type="button" onClick={onDone} className="px-4 py-2 rounded-xl bg-white text-gray-600 text-sm">إلغاء</button>
            </div>
        </form>
    );
}

/** A regular plan: running several schools comes with Enterprise; ask for the upgrade. */
function RequestUpgrade({ onDone }) {
    const [form, setForm] = useState({ phone: '', message: '' });
    const [state, setState] = useState(null);
    const send = async (e) => {
        e.preventDefault();
        setState('sending');
        try {
            const res = await api.requestUpgrade(form);
            setState({ code: res.code });
        } catch (err) {
            setState({ error: errorText(err, 'تعذر إرسال الطلب') });
        }
    };
    if (state?.code) {
        return (
            <div className="mt-4 p-4 rounded-xl bg-green-50 text-green-800 text-sm">
                وصل طلب الترقية (رقم <b dir="ltr">{state.code}</b>). سنتواصل معك لإتمامها، وبعدها تطلب مدارسك الأخرى من هنا.
                {' '}<button onClick={onDone} className="underline">إغلاق</button>
            </div>
        );
    }
    return (
        <form onSubmit={send} className="mt-4 p-4 rounded-xl bg-violet-50 grid sm:grid-cols-2 gap-3">
            <p className="sm:col-span-2 text-sm text-violet-900">
                إدارة أكثر من مدرسة من حساب واحد متاحة في <b>باقة المؤسسات (Enterprise)</b>: لكل مدرسة اشتراكها وبياناتها، وتتنقّل بينها
                من أعلى لوحتك مع لوحة تجمع أرقامها. اطلب ترقية باقتك وسنتواصل معك.
            </p>
            <label className="text-sm text-gray-600">هاتف للتواصل
                <input required inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={smallInputClass} dir="ltr" placeholder="0912345678" />
            </label>
            <label className="text-sm text-gray-600">ملاحظات (عدد المدارس، الفروع...)
                <input value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={smallInputClass} />
            </label>
            {state?.error && <p className="sm:col-span-2 text-sm text-red-600">{state.error}</p>}
            <div className="sm:col-span-2 flex gap-2">
                <button disabled={state === 'sending'} className="px-4 py-2 rounded-xl bg-violet-600 text-white text-sm font-medium disabled:opacity-50">
                    {state === 'sending' ? 'جاري الإرسال...' : 'طلب الترقية'}
                </button>
                <button type="button" onClick={onDone} className="px-4 py-2 rounded-xl bg-white text-gray-600 text-sm">إلغاء</button>
            </div>
        </form>
    );
}

/** The owner's schools: each school's figures this year, side by side; and asking for another. */
export default function MySchools({ currentId, multiSchool }) {
    const [rows, setRows] = useState(null);
    const [asking, setAsking] = useState(false);
    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getMySchools().then(setRows).catch(() => setFailed(true)); };
    useEffect(load, []);
    if (failed) return <LoadError message="تعذر تحميل أرقام مدارسك" onRetry={load} />;
    if (!rows?.length) return null;
    const open = (id) => {
        localStorage.setItem(OWNER_SCHOOL_KEY, id);
        localStorage.removeItem(STAGE_KEY);
        window.location.assign('/dashboard');
    };
    const money = (v) => (v === undefined ? '—' : <span dir="ltr">{formatMoney(v)}</span>);
    const total = (k) => rows.reduce((sum, r) => sum + Number(r[k] || 0), 0);
    return (
        <div className="bg-white rounded-2xl p-4 sm:p-6 ring-1 ring-gray-200">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
                <div>
                    <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2"><Building2 className="w-5 h-5 text-primary-600" /> مدارسي</h2>
                    {rows.length > 1 && <p className="text-sm text-gray-600">اختر المدرسة التي تريد فتحها.</p>}
                </div>
                {!asking && (multiSchool ? (
                    <button onClick={() => setAsking(true)} className="px-3 py-2 rounded-xl bg-primary-50 text-primary-700 text-sm font-medium hover:bg-primary-100">
                        + طلب مدرسة أخرى
                    </button>
                ) : (
                    <button onClick={() => setAsking(true)} className="px-3 py-2 rounded-xl text-primary-700 text-sm font-medium hover:underline">
                        طلب ترقية لإدارة عدة مدارس
                    </button>
                ))}
            </div>
            {rows.length > 1 && <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="text-gray-600 border-b border-gray-100">
                            <th className="text-right font-medium py-2">المدرسة</th>
                            <th className="text-right font-medium py-2">الطلاب</th>
                            <th className="text-right font-medium py-2">المحصّل</th>
                            <th className="text-right font-medium py-2">المتبقي</th>
                            <th className="text-right font-medium py-2 hidden md:table-cell">مصروفات الشهر</th>
                            <th className="text-right font-medium py-2 hidden md:table-cell">الاشتراك</th>
                            <th />
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {rows.map((r) => (
                            <tr key={r.id} className={r.id === currentId ? 'bg-primary-50/40' : ''}>
                                <td className="py-2 font-medium">
                                    {r.name}
                                    {r.subscription?.plan && <span className="ms-2 inline-block rounded-md bg-primary-50 px-1.5 py-0.5 text-xs font-bold text-primary-700">الباقة: {r.subscription.plan.name}</span>}
                                    {r.year && <span className="block text-xs text-gray-600">{r.year}</span>}
                                </td>
                                <td className="py-2">{r.students ?? '—'}</td>
                                <td className="py-2 text-green-700">{money(r.collected)}</td>
                                <td className="py-2">{money(r.outstanding)}</td>
                                <td className="py-2 hidden md:table-cell">{money(r.month_expenses)}</td>
                                <td className="py-2 hidden md:table-cell text-xs text-gray-600">{r.is_active ? (r.subscription?.status_display || '—') : 'موقوفة'}</td>
                                <td className="py-2 text-left">
                                    {r.id === currentId ? <span className="text-xs text-primary-700">الحالية</span>
                                        : r.is_active && <button onClick={() => open(r.id)} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 text-xs">فتح</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    {rows.length > 1 && <tfoot>
                        <tr className="border-t-2 border-gray-200 font-bold text-gray-800">
                            <td className="py-2">الإجمالي</td>
                            <td className="py-2">{total('students')}</td>
                            <td className="py-2">{money(total('collected'))}</td>
                            <td className="py-2">{money(total('outstanding'))}</td>
                            <td className="py-2 hidden md:table-cell">{money(total('month_expenses'))}</td>
                            <td className="hidden md:table-cell" /><td />
                        </tr>
                    </tfoot>}
                </table>
            </div>}
            {asking && (multiSchool ? <RequestSchool onDone={() => setAsking(false)} /> : <RequestUpgrade onDone={() => setAsking(false)} />)}
        </div>
    );
}
