/** Employees and their salaries. */
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { errorText, formatDate, formatMoney, parseNumber, smallInputClass } from '../../../lib/format';
import { today, btn, Card, useStageOptions, StageSelect } from './ui';

// -------------------------------------------------------------- employees

const emptyEmployee = () => ({ name: '', job_title: '', phone: '', base_salary: '', lesson_rate: '', hired_on: '', stage: '' });

export function EmployeesTab({ notify }) {
    const { hasRole } = useAuth();
    const stages = useStageOptions();
    const [employees, setEmployees] = useState([]);
    const [accounts, setAccounts] = useState([]);
    // null until loaded, so a failed or pending load never reads «لا توجد سلف».
    const [advances, setAdvances] = useState(null);
    const [employeesError, setEmployeesError] = useState('');
    const [advancesError, setAdvancesError] = useState('');
    const [form, setForm] = useState(emptyEmployee());
    // One save at a time: a double click used to record a salary advance twice.
    const [saving, setSaving] = useState(false);
    const [advance, setAdvance] = useState({ employee: '', amount: '', monthly_deduction: '', given_on: today(), method: 'cash', notes: '' });

    const loadEmployees = () => {
        setEmployeesError('');
        api.getEmployees().then(setEmployees).catch((err) => setEmployeesError(errorText(err, 'تعذر تحميل الموظفين')));
    };
    const loadAdvances = () => {
        setAdvancesError('');
        api.getAdvances().then(setAdvances).catch((err) => setAdvancesError(errorText(err, 'تعذر تحميل السلف')));
    };
    const load = () => {
        loadEmployees();
        loadAdvances();
    };
    useEffect(load, []);
    useEffect(() => { api.getTeacherAccounts().then(setAccounts).catch(() => {}); }, []);

    const run = async (fn, message) => {
        if (saving) return false;
        setSaving(true);
        try {
            await fn();
            notify('success', message);
            load();
            return true;
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
            return false;
        } finally {
            setSaving(false);
        }
    };

    // Amounts may be typed with thousands separators or Arabic digits («١٥٠٬٠٠٠»).
    const amountOrWarn = (text, label) => {
        const value = parseNumber(text);
        if (Number.isNaN(value) || value < 0) {
            notify('error', `اكتب ${label} بالأرقام.`);
            return null;
        }
        return value;
    };

    const addEmployee = async (e) => {
        e.preventDefault();
        const salary = amountOrWarn(form.base_salary || '0', 'الراتب');
        const rate = salary === null ? null : amountOrWarn(form.lesson_rate || '0', 'أجر الحصة');
        if (rate === null) return;
        if (!salary && !rate) { notify('error', 'اكتب الراتب الأساسي أو أجر الحصة.'); return; }
        const ok = await run(() => api.saveEmployee({
            ...form, base_salary: salary, lesson_rate: rate, hired_on: form.hired_on || null,
            stage: form.stage ? Number(form.stage) : null,
        }), 'تمت إضافة الموظف');
        if (ok) setForm(emptyEmployee());
    };

    const editSalary = (emp, field = 'base_salary', label = 'الراتب الأساسي الجديد') => {
        const value = window.prompt(`${label} لـ ${emp.name} (يُطبّق على الكشوف القادمة):`, Number(emp[field]));
        if (value === null || value === '') return;
        const salary = parseNumber(value);
        if (Number.isNaN(salary) || salary < 0) {
            notify('error', 'اكتب المبلغ بالأرقام.');
            return;
        }
        run(() => api.saveEmployee({ id: emp.id, [field]: salary }), 'حُفظ المبلغ');
    };

    const addAdvance = async (e) => {
        e.preventDefault();
        const amount = amountOrWarn(advance.amount, 'مبلغ السلفة');
        const deduction = amount === null ? null : amountOrWarn(advance.monthly_deduction || advance.amount, 'القسط الشهري');
        if (amount === null || deduction === null) return;
        const ok = await run(() => api.createAdvance({
            ...advance, employee: Number(advance.employee), amount, monthly_deduction: deduction,
        }), 'تم تسجيل السلفة');
        if (ok) setAdvance({ ...advance, employee: '', amount: '', monthly_deduction: '', notes: '' });
    };

    const activeEmployees = employees.filter((e) => e.is_active);

    return (
        <div className="space-y-6">
            <Card title="الموظفون">
                <p className="text-sm text-gray-600 mb-4">كل من يتقاضى راتباً من المدرسة. الموظف المغادر يُوقف ولا يُحذف حفاظاً على سجل رواتبه.</p>
                {employeesError ? <LoadError message={employeesError} onRetry={loadEmployees} /> : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-gray-600 border-b border-gray-100">
                                <th className="text-right font-medium py-2">الاسم</th>
                                <th className="text-right font-medium py-2 hidden sm:table-cell">الوظيفة</th>
                                <th className="text-right font-medium py-2">الراتب الأساسي</th>
                                <th className="text-right font-medium py-2">رصيد السلف</th>
                                <th className="w-32" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {employees.map((emp) => (
                                <tr key={emp.id} className={emp.is_active ? '' : 'text-gray-600'}>
                                    <td className="py-2 font-medium">{emp.name}{!emp.is_active && ' (موقوف)'}</td>
                                                    <td className="py-2 hidden sm:table-cell">{emp.job_title || '-'}
                                        <div>
                                            <StageSelect value={emp.stage ? String(emp.stage) : ''} stages={stages} aria-label={`مرحلة ${emp.name}`}
                                                className="text-xs text-gray-600 bg-transparent"
                                                onChange={(v) => run(() => api.saveEmployee({ id: emp.id, stage: v ? Number(v) : null }), 'حُفظت المرحلة')} />
                                        </div>
                                    </td>
                                    <td className="py-2">
                                        <button data-write onClick={() => editSalary(emp)} className="hover:underline" title="تعديل الراتب">{formatMoney(emp.base_salary)}</button>
                                        <button data-write onClick={() => editSalary(emp, 'lesson_rate', 'أجر الحصة الجديد')} className="block text-xs text-gray-600 hover:underline">{Number(emp.lesson_rate) > 0 ? `+ ${formatMoney(emp.lesson_rate)} للحصة` : 'أجر بالحصة'}</button>
                                        {Number(emp.lesson_rate) > 0 && accounts.length > 0 && (
                                            <select data-write value={emp.account || ''} aria-label={`حساب المعلم ${emp.name}`} title="لحساب حصصه من جدول الحصص"
                                                onChange={(e) => run(() => api.saveEmployee({ id: emp.id, account: e.target.value ? Number(e.target.value) : null }), 'حُفظ حساب المعلم')}
                                                className="mt-1 block max-w-[160px] bg-transparent text-xs text-gray-600">
                                                <option value="">اربطه بحساب المعلم</option>
                                                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                            </select>
                                        )}
                                    </td>
                                    <td className={`py-2 ${Number(emp.advance_balance) > 0 ? 'text-amber-700 font-medium' : ''}`}>{formatMoney(emp.advance_balance)}</td>
                                    <td className="py-2 text-left">
                                        <button data-write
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
                )}
                <form onSubmit={addEmployee} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                    <label className="text-sm text-gray-600 col-span-2">الاسم
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">الوظيفة
                        <input value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} placeholder="معلم رياضيات" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">الهاتف
                        <input value={form.phone} inputMode="tel" dir="ltr" onChange={(e) => setForm({ ...form, phone: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">المرحلة
                        <StageSelect value={form.stage} stages={stages} onChange={(v) => setForm({ ...form, stage: v })} />
                    </label>
                    <label className="text-sm text-gray-600">الراتب الأساسي
                        <input type="text" inputMode="decimal" value={form.base_salary} onChange={(e) => setForm({ ...form, base_salary: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">أجر الحصة
                        <input type="text" inputMode="decimal" value={form.lesson_rate} onChange={(e) => setForm({ ...form, lesson_rate: e.target.value })} placeholder="لمن يُحسب بالحصة" className={smallInputClass} />
                    </label>
                    <button type="submit" disabled={saving} className={`${btn} bg-primary-700 text-white disabled:opacity-50`}><Plus className="w-4 h-4" /> موظف</button>
                </form>
            </Card>

            <Card title="السلف">
                <p className="text-sm text-gray-600 mb-4">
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
                        <input type="text" inputMode="decimal" min="1" required value={advance.amount} onChange={(e) => setAdvance({ ...advance, amount: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">القسط الشهري
                        <input type="text" inputMode="decimal" min="1" value={advance.monthly_deduction} onChange={(e) => setAdvance({ ...advance, monthly_deduction: e.target.value })} placeholder="كامل المبلغ" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">التاريخ
                        <input type="date" required value={advance.given_on} onChange={(e) => setAdvance({ ...advance, given_on: e.target.value })} className={smallInputClass} />
                    </label>
                    <button type="submit" disabled={saving} className={`${btn} bg-primary-700 text-white disabled:opacity-50`}><Plus className="w-4 h-4" /> سلفة</button>
                </form>
                {advancesError ? <LoadError message={advancesError} onRetry={loadAdvances} /> : advances && (
                <div className="divide-y divide-gray-100 text-sm">
                    {advances.length === 0 && <p className="text-gray-600">لا توجد سلف.</p>}
                    {advances.map((a) => (
                        <div key={a.id} className="py-2 flex items-center justify-between gap-3">
                            <span>
                                <b>{a.employee_name}</b> — {formatMoney(a.amount)} ج.س، قسط {formatMoney(a.monthly_deduction)}
                                <span className="text-gray-600"> · {formatDate(a.given_on)} · {a.method_display} · {a.created_by_name}</span>
                            </span>
                            {hasRole('admin') && (
                                <button data-write
                                    onClick={() => window.confirm('حذف السلفة؟ يُسمح فقط إن لم يبدأ خصمها.') && run(() => api.deleteAdvance(a.id), 'حُذفت السلفة')}
                                    title="حذف" className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    ))}
                </div>
                )}
            </Card>
        </div>
    );
}
