import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt, Users, Banknote, BarChart3, Layers, Plus, Trash2, Ban } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import {
    MONTHS, PAYMENT_METHODS, PAYROLL_STATUS_STYLES, errorText, formatDate, formatMoney, monthLabel,
    smallInputClass,
} from '../../lib/format';

const today = () => new Date().toISOString().slice(0, 10);
const btn = 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium';

function Card({ title, actions, children }) {
    return (
        <div className="bg-white rounded-2xl shadow-lg p-6">
            {(title || actions) && (
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    {title && <h2 className="font-bold text-gray-800">{title}</h2>}
                    {actions}
                </div>
            )}
            {children}
        </div>
    );
}

// --------------------------------------------------------------- expenses

const emptyExpense = () => ({
    category: '', stage: '', amount: '', spent_on: today(), description: '', payee: '', method: 'cash', reference: '',
});

/** The stages an expense or employee can be put under (the account's own). */
function useStageOptions() {
    const [stages, setStages] = useState([]);
    useEffect(() => { api.getStages().then((s) => setStages(s.filter((x) => x.is_active))).catch(() => {}); }, []);
    return stages;
}

/** A stage, or (for whole-school accounts) «عام للمدرسة». */
function StageSelect({ value, onChange, stages, required, className = smallInputClass, ...rest }) {
    const { stageLimited } = useAuth();
    return (
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} required={required || stageLimited} className={className} {...rest}>
            {stageLimited ? <option value="">اختر</option> : <option value="">عام للمدرسة</option>}
            {stages.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
        </select>
    );
}

