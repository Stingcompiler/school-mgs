import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Banknote, Printer, Undo2, Trash2, Plus } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import LoadError from '../../components/common/LoadError';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import {
    PAYMENT_METHODS, PAYROLL_STATUS_STYLES, countOf, errorText, formatDate, formatMoney, monthLabel, parseNumber, smallInputClass,
} from '../../lib/format';

const FIELDS = [
    { key: 'base_salary', label: 'الأساسي' },
    { key: 'allowances', label: 'بدلات وحوافز' },
    { key: 'deductions', label: 'خصومات' },
    { key: 'advance_deduction', label: 'خصم سلفة' },
];

function PayrollRun() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasRole, readOnly } = useAuth();
    const isAdmin = hasRole('admin');
    const [run, setRun] = useState(null);
    const [employees, setEmployees] = useState([]);
    const [addId, setAddId] = useState('');
    const [toast, setToast] = useState(null);
    const [loadError, setLoadError] = useState('');
    const [paying, setPaying] = useState(null);  // { method, paid_on } while the pay dialog is open

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 5000);
    };

    // `first`: opening the sheet, where a failure replaces the page with a retry.
    const load = (first = false) => api.getPayrollRun(id).then((data) => { setRun(data); setLoadError(''); }).catch((err) => {
        const message = errorText(err, 'تعذر تحميل كشف الرواتب');
        if (first) setLoadError(message); else notify('error', message);
    });
    useEffect(() => {
        setRun(null);
        setLoadError('');
        load(true);
        api.getEmployees(true).then(setEmployees).catch(() => {});
    }, [id]);

    if (loadError) return <LoadError message={loadError} onRetry={() => load(true)} />;

    if (!run) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent" />
            </div>
        );
    }

    const draft = run.status === 'draft';
    const title = `كشف رواتب ${monthLabel(run.year, run.month)}`;

    const saveField = async (line, key, value) => {
        const amount = parseNumber(value);
        if (value === '' || amount === Number(line[key])) return;
        if (Number.isNaN(amount) || amount < 0) {
            notify('error', 'اكتب المبلغ بالأرقام.');
            return;
        }
        try {
            await api.updatePayrollLine(id, line.id, { [key]: amount });
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
        load();
    };

    const act = async (action, data, message) => {
        try {
            await api.payrollAction(id, action, data);
            notify('success', message);
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر تنفيذ الإجراء'));
        }
    };

    // The whole month's net is recorded at once: method and date are chosen,
    // not typed, so a slip cannot record the wrong one.
    // Today in Khartoum (an ISO date from UTC would be yesterday just after midnight).
    const pay = () => setPaying({ method: 'cash', paid_on: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Khartoum' }).format(new Date()) });
    const confirmPay = async () => {
        await act('pay', paying, 'سُجّل صرف الرواتب');
        setPaying(null);
    };

    const removeLine = async (line) => {
        if (!window.confirm(`إزالة ${line.employee_name} من كشف هذا الشهر؟`)) return;
        try {
            await api.removePayrollLine(id, line.id);
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الإزالة'));
        }
    };

    const addEmployee = async () => {
        if (!addId) return;
        try {
            await api.addPayrollEmployee(id, Number(addId));
            setAddId('');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الإضافة'));
        }
    };

    const removeRun = async () => {
        if (!window.confirm('حذف هذا الكشف (مسودة)؟')) return;
        try {
            await api.deletePayrollRun(id);
            navigate('/dashboard/expenses');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحذف'));
        }
    };

    const missing = employees.filter((e) => !run.lines.some((l) => l.employee === e.id));

    return (
        <div className="space-y-6">
            <ConfirmDialog
                isOpen={!!paying}
                onClose={() => setPaying(null)}
                onConfirm={confirmPay}
                title="تسجيل صرف الرواتب"
                message={`صافي ${title}: ${formatMoney(run.totals.net)} ج.س لـ ${countOf(run.lines.length, ['موظف واحد', 'موظفَين', 'موظفين', 'موظفاً'])}. بعد التسجيل يُقفل الكشف.`}
                confirmLabel={`تسجيل صرف ${formatMoney(run.totals.net)} ج.س`}
            >
                {paying && (
                    <div className="space-y-3">
                        <fieldset>
                            <legend className="block text-gray-700 font-medium mb-2">طريقة الصرف</legend>
                            <div className="flex flex-wrap gap-2">
                                {PAYMENT_METHODS.map((m) => (
                                    <label key={m.value} className={`cursor-pointer rounded-xl px-3 py-2 text-sm ring-1 ${paying.method === m.value ? 'bg-primary-50 ring-primary-600 font-bold text-primary-800' : 'ring-gray-300 text-gray-700'}`}>
                                        <input type="radio" name="pay-method" value={m.value} checked={paying.method === m.value}
                                            onChange={() => setPaying({ ...paying, method: m.value })} className="sr-only" />
                                        {m.label}
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        <label className="block text-gray-700 font-medium">تاريخ الصرف
                            <input type="date" value={paying.paid_on} onChange={(e) => setPaying({ ...paying, paid_on: e.target.value })}
                                className={`${smallInputClass} mt-1`} />
                        </label>
                    </div>
                )}
            </ConfirmDialog>
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}

            <div className="hidden print:block text-center">
                <h1 className="text-xl font-bold">{schoolName}</h1>
                <p>{title}</p>
                {draft
                    ? <p className="mt-2 inline-block border-2 border-black px-3 py-1 font-bold">مسودة — غير معتمد</p>
                    : <p className="text-sm">الحالة: {run.status_display}{run.approved_by_name && ` — اعتمده ${run.approved_by_name}`}</p>}
            </div>

            <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
                <div>
                    <Link to="/dashboard/expenses" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-primary-600 mb-2">
                        <ArrowRight className="w-4 h-4" /> المصروفات والرواتب
                    </Link>
                    <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
                    <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium ${PAYROLL_STATUS_STYLES[run.status]}`}>{run.status_display}</span>
                    <p className="text-sm text-gray-600 mt-2">
                        {run.approved_by_name && `اعتمده ${run.approved_by_name} · `}
                        {run.paid_on && `صُرف ${formatDate(run.paid_on)} (${run.paid_method_display}) بواسطة ${run.paid_by_name}`}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {isAdmin && draft && (
                        <button data-write onClick={() => window.confirm(`اعتماد كشف ${monthLabel(run.year, run.month)} بصافي ${formatMoney(run.totals.net)} ج.س؟`) && act('approve', {}, 'اعتُمد الكشف')} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 text-white text-sm font-medium">
                            <CheckCircle2 className="w-4 h-4" /> اعتماد
                        </button>
                    )}
                    {run.status === 'approved' && (
                        <button data-write onClick={pay} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-green-600 text-white text-sm font-medium">
                            <Banknote className="w-4 h-4" /> تسجيل الصرف
                        </button>
                    )}
                    {isAdmin && run.status === 'approved' && (
                        <button data-write onClick={() => act('reopen', {}, 'أُعيد الكشف لمسودة')} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">
                            <Undo2 className="w-4 h-4" /> إعادة لمسودة
                        </button>
                    )}
                    <button onClick={() => window.print()} title="طباعة" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm">
                        <Printer className="w-4 h-4" />
                    </button>
                    {isAdmin && draft && (
                        <button data-write onClick={removeRun} title="حذف الكشف" className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-red-50 text-red-600 text-sm">
                            <Trash2 className="w-4 h-4" />
                        </button>
                    )}
                </div>
            </div>

            {draft && (
                <div className="p-4 rounded-xl bg-blue-50 text-blue-800 text-sm print:hidden">
                    عدّل المبالغ في الخانات ثم انتقل منها للحفظ. خصم السلفة مقترح من القسط الشهري ولا يتجاوز رصيد السلفة.
                    {!isAdmin && ' يعتمد الكشفَ مديرُ النظام.'}
                </div>
            )}

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-x-auto print:shadow-none">
                <table className="w-full text-sm border-collapse">
                    <thead>
                        <tr className="bg-gray-50 text-gray-600">
                            {/* The name stays in view while the amounts scroll sideways on a phone. */}
                            <th className="sticky right-0 z-10 bg-gray-50 text-right font-medium p-3 min-w-[140px] print:static">الموظف</th>
                            {FIELDS.map((f) => <th key={f.key} className="text-center font-medium p-3">{f.label}</th>)}
                            <th className="text-center font-medium p-3">الإجمالي</th>
                            <th className="text-center font-medium p-3">الصافي</th>
                            <th className="text-center font-medium p-3 hidden print:table-cell">التوقيع</th>
                            {draft && <th className="w-10 print:hidden" />}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {run.lines.map((line) => (
                            <tr key={line.id}>
                                <td className="sticky right-0 z-10 bg-white p-3 print:static">
                                    <div className="font-medium text-gray-800">{line.employee_name}</div>
                                    <div className="text-xs text-gray-600">
                                        {line.job_title}
                                        {Number(line.advance_balance) > 0 && <span className="text-amber-700"> · رصيد سلفة {formatMoney(line.advance_balance)}</span>}
                                    </div>
                                </td>
                                {FIELDS.map((f) => (
                                    <td key={f.key} className="p-1 text-center">
                                        {draft ? (
                                            <input
                                                key={`${line.id}-${f.key}-${line[f.key]}`}
                                                type="text" inputMode="decimal"
                                                min="0"
                                                defaultValue={Number(line[f.key])}
                                                readOnly={readOnly}
                                                onBlur={(e) => saveField(line, f.key, e.target.value)}
                                                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                                                aria-label={`${line.employee_name} — ${f.label}`}
                                                className="w-28 px-2 py-1.5 text-center rounded-lg border border-gray-200 outline-none focus:ring-2 focus:ring-primary-500/30 print:border-0"
                                            />
                                        ) : formatMoney(line[f.key])}
                                    </td>
                                ))}
                                <td className="p-3 text-center text-gray-800">{formatMoney(Number(line.base_salary) + Number(line.allowances))}</td>
                                <td className="p-3 text-center font-bold text-gray-800">{formatMoney(line.net)}</td>
                                <td className="p-3 hidden print:table-cell w-32" />
                                {draft && (
                                    <td className="p-1 print:hidden">
                                        <button data-write onClick={() => removeLine(line)} title="إزالة من الكشف" className="p-2 text-red-500 hover:bg-red-50 rounded-lg">
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                    <tfoot className="bg-gray-50 font-bold text-gray-800">
                        <tr>
                            <td className="sticky right-0 z-10 bg-gray-50 p-3 print:static">الإجمالي ({run.totals.employees})</td>
                            {FIELDS.map((f) => <td key={f.key} className="p-3 text-center">{formatMoney(run.totals[f.key])}</td>)}
                            <td className="p-3 text-center">{formatMoney(Number(run.totals.base_salary) + Number(run.totals.allowances))}</td>
                            <td className="p-3 text-center">{formatMoney(run.totals.net)}</td>
                            <td className="hidden print:table-cell" />
                            {draft && <td className="print:hidden" />}
                        </tr>
                    </tfoot>
                </table>
            </div>

            {draft && missing.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 print:hidden">
                    <select value={addId} onChange={(e) => setAddId(e.target.value)} aria-label="إضافة موظف" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                        <option value="">إضافة موظف غير موجود في الكشف</option>
                        {missing.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <button data-write onClick={addEmployee} disabled={!addId} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm disabled:opacity-50">
                        <Plus className="w-4 h-4" /> إضافة
                    </button>
                </div>
            )}

            <div className="hidden print:grid grid-cols-3 gap-8 pt-10 text-sm">
                <p>أعدّه: ..................</p>
                <p>المحاسب: ..................</p>
                <p>مدير المدرسة: ..................</p>
            </div>
        </div>
    );
}

export default PayrollRun;
