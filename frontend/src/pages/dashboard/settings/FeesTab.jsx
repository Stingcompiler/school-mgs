/** Fee plans per grade and year. */
import { useEffect, useState } from 'react';
import { Plus, Trash2, CheckCircle2 } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { FEE_KINDS, errorText, formatMoney, smallInputClass } from '../../../lib/format';
import LateJoiners from './LateJoiners';
import { Card, Button } from './ui';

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
                        <tr className="text-gray-600">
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
                                <td className="pl-2 py-1"><input type="text" inputMode="decimal" min="1" value={item.installment_number ?? ''} onChange={(e) => setItem(index, 'installment_number', e.target.value)} className={smallInputClass} /></td>
                                <td className="pl-2 py-1"><input type="text" inputMode="decimal" min="1" step="0.01" value={item.amount} onChange={(e) => setItem(index, 'amount', e.target.value)} className={smallInputClass} /></td>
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
                    <Button onClick={save} disabled={saving || items.length === 0}>{saving ? 'جارٍ الحفظ…' : 'حفظ الخطة'}</Button>
                </div>
            </div>
            <p className="text-xs text-gray-600">
                تعديل الخطة لا يغيّر مطالبات صدرت سابقاً للطلاب؛ يُطبّق على القيود الجديدة فقط.
            </p>
        </div>
    );
}

export function FeesTab({ notify }) {
    const [years, setYears] = useState([]);
    const [grades, setGrades] = useState([]);
    const [yearId, setYearId] = useState('');
    // null until loaded: a failed load must not read «لا توجد خطة» on every
    // grade, or an admin may create a second plan over one that exists.
    const [plans, setPlans] = useState(null);
    const [error, setError] = useState('');
    const [openGrade, setOpenGrade] = useState(null);

    const loadSetup = () => {
        setError('');
        Promise.all([api.getAcademicYears(), api.getGradeLevels(true)]).then(([y, g]) => {
            setYears(y);
            setGrades(g);
            const current = y.find((x) => x.is_current) || y[0];
            if (current) setYearId(String(current.id));
            else setPlans([]);  // no year yet: nothing to load
        }).catch((err) => setError(errorText(err, 'تعذر تحميل خطط الرسوم')));
    };
    useEffect(loadSetup, []);

    const loadPlans = () => {
        if (!yearId) return;
        setError('');
        api.getFeePlans(yearId).then(setPlans).catch((err) => setError(errorText(err, 'تعذر تحميل خطط الرسوم')));
    };
    useEffect(() => { setPlans(null); loadPlans(); setOpenGrade(null); }, [yearId]);

    if (error) return <LoadError message={error} onRetry={years.length ? loadPlans : loadSetup} />;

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
            <LateJoiners notify={notify} />
            {plans === null ? <p className="text-sm text-gray-600">جارٍ التحميل…</p> : (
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
            )}
        </Card>
    );
}