function ExpensesTab({ notify }) {
    const { hasRole, isOwner } = useAuth();
    const stages = useStageOptions();
    const [categories, setCategories] = useState([]);
    const [expenses, setExpenses] = useState([]);
    const [filters, setFilters] = useState({ from: '', to: '', category: '', search: '' });
    const [form, setForm] = useState(emptyExpense());
    const [saving, setSaving] = useState(false);

    useEffect(() => { api.getExpenseCategories().then(setCategories).catch(() => {}); }, []);
    const load = () => api.getExpenses(filters).then(setExpenses).catch(() => notify('error', 'تعذر تحميل المصروفات'));
    useEffect(() => { load(); }, [filters.from, filters.to, filters.category]);

    const submit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            await api.createExpense({
                ...form, category: Number(form.category), amount: Number(form.amount), stage: form.stage ? Number(form.stage) : null,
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

    const voidExpense = async (expense) => {
        const reason = window.prompt(`سبب إلغاء مصروف «${expense.description}» (${formatMoney(expense.amount)} ج.س):`);
        if (!reason?.trim()) return;
        try {
            await api.voidExpense(expense.id, reason);
            notify('success', 'أُلغي المصروف ويبقى ظاهراً في السجل');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الإلغاء'));
        }
    };

    const total = expenses.filter((x) => !x.is_void).reduce((sum, x) => sum + Number(x.amount), 0);
    const active = categories.filter((c) => c.is_active);

    return (
        <div className="space-y-6">
            <Card title="تسجيل مصروف">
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
                        <input type="number" min="0.01" step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={smallInputClass} />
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
                    <button type="submit" disabled={saving} className={`${btn} gradient-primary text-white col-span-2 lg:col-span-1 disabled:opacity-50`}>
                        <Plus className="w-4 h-4" /> {saving ? 'جاري الحفظ...' : 'تسجيل'}
                    </button>
                </form>
            </Card>

            <Card
                title="سجل المصروفات"
                actions={<p className="text-sm text-gray-600">الإجمالي (دون الملغى): <b>{formatMoney(total)} ج.س</b></p>}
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
                {expenses.length === 0 ? <p className="text-center text-gray-500 py-8">لا توجد مصروفات.</p> : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-gray-500 border-b border-gray-100">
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
                                    <tr key={x.id} className={x.is_void ? 'text-gray-400' : ''}>
                                        <td className="py-2">{formatDate(x.spent_on)}</td>
                                        <td className="py-2">{x.category_name}
                                            <div className="text-xs text-gray-400">{x.stage_name || 'عام للمدرسة'}</div>
                                        </td>
                                        <td className="py-2">
                                            <span className={x.is_void ? 'line-through' : ''}>{x.description}</span>
                                            {x.payee && <span className="text-gray-400"> — {x.payee}</span>}
                                            {x.is_void && <div className="text-xs text-red-500">ملغى: {x.void_reason} ({x.voided_by_name})</div>}
                                        </td>
                                        <td className="py-2 hidden md:table-cell">{x.method_display}{x.reference && ` (${x.reference})`}</td>
                                        <td className={`py-2 font-medium ${x.is_void ? 'line-through' : 'text-gray-800'}`}>{formatMoney(x.amount)}</td>
                                        <td className="py-2 hidden lg:table-cell">{x.created_by_name}</td>
                                        <td className="py-2">
                                            {hasRole('admin') && !x.is_void && (
                                                <button onClick={() => voidExpense(x)} title="إلغاء المصروف" className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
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

            {isOwner && <CategoriesCard categories={categories} reload={() => api.getExpenseCategories().then(setCategories)} notify={notify} />}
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
                    <button
                        key={c.id}
                        onClick={() => save({ id: c.id, is_active: !c.is_active })}
                        title={c.is_active ? 'اضغط لإيقاف البند' : 'اضغط لتفعيل البند'}
                        className={`px-3 py-1.5 rounded-full text-sm ${c.is_active ? 'bg-primary-50 text-primary-700' : 'bg-gray-100 text-gray-400 line-through'}`}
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
                <button type="submit" className={`${btn} gradient-primary text-white shrink-0`}><Plus className="w-4 h-4" /> بند</button>
            </form>
        </Card>
    );
}

// -------------------------------------------------------------- employees

const emptyEmployee = () => ({ name: '', job_title: '', phone: '', base_salary: '', hired_on: '', stage: '' });

function EmployeesTab({ notify }) {
    const { hasRole } = useAuth();
    const stages = useStageOptions();
    const [employees, setEmployees] = useState([]);
    const [advances, setAdvances] = useState([]);
    const [form, setForm] = useState(emptyEmployee());
    const [advance, setAdvance] = useState({ employee: '', amount: '', monthly_deduction: '', given_on: today(), method: 'cash', notes: '' });

    const load = () => {
        api.getEmployees().then(setEmployees).catch(() => notify('error', 'تعذر تحميل الموظفين'));
        api.getAdvances().then(setAdvances).catch(() => {});
    };
    useEffect(load, []);

    const run = async (fn, message) => {
        try {
            await fn();
            notify('success', message);
            load();
            return true;
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
            return false;
        }
    };

    const addEmployee = async (e) => {
        e.preventDefault();
        const ok = await run(() => api.saveEmployee({
            ...form, base_salary: Number(form.base_salary), hired_on: form.hired_on || null,
            stage: form.stage ? Number(form.stage) : null,
        }), 'تمت إضافة الموظف');
        if (ok) setForm(emptyEmployee());
    };

    const editSalary = (emp) => {
        const value = window.prompt(`الراتب الأساسي الجديد لـ ${emp.name} (يُطبّق على الكشوف القادمة):`, Number(emp.base_salary));
        if (value === null || value === '') return;
        run(() => api.saveEmployee({ id: emp.id, base_salary: Number(value) }), 'تم تعديل الراتب');
    };

    const addAdvance = async (e) => {
        e.preventDefault();
        const ok = await run(() => api.createAdvance({
            ...advance, employee: Number(advance.employee), amount: Number(advance.amount),
            monthly_deduction: Number(advance.monthly_deduction || advance.amount),
        }), 'تم تسجيل السلفة');
        if (ok) setAdvance({ ...advance, employee: '', amount: '', monthly_deduction: '', notes: '' });
    };

    const activeEmployees = employees.filter((e) => e.is_active);

    return (
        <div className="space-y-6">
            <Card title="الموظفون">
                <p className="text-sm text-gray-500 mb-4">كل من يتقاضى راتباً من المدرسة. الموظف المغادر يُوقف ولا يُحذف حفاظاً على سجل رواتبه.</p>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-gray-500 border-b border-gray-100">
                                <th className="text-right font-medium py-2">الاسم</th>
                                <th className="text-right font-medium py-2 hidden sm:table-cell">الوظيفة</th>
                                <th className="text-right font-medium py-2">الراتب الأساسي</th>
                                <th className="text-right font-medium py-2">رصيد السلف</th>
                                <th className="w-32" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {employees.map((emp) => (
                                <tr key={emp.id} className={emp.is_active ? '' : 'text-gray-400'}>
                                    <td className="py-2 font-medium">{emp.name}{!emp.is_active && ' (موقوف)'}</td>
                                                    <td className="py-2 hidden sm:table-cell">{emp.job_title || '-'}
                                        <div>
                                            <StageSelect value={emp.stage ? String(emp.stage) : ''} stages={stages} aria-label={`مرحلة ${emp.name}`}
                                                className="text-xs text-gray-500 bg-transparent"
                                                onChange={(v) => run(() => api.saveEmployee({ id: emp.id, stage: v ? Number(v) : null }), 'حُفظت المرحلة')} />
                                        </div>
                                    </td>
                                    <td className="py-2">
                                        <button onClick={() => editSalary(emp)} className="hover:underline" title="تعديل الراتب">{formatMoney(emp.base_salary)}</button>
                                    </td>
                                    <td className={`py-2 ${Number(emp.advance_balance) > 0 ? 'text-amber-700 font-medium' : ''}`}>{formatMoney(emp.advance_balance)}</td>
                                    <td className="py-2 text-left">
                                        <button
                                            onClick={() => run(() => api.saveEmployee({ id: emp.id, is_active: !emp.is_active }), emp.is_active ? 'أُوقف الموظف' : 'أُعيد تفعيل الموظف')}
                                            className="text-xs px-3 py-1 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200"
                                        >
                                            {emp.is_active ? 'إيقاف' : 'تفعيل'}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <form onSubmit={addEmployee} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                    <label className="text-sm text-gray-600 col-span-2">الاسم
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">الوظيفة
                        <input value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} placeholder="معلم رياضيات" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">الهاتف
                        <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={smallInputClass} dir="ltr" />
                    </label>
                    <label className="text-sm text-gray-600">المرحلة
                        <StageSelect value={form.stage} stages={stages} onChange={(v) => setForm({ ...form, stage: v })} />
                    </label>
                    <label className="text-sm text-gray-600">الراتب الأساسي
                        <input type="number" min="0" required value={form.base_salary} onChange={(e) => setForm({ ...form, base_salary: e.target.value })} className={smallInputClass} />
                    </label>
                    <button type="submit" className={`${btn} gradient-primary text-white`}><Plus className="w-4 h-4" /> موظف</button>
                </form>
            </Card>

            <Card title="السلف">
                <p className="text-sm text-gray-500 mb-4">
                    تُخصم السلفة من الرواتب القادمة بالقسط الشهري المحدد، ويمكن تعديل الخصم في كشف الشهر قبل اعتماده.
                </p>
                <form onSubmit={addAdvance} className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end mb-4">
                    <label className="text-sm text-gray-600 col-span-2">الموظف
                        <select required value={advance.employee} onChange={(e) => setAdvance({ ...advance, employee: e.target.value })} className={smallInputClass}>
                            <option value="">اختر</option>
                            {activeEmployees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">المبلغ
                        <input type="number" min="1" required value={advance.amount} onChange={(e) => setAdvance({ ...advance, amount: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">القسط الشهري
                        <input type="number" min="1" value={advance.monthly_deduction} onChange={(e) => setAdvance({ ...advance, monthly_deduction: e.target.value })} placeholder="كامل المبلغ" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">التاريخ
                        <input type="date" required value={advance.given_on} onChange={(e) => setAdvance({ ...advance, given_on: e.target.value })} className={smallInputClass} />
                    </label>
                    <button type="submit" className={`${btn} gradient-primary text-white`}><Plus className="w-4 h-4" /> سلفة</button>
                </form>
                <div className="divide-y divide-gray-100 text-sm">
                    {advances.length === 0 && <p className="text-gray-500">لا توجد سلف.</p>}
                    {advances.map((a) => (
                        <div key={a.id} className="py-2 flex items-center justify-between gap-3">
                            <span>
                                <b>{a.employee_name}</b> — {formatMoney(a.amount)} ج.س، قسط {formatMoney(a.monthly_deduction)}
                                <span className="text-gray-500"> · {formatDate(a.given_on)} · {a.method_display} · {a.created_by_name}</span>
                            </span>
                            {hasRole('admin') && (
                                <button
                                    onClick={() => window.confirm('حذف السلفة؟ يُسمح فقط إن لم يبدأ خصمها.') && run(() => api.deleteAdvance(a.id), 'حُذفت السلفة')}
                                    title="حذف" className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            </Card>
        </div>
    );
}

// ---------------------------------------------------------------- payroll

function PayrollTab({ notify }) {
    const now = new Date();
    const [runs, setRuns] = useState([]);
    const [period, setPeriod] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });

    const load = () => api.getPayrollRuns().then(setRuns).catch(() => notify('error', 'تعذر تحميل الكشوف'));
    useEffect(() => { load(); }, []);

    const create = async (e) => {
        e.preventDefault();
        try {
            await api.createPayrollRun(Number(period.year), Number(period.month));
            notify('success', 'أُنشئ كشف الرواتب من الموظفين النشطين');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الكشف'));
        }
    };

    return (
        <Card title="كشوف الرواتب">
            <form onSubmit={create} className="flex flex-wrap gap-3 items-end mb-4">
                <label className="text-sm text-gray-600">الشهر
                    <select value={period.month} onChange={(e) => setPeriod({ ...period, month: e.target.value })} className={smallInputClass}>
                        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                    </select>
                </label>
                <label className="text-sm text-gray-600">السنة
                    <input type="number" min="2000" value={period.year} onChange={(e) => setPeriod({ ...period, year: e.target.value })} className={`${smallInputClass} w-28`} />
                </label>
                <button type="submit" className={`${btn} gradient-primary text-white`}><Plus className="w-4 h-4" /> كشف جديد</button>
            </form>
            {runs.length === 0 ? <p className="text-center text-gray-500 py-8">لا توجد كشوف بعد.</p> : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-gray-500 border-b border-gray-100">
                                <th className="text-right font-medium py-2">الشهر</th>
                                <th className="text-right font-medium py-2">الموظفون</th>
                                <th className="text-right font-medium py-2">صافي الرواتب</th>
                                <th className="text-right font-medium py-2">الحالة</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {runs.map((r) => (
                                <tr key={r.id} className="hover:bg-gray-50">
                                    <td className="py-3">
                                        <Link to={`/dashboard/payroll/${r.id}`} className="font-medium text-primary-700 hover:underline">{monthLabel(r.year, r.month)}</Link>
                                    </td>
                                    <td className="py-3">{r.totals.employees}</td>
                                    <td className="py-3 font-medium">{formatMoney(r.totals.net)} ج.س</td>
                                    <td className="py-3">
                                        <span className={`px-3 py-1 rounded-full text-xs font-medium ${PAYROLL_STATUS_STYLES[r.status]}`}>{r.status_display}</span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </Card>
    );
}

// ---------------------------------------------------------------- summary

function SummaryTab({ notify }) {
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [data, setData] = useState(null);

    useEffect(() => {
        api.getAcademicYears().then((y) => {
            setYears(y);
            const current = y.find((x) => x.is_current) || y[0];
            if (current) setYearId(String(current.id));
        }).catch(() => {});
    }, []);

    useEffect(() => {
        if (!yearId) return;
        setData(null);
        api.getCashSummary({ year: yearId }).then(setData).catch((err) => notify('error', errorText(err, 'تعذر تحميل الملخص')));
    }, [yearId]);

    const t = data?.totals;
    const cards = t ? [
        { label: 'المحصّل من الرسوم', value: t.income, className: 'text-green-700' },
        { label: 'المصروفات', value: t.expenses, className: 'text-red-600' },
        { label: 'الرواتب المصروفة', value: t.salaries, className: 'text-red-600' },
        { label: 'السلف', value: t.advances, className: 'text-red-600' },
        { label: 'الصافي', value: t.net, className: Number(t.net) < 0 ? 'text-red-700' : 'text-green-700' },
    ] : [];

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <select value={yearId} onChange={(e) => setYearId(e.target.value)} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
                <button onClick={() => window.print()} className={`${btn} bg-gray-100 text-gray-700 print:hidden`}>طباعة</button>
                <p className="text-xs text-gray-500 basis-full">
                    على أساس نقدي: ما دخل الخزينة وما خرج منها فعلاً. الرواتب تُحسب في شهر صرفها، وخصم السلف لا يُحسب مرتين.
                </p>
            </div>
            {!data ? (
                <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" /></div>
            ) : (
                <>
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                        {cards.map((c) => (
                            <div key={c.label} className="bg-white rounded-2xl shadow p-4">
                                <p className="text-sm text-gray-500">{c.label}</p>
                                <p className={`text-xl font-bold ${c.className}`}><span dir="ltr">{formatMoney(c.value)}</span></p>
                            </div>
                        ))}
                    </div>
                    <Card title="حسب الشهر">
                        {data.months.length === 0 ? <p className="text-gray-500 text-sm">لا توجد حركة في هذا العام.</p> : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-gray-500 border-b border-gray-100">
                                            <th className="text-right font-medium py-2">الشهر</th>
                                            <th className="text-right font-medium py-2">الداخل</th>
                                            <th className="text-right font-medium py-2">المصروفات</th>
                                            <th className="text-right font-medium py-2">الرواتب</th>
                                            <th className="text-right font-medium py-2">السلف</th>
                                            <th className="text-right font-medium py-2">الصافي</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {data.months.map((m) => (
                                            <tr key={m.month}>
                                                <td className="py-2 font-medium">{monthLabel(m.month)}</td>
                                                <td className="py-2 text-green-700">{formatMoney(m.income)}</td>
                                                <td className="py-2">{formatMoney(m.expenses)}</td>
                                                <td className="py-2">{formatMoney(m.salaries)}</td>
                                                <td className="py-2">{formatMoney(m.advances)}</td>
                                                <td className={`py-2 font-bold ${Number(m.net) < 0 ? 'text-red-600' : 'text-green-700'}`}><span dir="ltr">{formatMoney(m.net)}</span></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                    {data.by_category.length > 0 && (
                        <Card title="المصروفات حسب البند">
                            <div className="space-y-2">
                                {data.by_category.map((c) => {
                                    const share = Number(t.expenses) ? (Number(c.total) / Number(t.expenses)) * 100 : 0;
                                    return (
                                        <div key={c.name} className="text-sm">
                                            <div className="flex justify-between mb-1"><span>{c.name}</span><span className="font-medium">{formatMoney(c.total)} ج.س</span></div>
                                            <div className="h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-primary-500" style={{ width: `${share}%` }} /></div>
                                        </div>
                                    );
                                })}
                            </div>
                        </Card>
                    )}
                </>
            )}
        </div>
    );
}

// ------------------------------------------------------------------- page

// ------------------------------------------------------------ by stage

function StagesTab({ notify }) {
    const { isOwner } = useAuth();
    const [years, setYears] = useState([]);
    const [yearId, setYearId] = useState('');
    const [data, setData] = useState(null);

    useEffect(() => {
        api.getAcademicYears().then((y) => {
            setYears(y);
            const current = y.find((x) => x.is_current) || y[0];
            if (current) setYearId(String(current.id));
        }).catch(() => {});
    }, []);
    useEffect(() => {
        if (!yearId) return;
        setData(null);
        api.getStageReport({ year: yearId }).then(setData).catch((err) => notify('error', errorText(err, 'تعذر تحميل التقرير')));
    }, [yearId]);

    const cols = [
        ['students', 'الطلاب'], ['billed', 'المستحق'], ['collected', 'المحصّل'], ['outstanding', 'المتبقي'],
        ['expenses', 'المصروفات'], ['salaries', 'الرواتب'], ['advances', 'السلف'], ['net', 'الصافي'],
    ];
    const cell = (row, key) => {
        if (row[key] === undefined) return <span className="text-gray-300">—</span>;
        if (key === 'students') return row[key];
        return <span dir="ltr" className={key === 'net' && Number(row[key]) < 0 ? 'text-red-600' : ''}>{formatMoney(row[key])}</span>;
    };
    const general = data?.general;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <select value={yearId} onChange={(e) => setYearId(e.target.value)} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
                <button onClick={() => window.print()} className={`${btn} bg-gray-100 text-gray-700 print:hidden`}>طباعة</button>
                <p className="text-xs text-gray-500 basis-full">
                    الرسوم عن طلاب العام الدراسي، والمصروفات والرواتب والسلف خلال مدته. ما سُجّل «عاماً للمدرسة» يظهر في سطر وحده ولا يُوزَّع على المراحل.
                </p>
            </div>
            {!data ? (
                <div className="flex justify-center py-10"><div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" /></div>
            ) : (
                <Card title={`حسب المرحلة · ${data.year}`}>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-gray-500 border-b border-gray-100">
                                    <th className="text-right font-medium py-2">المرحلة</th>
                                    {cols.map(([k, l]) => <th key={k} className="text-right font-medium py-2">{l}</th>)}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                                {data.stages.map((r) => (
                                    <tr key={r.id}>
                                        <td className="py-2 font-medium">{r.name}</td>
                                        {cols.map(([k]) => <td key={k} className="py-2">{cell(r, k)}</td>)}
                                    </tr>
                                ))}
                                {general && (
                                    <tr className="text-gray-600">
                                        <td className="py-2 font-medium">عام للمدرسة</td>
                                        {cols.map(([k]) => <td key={k} className="py-2">{cell(general, k)}</td>)}
                                    </tr>
                                )}
                            </tbody>
                            <tfoot>
                                <tr className="border-t-2 border-gray-200 font-bold text-gray-800">
                                    <td className="py-2">{general ? 'إجمالي المدرسة' : 'الإجمالي'}</td>
                                    {cols.map(([k]) => <td key={k} className="py-2">{cell(data.totals, k)}</td>)}
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                    {isOwner && !general && (
                        <p className="text-xs text-gray-500 mt-3">تعرض مرحلة واحدة؛ اختر «كل المراحل» أعلى الصفحة لترى إجمالي المدرسة.</p>
                    )}
                </Card>
            )}
        </div>
    );
}

const TABS = [
    { key: 'expenses', label: 'المصروفات', icon: Receipt, Component: ExpensesTab },
    { key: 'employees', label: 'الموظفون والسلف', icon: Users, Component: EmployeesTab },
    { key: 'payroll', label: 'الرواتب', icon: Banknote, Component: PayrollTab },
    { key: 'summary', label: 'الملخص المالي', icon: BarChart3, Component: SummaryTab },
    { key: 'stages', label: 'حسب المرحلة', icon: Layers, Component: StagesTab },
];
// Employees and payroll are the whole school's; staff limited to stages see their stages' money only.
const SCHOOL_WIDE_TABS = ['employees', 'payroll'];

function Expenses() {
    const { stageLimited } = useAuth();
    const tabs = stageLimited ? TABS.filter((t) => !SCHOOL_WIDE_TABS.includes(t.key)) : TABS;
    const [tab, setTab] = useState(() => sessionStorage.getItem('expensesTab') || 'expenses');
    const [toast, setToast] = useState(null);
    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };
    const choose = (key) => {
        sessionStorage.setItem('expensesTab', key);
        setTab(key);
    };
    const current = tabs.find((t) => t.key === tab) || tabs[0];
    const Current = current.Component;

    return (
        <div className="space-y-6 animate-fadeIn">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div className="print:hidden">
                <h1 className="text-2xl font-bold text-gray-800">المصروفات والرواتب</h1>
                <p className="text-gray-500">ما يخرج من الخزينة، والموظفون والسلف، وملخص الداخل والخارج</p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        onClick={() => choose(t.key)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${current.key === t.key ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                    >
                        <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                ))}
            </div>
            <Current notify={notify} />
        </div>
    );
}

export default Expenses;
