/** Academic years, grades and the school's stages. */
import { useEffect, useState } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, formatDate, smallInputClass } from '../../../lib/format';
import { Card, Button } from './ui';
import { useAuth } from '../../../context/AuthContext';

// ------------------------------------------------------------------ years

export function YearsTab({ notify }) {
    const [years, setYears] = useState([]);
    const [form, setForm] = useState({ name: '', start_date: '', end_date: '' });
    const [promote, setPromote] = useState({ from: '', to: '' });
    const [busy, setBusy] = useState(false);

    // A failed load shows an error with a retry, never «لا توجد أعوام بعد».
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');
    const load = () => {
        setError('');
        return api.getAcademicYears().then((y) => { setYears(y); setLoaded(true); })
            .catch((err) => setError(errorText(err, 'تعذر تحميل الأعوام الدراسية')));
    };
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

    if (error) return <LoadError message={error} onRetry={load} />;

    return (
        <div className="space-y-6">
            <Card title="الأعوام الدراسية">
                <div className="divide-y divide-gray-100">
                    {loaded && years.length === 0 && <p className="text-gray-600 py-4">لا توجد أعوام بعد.</p>}
                    {years.map((y) => (
                        <div key={y.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <p className="font-bold text-gray-800">
                                    {y.name}
                                    {y.is_current && <span className="mr-2 px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs">الحالي</span>}
                                </p>
                                <p className="text-sm text-gray-600">{formatDate(y.start_date)} — {formatDate(y.end_date)}</p>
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
export function GradesTab({ notify }) {
    const [stages, setStages] = useState([]);
    const [grades, setGrades] = useState([]);
    const [newStage, setNewStage] = useState({ name: '', order: '' });

    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');
    const load = () => {
        setError('');
        return Promise.all([api.getStages(), api.getGradeLevels()])
            .then(([s, g]) => { setStages(s); setGrades(g); setLoaded(true); })
            .catch((err) => setError(errorText(err, 'تعذر تحميل المراحل والصفوف')));
    };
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

    if (error) return <LoadError message={error} onRetry={load} />;

    return (
        <div className="space-y-6">
            <Card title="مراحل المدرسة">
                <p className="text-sm text-gray-600 mb-4">
                    أنشئ مراحل مدرستك كما تسميها (مرحلة واحدة، أو رياض وأساس ومتوسط وثانوي…) وأضف صفوف كل مرحلة.
                    ترتيب الصف يحدد الصف التالي عند النقل، حتى لو كان في المرحلة التالية.
                </p>
                {loaded && active.length === 0 && <p className="text-sm text-gray-600 mb-4">لا توجد مراحل مفعّلة بعد.</p>}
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
                        <input type="text" inputMode="numeric" min="0" value={newStage.order} onChange={(e) => setNewStage({ ...newStage, order: e.target.value })}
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
                                <span className="text-gray-700">{stage.name} <span className="text-xs text-gray-600">· {stage.grade_count} صف</span></span>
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
    const { readOnly } = useAuth();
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
                <input value={name} readOnly={readOnly} onChange={(e) => setName(e.target.value)} onBlur={saveStage}
                    aria-label="اسم المرحلة" className="flex-1 min-w-40 bg-transparent font-bold text-gray-800 px-2 py-1 rounded-lg border border-transparent hover:border-gray-200 focus:border-primary-400 focus:bg-white outline-none" />
                <label className="text-xs text-gray-600 flex items-center gap-1">الترتيب
                    <input type="text" inputMode="numeric" min="0" value={order} readOnly={readOnly} onChange={(e) => setOrder(e.target.value)} onBlur={saveStage}
                        className="w-16 px-2 py-1 rounded-lg border border-gray-200 text-sm bg-white" />
                </label>
                <button data-write type="button" onClick={turnOff} className="text-xs text-gray-600 hover:text-red-600 px-2 py-1">إيقاف المرحلة</button>
            </div>
            <div className="divide-y divide-gray-100">
                {grades.length === 0 && <p className="p-3 text-sm text-gray-600">لا توجد صفوف في هذه المرحلة بعد.</p>}
                {grades.map((g) => (
                    <div key={g.id} className="p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <span className="text-xs text-gray-600 font-mono w-8">{g.order}</span>
                            <span className={`font-medium ${g.is_active ? 'text-gray-800' : 'text-gray-600'}`}>{g.name}</span>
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
                <label className="text-xs text-gray-600 flex-1 min-w-40">صف جديد في {stage.name}
                    <input required value={grade.name} onChange={(e) => setGrade({ ...grade, name: e.target.value })}
                        placeholder="اسم الصف" className={smallInputClass} />
                </label>
                <label className="text-xs text-gray-600 w-24">الترتيب
                    <input type="text" inputMode="numeric" min="1" value={grade.order} placeholder={String(nextOrder())}
                        onChange={(e) => setGrade({ ...grade, order: e.target.value })} className={smallInputClass} />
                </label>
                <Button type="submit" variant="light"><Plus className="w-4 h-4" /> إضافة صف</Button>
            </form>
        </div>
    );
}
