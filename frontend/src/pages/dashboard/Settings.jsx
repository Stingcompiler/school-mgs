import { useEffect, useState } from 'react';
import { CalendarDays, Layers, Receipt, UserCog, Plus, Trash2, CheckCircle2, KeyRound } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { FEE_KINDS, ROLE_LABELS, errorText, formatDate, formatMoney, smallInputClass } from '../../lib/format';

const TABS = [
    { key: 'years', label: 'الأعوام الدراسية', icon: CalendarDays },
    { key: 'grades', label: 'المراحل والصفوف', icon: Layers },
    { key: 'fees', label: 'خطط الرسوم', icon: Receipt },
    { key: 'users', label: 'المستخدمون', icon: UserCog },
    { key: 'portal', label: 'بوابة أولياء الأمور', icon: KeyRound },
];

function Card({ title, children, actions }) {
    return (
        <div className="bg-white rounded-2xl shadow-lg p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="font-bold text-gray-800">{title}</h2>
                {actions}
            </div>
            {children}
        </div>
    );
}

function Button({ children, variant = 'primary', ...props }) {
    const styles = {
        primary: 'gradient-primary text-white',
        light: 'bg-gray-100 text-gray-700 hover:bg-gray-200',
        danger: 'bg-red-50 text-red-600 hover:bg-red-100',
    };
    return (
        <button
            data-write
            {...props}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium disabled:opacity-50 ${styles[variant]} ${props.className || ''}`}
        >
            {children}
        </button>
    );
}

// ------------------------------------------------------------------ years

function YearsTab({ notify }) {
    const [years, setYears] = useState([]);
    const [form, setForm] = useState({ name: '', start_date: '', end_date: '' });
    const [promote, setPromote] = useState({ from: '', to: '' });
    const [busy, setBusy] = useState(false);

    const load = () => api.getAcademicYears().then(setYears).catch(() => notify('error', 'تعذر تحميل الأعوام'));
    useEffect(() => { load(); }, []);

    useEffect(() => {
        const current = years.find((y) => y.is_current);
        const later = years.filter((y) => current && y.start_date > current.start_date);
        setPromote({
            from: current ? String(current.id) : '',
            to: later.length ? String(later[later.length - 1].id) : '',
        });
    }, [years]);

    const create = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
            await api.createAcademicYear(form);
            setForm({ name: '', start_date: '', end_date: '' });
            notify('success', 'تمت إضافة العام الدراسي');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إضافة العام'));
        } finally {
            setBusy(false);
        }
    };

    const makeCurrent = async (year) => {
        if (!window.confirm(`جعل ${year.name} العام الحالي؟ ستعرض الشاشات بياناته افتراضياً.`)) return;
        try {
            await api.setCurrentYear(year.id);
            notify('success', `${year.name} هو العام الحالي الآن`);
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر التغيير'));
        }
    };

    const runPromotion = async () => {
        const from = years.find((y) => y.id === Number(promote.from));
        const to = years.find((y) => y.id === Number(promote.to));
        if (!from || !to) return;
        if (!window.confirm(
            `نقل كل الطلاب المقيدين في ${from.name} (ممن لم يُتخذ لهم قرار) إلى الصف التالي في ${to.name}؟\n` +
            'طلاب الصف الأعلى يُسجلون متخرجين. تبقى رسوم العام السابق ومدفوعاته كما هي.'
        )) return;
        setBusy(true);
        try {
            const r = await api.promoteAll(from.id, to.id);
            notify('success', `تم: ${r.promoted} منقول، ${r.graduated} متخرج، ${r.skipped} مقيد مسبقاً`);
        } catch (err) {
            notify('error', errorText(err, 'تعذر النقل'));
        } finally {
            setBusy(false);
        }
    };

    const suggestName = (start) => {
        if (!start) return;
        const y = Number(start.slice(0, 4));
        setForm((f) => ({
            ...f,
            start_date: start,
            name: f.name || `${y}-${y + 1}`,
            end_date: f.end_date || `${y + 1}${start.slice(4)}`,
        }));
    };

    return (
        <div className="space-y-6">
            <Card title="الأعوام الدراسية">
                <div className="divide-y divide-gray-100">
                    {years.length === 0 && <p className="text-gray-500 py-4">لا توجد أعوام بعد.</p>}
                    {years.map((y) => (
                        <div key={y.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <p className="font-bold text-gray-800">
                                    {y.name}
                                    {y.is_current && <span className="mr-2 px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs">الحالي</span>}
                                </p>
                                <p className="text-sm text-gray-500">{formatDate(y.start_date)} — {formatDate(y.end_date)}</p>
                            </div>
                            {!y.is_current && <Button variant="light" onClick={() => makeCurrent(y)}>اجعله العام الحالي</Button>}
                        </div>
                    ))}
                </div>
                <form onSubmit={create} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <label className="text-sm text-gray-600">البداية
                        <input type="date" required value={form.start_date} onChange={(e) => suggestName(e.target.value)} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">النهاية
                        <input type="date" required value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">الاسم
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="2026-2027" className={smallInputClass} />
                    </label>
                    <Button type="submit" disabled={busy}><Plus className="w-4 h-4" /> إضافة عام</Button>
                </form>
            </Card>

            <Card title="نقل الطلاب إلى العام الجديد">
                <p className="text-sm text-gray-600 mb-4">
                    سجّل أولاً قرارات الإعادة والانسحاب لكل طالب من صفحته، ثم انقل الباقين دفعة واحدة.
                    تُنشأ رسوم العام الجديد من خطط الرسوم، فأعدّها قبل النقل.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <label className="text-sm text-gray-600">من العام
                        <select value={promote.from} onChange={(e) => setPromote({ ...promote, from: e.target.value })} className={smallInputClass}>
                            {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">إلى العام
                        <select value={promote.to} onChange={(e) => setPromote({ ...promote, to: e.target.value })} className={smallInputClass}>
                            <option value="">اختر</option>
                            {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                        </select>
                    </label>
                    <Button onClick={runPromotion} disabled={busy || !promote.from || !promote.to || promote.from === promote.to}>
                        تنفيذ النقل
                    </Button>
                </div>
            </Card>
        </div>
    );
}

// ----------------------------------------------------------------- grades

/**
 * The school's stages, as its owner names them (one stage, or رياض / أساس /
 * متوسط / ثانوي…), each with its grades. A grade's order decides promotion
 * across the whole school, so the next grade can be in the next stage.
 */
function GradesTab({ notify }) {
    const [stages, setStages] = useState([]);
    const [grades, setGrades] = useState([]);
    const [newStage, setNewStage] = useState({ name: '', order: '' });

    const load = () => Promise.all([api.getStages(), api.getGradeLevels()])
        .then(([s, g]) => { setStages(s); setGrades(g); })
        .catch(() => notify('error', 'تعذر تحميل المراحل'));
    useEffect(() => { load(); }, []);

    const run = async (fn, success) => {
        try {
            await fn();
            if (success) notify('success', success);
            await load();
            return true;
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
            return false;
        }
    };

    const addStage = async (e) => {
        e.preventDefault();
        const order = newStage.order ? Number(newStage.order) : (Math.max(0, ...stages.map((s) => s.order)) + 10);
        if (await run(() => api.createStage({ name: newStage.name, order }), 'أُضيفت المرحلة')) setNewStage({ name: '', order: '' });
    };

    const active = stages.filter((s) => s.is_active);
    const inactive = stages.filter((s) => !s.is_active);

    return (
        <div className="space-y-6">
            <Card title="مراحل المدرسة">
                <p className="text-sm text-gray-600 mb-4">
                    أنشئ مراحل مدرستك كما تسميها (مرحلة واحدة، أو رياض وأساس ومتوسط وثانوي…) وأضف صفوف كل مرحلة.
                    ترتيب الصف يحدد الصف التالي عند النقل، حتى لو كان في المرحلة التالية.
                </p>
                {active.length === 0 && <p className="text-sm text-gray-500 mb-4">لا توجد مراحل مفعّلة بعد.</p>}
                <div className="space-y-4">
                    {active.map((stage) => (
                        <StageCard key={stage.id} stage={stage} grades={grades.filter((g) => g.school_stage === stage.id)}
                            allGrades={grades} run={run} />
                    ))}
                </div>
                <form onSubmit={addStage} className="mt-6 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <label className="text-sm text-gray-600 sm:col-span-2">اسم المرحلة الجديدة
                        <input required value={newStage.name} onChange={(e) => setNewStage({ ...newStage, name: e.target.value })}
                            placeholder="مثلاً: مرحلة الأساس" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">الترتيب (اختياري)
                        <input type="number" min="0" value={newStage.order} onChange={(e) => setNewStage({ ...newStage, order: e.target.value })}
                            className={smallInputClass} />
                    </label>
                    <Button type="submit"><Plus className="w-4 h-4" /> إضافة مرحلة</Button>
                </form>
            </Card>

            {inactive.length > 0 && (
                <Card title="مراحل غير مفعّلة">
                    <p className="text-sm text-gray-600 mb-3">لا تظهر في المدرسة ولا في صفحتها العامة. فعّلها إن بدأت المدرسة تدرّسها.</p>
                    <div className="divide-y divide-gray-100">
                        {inactive.map((stage) => (
                            <div key={stage.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                                <span className="text-gray-700">{stage.name} <span className="text-xs text-gray-400">· {stage.grade_count} صف</span></span>
                                <div className="flex gap-2">
                                    <Button variant="light" onClick={() => run(() => api.updateStage(stage.id, { is_active: true }), 'فُعّلت المرحلة')}>
                                        تفعيل
                                    </Button>
                                    {stage.grade_count === 0 && (
                                        <Button variant="danger" onClick={() => run(() => api.deleteStage(stage.id), 'حُذفت المرحلة')}>
                                            <Trash2 className="w-4 h-4" /> حذف
                                        </Button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </Card>
            )}
        </div>
    );
}

function StageCard({ stage, grades, allGrades, run }) {
    const [name, setName] = useState(stage.name);
    const [order, setOrder] = useState(stage.order);
    const nextOrder = () => {
        const mine = grades.map((g) => g.order);
        let n = mine.length ? Math.max(...mine) + 1 : (stage.order || 1) * 10 + 1;
        const used = new Set(allGrades.map((g) => g.order));
        while (used.has(n)) n += 1;
        return n;
    };
    const [grade, setGrade] = useState({ name: '', order: '' });
    useEffect(() => { setName(stage.name); setOrder(stage.order); }, [stage.name, stage.order]);

    const saveStage = () => {
        const data = {};
        if (name.trim() && name.trim() !== stage.name) data.name = name.trim();
        if (Number(order) !== stage.order) data.order = Number(order);
        if (Object.keys(data).length) run(() => api.updateStage(stage.id, data), 'حُفظت المرحلة');
    };

    const addGrade = async (e) => {
        e.preventDefault();
        const ok = await run(() => api.createGradeLevel({
            school_stage: stage.id, name: grade.name, order: Number(grade.order || nextOrder()), is_active: true,
        }), 'أُضيف الصف');
        if (ok) setGrade({ name: '', order: '' });
    };

    const turnOff = () => {
        if (window.confirm(`إيقاف مرحلة «${stage.name}»؟ تُوقف صفوفها معها، ولا تُحذف بياناتها.`)) {
            run(() => api.updateStage(stage.id, { is_active: false }), 'أُوقفت المرحلة');
        }
    };

    return (
        <div className="border border-gray-200 rounded-2xl overflow-hidden">
            <div className="p-3 bg-gray-50 flex flex-wrap items-center gap-3">
                <Layers className="w-5 h-5 text-primary-600" />
                <input value={name} onChange={(e) => setName(e.target.value)} onBlur={saveStage}
                    aria-label="اسم المرحلة" className="flex-1 min-w-40 bg-transparent font-bold text-gray-800 px-2 py-1 rounded-lg border border-transparent hover:border-gray-200 focus:border-primary-400 focus:bg-white outline-none" />
                <label className="text-xs text-gray-500 flex items-center gap-1">الترتيب
                    <input type="number" min="0" value={order} onChange={(e) => setOrder(e.target.value)} onBlur={saveStage}
                        className="w-16 px-2 py-1 rounded-lg border border-gray-200 text-sm bg-white" />
                </label>
                <button type="button" onClick={turnOff} className="text-xs text-gray-500 hover:text-red-600 px-2 py-1">إيقاف المرحلة</button>
            </div>
            <div className="divide-y divide-gray-100">
                {grades.length === 0 && <p className="p-3 text-sm text-gray-500">لا توجد صفوف في هذه المرحلة بعد.</p>}
                {grades.map((g) => (
                    <div key={g.id} className="p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <span className="text-xs text-gray-400 font-mono w-8">{g.order}</span>
                            <span className={`font-medium ${g.is_active ? 'text-gray-800' : 'text-gray-400'}`}>{g.name}</span>
                        </div>
                        <div className="flex items-center gap-4 text-sm">
                            <label className="flex items-center gap-1 text-gray-600">
                                <input type="checkbox" checked={g.has_specialization}
                                    onChange={(e) => run(() => api.updateGradeLevel(g.id, { has_specialization: e.target.checked }))} />
                                تخصصات
                            </label>
                            <label className="flex items-center gap-1 text-gray-600">
                                <input type="checkbox" checked={g.is_active}
                                    onChange={(e) => run(() => api.updateGradeLevel(g.id, { is_active: e.target.checked }))} />
                                مفعّل
                            </label>
                        </div>
                    </div>
                ))}
            </div>
            <form onSubmit={addGrade} className="p-3 border-t border-gray-100 flex flex-wrap items-end gap-2">
                <label className="text-xs text-gray-500 flex-1 min-w-40">صف جديد في {stage.name}
                    <input required value={grade.name} onChange={(e) => setGrade({ ...grade, name: e.target.value })}
                        placeholder="اسم الصف" className={smallInputClass} />
                </label>
                <label className="text-xs text-gray-500 w-24">الترتيب
                    <input type="number" min="1" value={grade.order} placeholder={String(nextOrder())}
                        onChange={(e) => setGrade({ ...grade, order: e.target.value })} className={smallInputClass} />
                </label>
                <Button type="submit" variant="light"><Plus className="w-4 h-4" /> إضافة صف</Button>
            </form>
        </div>
    );
}

// ------------------------------------------------------------------- fees

const emptyItem = (n) => ({
    kind: 'tuition', description: `القسط ${n}`, installment_number: n, amount: '', due_date: '',
});

function FeePlanEditor({ plan, yearId, grade, onSaved, notify }) {
    const [items, setItems] = useState(
        plan ? plan.items.map((i) => ({ ...i, due_date: i.due_date || '' })) : [1, 2, 3].map(emptyItem)
    );
    const [saving, setSaving] = useState(false);
    const total = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);

    const setItem = (index, key, value) =>
        setItems((list) => list.map((it, i) => (i === index ? { ...it, [key]: value } : it)));

    const save = async () => {
        setSaving(true);
        try {
            const saved = await api.saveFeePlan({
                id: plan?.id,
                academic_year: Number(yearId),
                grade_level: grade.id,
                items: items.map((i) => ({
                    kind: i.kind,
                    description: i.description,
                    installment_number: i.installment_number ? Number(i.installment_number) : null,
                    amount: Number(i.amount),
                    due_date: i.due_date || null,
                })),
            });
            notify('success', `تم حفظ خطة ${grade.name}`);
            onSaved(saved);
        } catch (err) {
            notify('error', errorText(err, 'تعذر حفظ الخطة'));
        } finally {
            setSaving(false);
        }
    };

    const apply = async () => {
        if (!window.confirm(`إصدار مطالبات ${grade.name} للطلاب المقيدين الذين ليست لديهم مطالبات في هذا العام؟`)) return;
        try {
            const r = await api.applyFeePlan(plan.id);
            notify('success', `أُصدرت المطالبات لـ ${r.enrollments_updated} طالب`);
        } catch (err) {
            notify('error', errorText(err, 'تعذر التطبيق'));
        }
    };

    return (
        <div className="space-y-3">
            <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                    <thead>
                        <tr className="text-gray-500">
                            <th className="text-right font-medium pb-2">النوع</th>
                            <th className="text-right font-medium pb-2">الوصف</th>
                            <th className="text-right font-medium pb-2 w-20">رقم القسط</th>
                            <th className="text-right font-medium pb-2 w-32">المبلغ</th>
                            <th className="text-right font-medium pb-2 w-40">تاريخ الاستحقاق</th>
                            <th className="w-10"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item, index) => (
                            <tr key={index}>
                                <td className="pl-2 py-1">
                                    <select value={item.kind} onChange={(e) => setItem(index, 'kind', e.target.value)} className={smallInputClass}>
                                        {FEE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                                    </select>
                                </td>
                                <td className="pl-2 py-1"><input value={item.description} onChange={(e) => setItem(index, 'description', e.target.value)} className={smallInputClass} /></td>
                                <td className="pl-2 py-1"><input type="number" min="1" value={item.installment_number ?? ''} onChange={(e) => setItem(index, 'installment_number', e.target.value)} className={smallInputClass} /></td>
                                <td className="pl-2 py-1"><input type="number" min="1" step="0.01" value={item.amount} onChange={(e) => setItem(index, 'amount', e.target.value)} className={smallInputClass} /></td>
                                <td className="pl-2 py-1"><input type="date" value={item.due_date} onChange={(e) => setItem(index, 'due_date', e.target.value)} className={smallInputClass} /></td>
                                <td className="py-1">
                                    <button onClick={() => setItems((l) => l.filter((_, i) => i !== index))} aria-label="حذف البند" className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="light" onClick={() => setItems((l) => [...l, emptyItem(l.length + 1)])}>
                    <Plus className="w-4 h-4" /> بند
                </Button>
                <p className="text-sm text-gray-700">الإجمالي: <span className="font-bold">{formatMoney(total)} ج.س</span></p>
                <div className="flex gap-2">
                    {plan && <Button variant="light" onClick={apply}>إصدار للطلاب بلا مطالبات</Button>}
                    <Button onClick={save} disabled={saving || items.length === 0}>{saving ? 'جاري الحفظ...' : 'حفظ الخطة'}</Button>
                </div>
            </div>
            <p className="text-xs text-gray-500">
                تعديل الخطة لا يغيّر مطالبات صدرت سابقاً للطلاب؛ يُطبّق على القيود الجديدة فقط.
            </p>
        </div>
    );
}

function FeesTab({ notify }) {
    const [years, setYears] = useState([]);
    const [grades, setGrades] = useState([]);
    const [yearId, setYearId] = useState('');
    const [plans, setPlans] = useState([]);
    const [openGrade, setOpenGrade] = useState(null);

    useEffect(() => {
        Promise.all([api.getAcademicYears(), api.getGradeLevels(true)]).then(([y, g]) => {
            setYears(y);
            setGrades(g);
            const current = y.find((x) => x.is_current) || y[0];
            if (current) setYearId(String(current.id));
        }).catch(() => notify('error', 'تعذر التحميل'));
    }, []);

    const loadPlans = () => yearId && api.getFeePlans(yearId).then(setPlans).catch(() => {});
    useEffect(() => { loadPlans(); setOpenGrade(null); }, [yearId]);

    return (
        <Card
            title="خطط الرسوم"
            actions={
                <select value={yearId} onChange={(e) => setYearId(e.target.value)} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
            }
        >
            <p className="text-sm text-gray-600 mb-4">
                لكل صف في كل عام خطة رسوم. عند قيد طالب تُنشأ مطالباته منها تلقائياً.
            </p>
            <div className="space-y-3">
                {grades.map((grade) => {
                    const plan = plans.find((p) => p.grade_level === grade.id);
                    const open = openGrade === grade.id;
                    return (
                        <div key={grade.id} className="border border-gray-100 rounded-xl">
                            <button
                                onClick={() => setOpenGrade(open ? null : grade.id)}
                                className="w-full p-4 flex items-center justify-between text-right hover:bg-gray-50 rounded-xl"
                            >
                                <span className="font-medium text-gray-800">{grade.name}</span>
                                {plan ? (
                                    <span className="text-sm text-green-700 flex items-center gap-1">
                                        <CheckCircle2 className="w-4 h-4" /> {formatMoney(plan.total)} ج.س · {plan.items.length} بند
                                    </span>
                                ) : (
                                    <span className="text-sm text-amber-600">لا توجد خطة</span>
                                )}
                            </button>
                            {open && (
                                <div className="p-4 border-t border-gray-100">
                                    <FeePlanEditor
                                        key={`${yearId}-${grade.id}-${plan?.id || 'new'}`}
                                        plan={plan}
                                        yearId={yearId}
                                        grade={grade}
                                        notify={notify}
                                        onSaved={() => loadPlans()}
                                    />
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

// ------------------------------------------------------------------ users

// Roles that work in chosen stages (the owner and teachers work across all).
const STAGE_ROLES = ['stage_manager', 'registrar', 'finance', 'academic'];

/** Tick the stages an account works in; none (for departments) means the whole school. */
function StagePicker({ stages, value, onChange, required }) {
    const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
    return (
        <div className="flex flex-wrap gap-2">
            {stages.map((s) => (
                <label key={s.id} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm cursor-pointer ${value.includes(s.id) ? 'border-primary-400 bg-primary-50 text-primary-800' : 'border-gray-200 text-gray-600'}`}>
                    <input type="checkbox" className="sr-only" checked={value.includes(s.id)} onChange={() => toggle(s.id)} />
                    {s.name}
                </label>
            ))}
            {!value.length && (
                <span className={`text-xs self-center ${required ? 'text-red-600' : 'text-gray-500'}`}>
                    {required ? 'اختر مرحلة واحدة على الأقل' : 'كل المراحل'}
                </span>
            )}
        </div>
    );
}

