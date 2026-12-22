/** Recording expenses and managing their categories. */
import { useEffect, useState } from 'react';
import { Plus, Ban } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ExportButton from '../../../components/common/ExportButton';
import { useAuth } from '../../../context/AuthContext';
import { PAYMENT_METHODS, errorText, formatDate, formatMoney, parseNumber, smallInputClass } from '../../../lib/format';
import { today, btn, Card, useStageOptions, StageSelect } from './ui';

// --------------------------------------------------------------- expenses

const emptyExpense = () => ({
    category: '', stage: '', amount: '', spent_on: today(), description: '', payee: '', method: 'cash', reference: '',
});

export function ExpensesTab({ notify }) {
    const { hasRole, isOwner } = useAuth();
    const stages = useStageOptions();
    const [categories, setCategories] = useState([]);
    // null until loaded, so a pending or failed load never shows a zero total.
    const [expenses, setExpenses] = useState(null);
    const [categoriesError, setCategoriesError] = useState('');
    const [expensesError, setExpensesError] = useState('');
    const [filters, setFilters] = useState({ from: '', to: '', category: '', search: '' });
    const [form, setForm] = useState(emptyExpense());
    const [saving, setSaving] = useState(false);
    const [voiding, setVoiding] = useState(null);  // the expense being cancelled
    const [voidBusy, setVoidBusy] = useState(false);
    const [voidError, setVoidError] = useState('');

    const loadCategories = () => {
        setCategoriesError('');
        api.getExpenseCategories().then(setCategories).catch((err) => setCategoriesError(errorText(err, 'تعذر تحميل بنود المصروفات')));
    };
    useEffect(loadCategories, []);
    const load = () => {
        setExpensesError('');
        api.getExpenses(filters).then(setExpenses).catch((err) => setExpensesError(errorText(err, 'تعذر تحميل المصروفات')));
    };
    useEffect(() => { load(); }, [filters.from, filters.to, filters.category]);

    const submit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            await api.createExpense({
                ...form, category: Number(form.category), amount: parseNumber(form.amount), stage: form.stage ? Number(form.stage) : null,
            });
            notify('success', 'تم تسجيل المصروف');
            setForm({ ...emptyExpense(), category: form.category, stage: form.stage, spent_on: form.spent_on });
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر تسجيل المصروف'));
        } finally {
            setSaving(false);
        }
    };

    const voidExpense = (expense) => { setVoidError(''); setVoiding(expense); };
    const confirmVoid = async (reason) => {
        setVoidBusy(true);
        setVoidError('');
        try {
            await api.voidExpense(voiding.id, reason);
            setVoiding(null);
            notify('success', 'أُلغي المصروف ويبقى ظاهراً في السجل');
            load();
        } catch (err) {
            setVoidError(errorText(err, 'تعذر الإلغاء'));
        } finally {
            setVoidBusy(false);
        }
    };

    const total = (expenses || []).filter((x) => !x.is_void).reduce((sum, x) => sum + Number(x.amount), 0);
    const active = categories.filter((c) => c.is_active);

    return (
        <div className="space-y-6">
            <ConfirmDialog
                isOpen={!!voiding}
                onClose={() => setVoiding(null)}
                onConfirm={confirmVoid}
                busy={voidBusy}
                error={voidError}
                isDestructive
                title="إلغاء مصروف"
                message={voiding ? `«${voiding.description}» — ${formatMoney(voiding.amount)} ج.س. يبقى في السجل مختوماً «ملغى» ولا يُحسب في المصروفات.` : ''}
                reasonLabel="سبب الإلغاء (يُحفظ في السجل)"
                confirmLabel="إلغاء المصروف"
            />
            <Card title="تسجيل مصروف">
                {categoriesError ? <LoadError message={categoriesError} onRetry={loadCategories} /> : (
                <form onSubmit={submit} className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                    <label className="text-sm text-gray-600">البند
                        <select required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={smallInputClass}>
                            <option value="">اختر</option>
                            {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">المرحلة
                        <StageSelect value={form.stage} stages={stages} onChange={(v) => setForm({ ...form, stage: v })} />
                    </label>
                    <label className="text-sm text-gray-600">المبلغ (ج.س)
                        <input type="text" inputMode="decimal" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">التاريخ
                        <input type="date" required max={today()} value={form.spent_on} onChange={(e) => setForm({ ...form, spent_on: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">طريقة الدفع
                        <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })} className={smallInputClass}>
                            {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600 col-span-2">البيان
                        <input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="مثلاً: فاتورة كهرباء أكتوبر" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">المستفيد
                        <input value={form.payee} onChange={(e) => setForm({ ...form, payee: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">رقم العملية
                        <input value={form.reference} required={form.method !== 'cash'} onChange={(e) => setForm({ ...form, reference: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <button type="submit" disabled={saving} className={`${btn} bg-primary-700 text-white col-span-2 lg:col-span-1 disabled:opacity-50`}>
                        <Plus className="w-4 h-4" /> {saving ? 'جارٍ الحفظ…' : 'تسجيل'}
                    </button>
                </form>
                )}
            </Card>

            <Card
                title="سجل المصروفات"
                actions={expenses && !expensesError && <>
                    <p className="text-sm text-gray-600">الإجمالي (دون الملغى): <b>{formatMoney(total)} ج.س</b></p>
                    <ExportButton load={() => api.download('/expenses/', filters)} disabled={expenses.length === 0} />
                </>}
            >
                <div className="flex flex-wrap gap-3 mb-4">
                    <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} aria-label="من تاريخ" className="px-3 py-2 rounded-lg border border-gray-200 text-sm" />
                    <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} aria-label="إلى تاريخ" className="px-3 py-2 rounded-lg border border-gray-200 text-sm" />
                    <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} aria-label="البند" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                        <option value="">كل البنود</option>
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <input
                        value={filters.search}
                        onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && load()}
                        placeholder="بحث في البيان أو المستفيد (Enter)"
                        aria-label="بحث في المصروفات"
                        className="px-3 py-2 rounded-lg border border-gray-200 text-sm flex-1 min-w-[180px] placeholder:text-gray-600"
                    />
                </div>
                {expensesError ? <LoadError message={expensesError} onRetry={load} /> : !expenses ? null : expenses.length === 0 ? <p className="text-center text-gray-600 py-8">لا توجد مصروفات.</p> : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-gray-600 border-b border-gray-100">
                                    <th className="text-right font-medium py-2">التاريخ</th>
                                    <th className="text-right font-medium py-2">البند</th>
                                    <th className="text-right font-medium py-2">البيان</th>
                                    <th className="text-right font-medium py-2 hidden md:table-cell">الطريقة</th>
                                    <th className="text-right font-medium py-2">المبلغ</th>
                                    <th className="text-right font-medium py-2 hidden lg:table-cell">سجّله</th>
                                    <th className="w-10" />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {expenses.map((x) => (
                                    <tr key={x.id} className={x.is_void ? 'text-gray-600' : ''}>
                                        <td className="py-2">{formatDate(x.spent_on)}</td>
                                        <td className="py-2">{x.category_name}
                                            <div className="text-xs text-gray-600">{x.stage_name || 'عام للمدرسة'}</div>
                                        </td>
                                        <td className="py-2">
                                            <span className={x.is_void ? 'line-through' : ''}>{x.description}</span>
                                            {x.payee && <span className="text-gray-600"> — {x.payee}</span>}
                                            {x.is_void && <div className="text-xs text-red-500">ملغى: {x.void_reason} ({x.voided_by_name})</div>}
                                        </td>
                                        <td className="py-2 hidden md:table-cell">{x.method_display}{x.reference && ` (${x.reference})`}</td>
                                        <td className={`py-2 font-medium ${x.is_void ? 'line-through' : 'text-gray-800'}`}>{formatMoney(x.amount)}</td>
                                        <td className="py-2 hidden lg:table-cell">{x.created_by_name}</td>
                                        <td className="py-2">
                                            {hasRole('admin') && !x.is_void && (
                                                <button data-write onClick={() => voidExpense(x)} title="إلغاء المصروف" className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                                                    <Ban className="w-4 h-4" />
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            {isOwner && !categoriesError && <CategoriesCard categories={categories} reload={() => api.getExpenseCategories().then(setCategories)} notify={notify} />}
        </div>
    );
}

function CategoriesCard({ categories, reload, notify }) {
    const [name, setName] = useState('');
    const save = async (data, message) => {
        try {
            await api.saveExpenseCategory(data);
            if (message) notify('success', message);
            reload();
            return true;
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
            return false;
        }
    };
    return (
        <Card title="بنود المصروفات">
            <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                    <button data-write
                        key={c.id}
                        onClick={() => save({ id: c.id, is_active: !c.is_active })}
                        title={c.is_active ? 'اضغط لإيقاف البند' : 'اضغط لتفعيل البند'}
                        className={`px-3 py-1.5 rounded-full text-sm ${c.is_active ? 'bg-primary-50 text-primary-700' : 'bg-gray-100 text-gray-600 line-through'}`}
                    >
                        {c.name}
                    </button>
                ))}
            </div>
            <form
                onSubmit={async (e) => {
                    e.preventDefault();
                    const order = categories.reduce((m, c) => Math.max(m, c.order), 0) + 10;
                    if (await save({ name: name.trim(), order }, 'تمت إضافة البند')) setName('');
                }}
                className="mt-4 flex gap-3"
            >
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="بند جديد" className={smallInputClass} />
                <button type="submit" className={`${btn} bg-primary-700 text-white shrink-0`}><Plus className="w-4 h-4" /> بند</button>
            </form>
        </Card>
    );
}