function UsersTab({ notify }) {
    const { user: me, isOwner } = useAuth();
    const [users, setUsers] = useState([]);
    const [stages, setStages] = useState([]);
    const [editing, setEditing] = useState(null);
    const blank = { username: '', first_name: '', email: '', password: '', role: isOwner ? 'registrar' : 'teacher', stages: [] };
    const [form, setForm] = useState(blank);

    const load = () => api.getUsers().then(setUsers).catch(() => notify('error', 'تعذر تحميل المستخدمين'));
    useEffect(() => {
        load();
        api.getStages().then((s) => setStages(s.filter((x) => x.is_active))).catch(() => {});
    }, []);

    const create = async (e) => {
        e.preventDefault();
        try {
            await api.createUser(STAGE_ROLES.includes(form.role) ? form : { ...form, stages: [] });
            setForm(blank);
            notify('success', 'تم إنشاء الحساب');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الحساب'));
        }
    };

    const update = async (u, data, message) => {
        try {
            await api.updateUser(u.id, data);
            notify('success', message);
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    const changeEmail = (u) => {
        const email = window.prompt(`البريد الإلكتروني لـ ${u.username} (يُستخدم لاستعادة كلمة المرور):`, u.email || '');
        if (email !== null && email.trim() !== (u.email || '')) update(u, { email: email.trim() }, 'تم حفظ البريد');
    };

    const resetPassword = (u) => {
        const password = window.prompt(`كلمة مرور جديدة لـ ${u.username} (8 أحرف على الأقل):`);
        if (password) update(u, { password }, 'تم تغيير كلمة المرور');
    };

    // A stage manager manages the teacher accounts they created.
    const canEdit = (u) => isOwner || u.created_by === me?.username;

    return (
        <Card title={isOwner ? 'حسابات الموظفين' : 'حسابات المعلمين'}>
            <p className="text-sm text-gray-600 mb-4">
                {isOwner
                    ? 'المالك (المدير العام): كل شيء · مدير المرحلة: كل ما يخص مراحله، وينشئ حسابات المعلمين · التسجيل والمالية والشؤون الأكاديمية: مراحلهم، أو المدرسة كلها إن لم تُحدد مرحلة · المعلم: لكل المراحل.'
                    : 'المعلم حساب واحد لكل المراحل. أنشئ حسابات معلمي مرحلتك من هنا، ثم أسند إليهم صفوفهم وموادهم من الامتحانات.'}
            </p>
            <div className="divide-y divide-gray-100">
                {users.map((u) => (
                    <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className={`font-medium ${u.is_active ? 'text-gray-800' : 'text-gray-400 line-through'}`}>
                                {u.first_name || u.username} <span className="text-xs text-gray-400 font-mono">@{u.username}</span>
                            </p>
                            {u.stages?.length > 0 && (
                                <p className="text-xs text-primary-700 mt-0.5">المراحل: {u.stages.map((s) => s.name).join('، ')}</p>
                            )}
                            {editing === u.id && (
                                <div className="mt-2">
                                    <StagePicker stages={stages} value={u.stages.map((s) => s.id)} required={u.role === 'stage_manager'}
                                        onChange={(ids) => (ids.length || u.role !== 'stage_manager')
                                            && update(u, { stages: ids }, 'حُفظت المراحل')} />
                                </div>
                            )}
                            <p className="text-xs text-gray-500">
                                آخر دخول: {u.last_login ? formatDate(u.last_login) : '—'}
                                {' · '}
                                {u.email
                                    ? <span dir="ltr">{u.email}</span>
                                    : <span className="text-amber-600">بلا بريد (لا يمكنه استعادة كلمة المرور)</span>}
                            </p>
                        </div>
                        {canEdit(u) && <div className="flex flex-wrap items-center gap-2">
                            {isOwner && STAGE_ROLES.includes(u.role) && (
                                <Button variant="light" onClick={() => setEditing(editing === u.id ? null : u.id)}>
                                    {editing === u.id ? 'تم' : 'المراحل'}
                                </Button>
                            )}
                            {isOwner && <select
                                value={u.role || ''}
                                disabled={u.id === me?.id}
                                onChange={(e) => update(u, { role: e.target.value }, 'تم تغيير الصلاحية')}
                                aria-label="الصلاحية"
                                className="px-3 py-2 rounded-lg border border-gray-200 text-sm"
                            >
                                {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                            </select>}
                            <Button variant="light" onClick={() => changeEmail(u)}>البريد</Button>
                            <Button variant="light" onClick={() => resetPassword(u)}>كلمة المرور</Button>
                            {u.id !== me?.id && (
                                <Button
                                    variant={u.is_active ? 'danger' : 'light'}
                                    onClick={() => update(u, { is_active: !u.is_active }, u.is_active ? 'تم تعطيل الحساب' : 'تم تفعيل الحساب')}
                                >
                                    {u.is_active ? 'تعطيل' : 'تفعيل'}
                                </Button>
                            )}
                        </div>}
                    </div>
                ))}
            </div>
            <form onSubmit={create} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
                <label className="text-sm text-gray-600">اسم الدخول
                    <input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                </label>
                <label className="text-sm text-gray-600">الاسم
                    <input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className={smallInputClass} />
                </label>
                <label className="text-sm text-gray-600">البريد (لاستعادة كلمة المرور)
                    <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                </label>
                <label className="text-sm text-gray-600">كلمة المرور
                    <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={smallInputClass} autoComplete="new-password" />
                </label>
                {isOwner ? (
                    <label className="text-sm text-gray-600">الصلاحية
                        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={smallInputClass}>
                            {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                    </label>
                ) : <p className="text-sm text-gray-600 self-center">الصلاحية: معلم</p>}
                <Button type="submit" disabled={form.role === 'stage_manager' && !form.stages.length}>
                    <Plus className="w-4 h-4" /> إضافة حساب
                </Button>
                {isOwner && STAGE_ROLES.includes(form.role) && (
                    <div className="sm:col-span-3 lg:col-span-6">
                        <p className="text-sm text-gray-600 mb-1">المراحل</p>
                        <StagePicker stages={stages} value={form.stages} required={form.role === 'stage_manager'}
                            onChange={(ids) => setForm({ ...form, stages: ids })} />
                    </div>
                )}
            </form>
        </Card>
    );
}

// ------------------------------------------------------------------- page

// ------------------------------------------------------------------ portal

function PortalTab({ notify }) {
    const [data, setData] = useState(null);
    useEffect(() => { api.getPortalSettings().then(setData).catch(() => setData(false)); }, []);

    const toggle = async (field) => {
        try {
            setData(await api.updatePortalSettings({ [field]: !data[field] }));
            notify('success', 'تم الحفظ');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    if (data === null) return null;
    if (data === false) return <Card title="بوابة أولياء الأمور"><p className="text-gray-500">تعذر التحميل.</p></Card>;
    const link = `${window.location.origin}/portal/${data.slug}`;
    const Option = ({ field, title, hint }) => (
        <label className="flex items-start gap-3 p-4 rounded-xl bg-gray-50 cursor-pointer">
            <input type="checkbox" data-write checked={data[field]} onChange={() => toggle(field)} className="mt-1 w-5 h-5 accent-primary-600" />
            <span>
                <span className="block font-medium text-gray-800">{title}</span>
                <span className="block text-sm text-gray-500">{hint}</span>
            </span>
        </label>
    );
    return (
        <Card title="بوابة أولياء الأمور">
            {!data.enabled && (
                <p className="mb-4 text-sm text-amber-700 bg-amber-50 rounded-xl px-4 py-3">
                    البوابة غير مفعّلة في باقتكم. هذه الاختيارات تُحفظ وتعمل عند تفعيلها.
                </p>
            )}
            <p className="text-sm text-gray-600 mb-1">
                رابط البوابة لمدرستكم: <a href={link} target="_blank" rel="noreferrer" dir="ltr" className="font-medium text-primary-700 underline break-all">{link}</a>
            </p>
            <p className="text-sm text-gray-500 mb-4">الحسابات المفعّلة: {data.accounts}. تُصدر رموز الدخول من ملف كل طالب.</p>
            <div className="space-y-3">
                <Option field="portal_student_fees" title="يرى الطالب الرسوم والإيصالات"
                    hint="عند إلغائها يرى الطالب نتائجه فقط، وتبقى الرسوم لولي الأمر." />
                <Option field="portal_show_rank" title="إظهار ترتيب الطالب في الصف مع النتائج"
                    hint="مثال: الأول من 32. يُخفى افتراضياً." />
                <Option field="portal_messages" title="استقبال رسائل أولياء الأمور والطلاب"
                    hint="أوقفها مؤقتاً في العطلة مثلاً؛ تبقى المحادثات السابقة مقروءة." />
                {!data.portal_messages && (
                    <NoticeEditor value={data.portal_messages_notice} onSave={async (v) => {
                        try { setData(await api.updatePortalSettings({ portal_messages_notice: v })); notify('success', 'تم الحفظ'); }
                        catch (err) { notify('error', errorText(err, 'تعذر الحفظ')); }
                    }} />
                )}
                <Option field="portal_notify_email" title="بريد عند كل رسالة جديدة"
                    hint="يصل إلى المدير وإلى القسم المختص بالموضوع، لمن له بريد في حسابه." />
            </div>
            <CannedReplies notify={notify} />
        </Card>
    );
}

function NoticeEditor({ value, onSave }) {
    const [text, setText] = useState(value || '');
    return (
        <div className="flex flex-wrap gap-2 pr-8">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300}
                placeholder="نص يظهر لأولياء الأمور، مثلاً: الرسائل متوقفة حتى نهاية العطلة"
                aria-label="نص إيقاف الرسائل" className={`${smallInputClass} flex-1 min-w-48`} />
            <Button variant="light" onClick={() => onSave(text)}>حفظ النص</Button>
        </div>
    );
}

function CannedReplies({ notify }) {
    const [rows, setRows] = useState([]);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    useEffect(() => { api.getCannedReplies().then(setRows).catch(() => {}); }, []);

    const add = async (e) => {
        e.preventDefault();
        try {
            const row = await api.addCannedReply({ title, body });
            setRows((r) => [...r, row].sort((a, b) => a.title.localeCompare(b.title, 'ar')));
            setTitle('');
            setBody('');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };
    const remove = async (id) => {
        try {
            await api.deleteCannedReply(id);
            setRows((r) => r.filter((x) => x.id !== id));
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحذف'));
        }
    };
    return (
        <div className="mt-6 pt-6 border-t border-gray-100">
            <h3 className="font-bold text-gray-800">ردود جاهزة</h3>
            <p className="text-sm text-gray-500 mb-3">يختارها الموظف عند الرد على رسائل أولياء الأمور.</p>
            {rows.length > 0 && (
                <ul className="space-y-2 mb-4">
                    {rows.map((r) => (
                        <li key={r.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 text-sm">
                            <span className="flex-1 min-w-0">
                                <span className="block font-medium text-gray-800">{r.title}</span>
                                <span className="block text-gray-500 whitespace-pre-line break-words">{r.body}</span>
                            </span>
                            <Button variant="danger" onClick={() => remove(r.id)} aria-label={`حذف ${r.title}`}><Trash2 className="w-4 h-4" /></Button>
                        </li>
                    ))}
                </ul>
            )}
            <form onSubmit={add} className="space-y-2">
                <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80}
                    placeholder="العنوان، مثلاً: استلام دفعة" aria-label="عنوان الرد" className={smallInputClass} />
                <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={2000} rows={2}
                    placeholder="نص الرد" aria-label="نص الرد" className={smallInputClass} />
                <Button type="submit"><Plus className="w-4 h-4" /> إضافة رد</Button>
            </form>
        </div>
    );
}

// A stage manager sees the fee plans of their grades and the teachers' accounts.
const STAGE_MANAGER_TABS = ['fees', 'users'];

function Settings() {
    const { isOwner } = useAuth();
    const tabs = isOwner ? TABS : TABS.filter((t) => STAGE_MANAGER_TABS.includes(t.key));
    const [tab, setTab] = useState(tabs[0].key);
    const [toast, setToast] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };

    return (
        <div className="space-y-6 animate-fadeIn">
            {toast && (
                <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>
            )}
            <div>
                <h1 className="text-2xl font-bold text-gray-800">الإعدادات</h1>
                <p className="text-gray-500">الأعوام والصفوف والرسوم وحسابات الموظفين</p>
            </div>
            <div className="flex flex-wrap gap-2">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        onClick={() => setTab(t.key)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${tab === t.key ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                    >
                        <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                ))}
            </div>
            {tab === 'years' && <YearsTab notify={notify} />}
            {tab === 'grades' && <GradesTab notify={notify} />}
            {tab === 'fees' && <FeesTab notify={notify} />}
            {tab === 'users' && <UsersTab notify={notify} />}
            {tab === 'portal' && <PortalTab notify={notify} />}
        </div>
    );
}

export default Settings;
