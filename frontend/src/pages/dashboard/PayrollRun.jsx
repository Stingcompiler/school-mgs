import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Banknote, Printer, Undo2, Trash2, Plus } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import LoadError from '../../components/common/LoadError';
import LessonCounts from './payroll/LessonCounts';
import PaySalaries from './payroll/PaySalaries';
import PaymentsList from './payroll/PaymentsList';
import {
    PAYROLL_STATUS_STYLES, errorText, formatDate, formatMoney, monthLabel, parseNumber,
} from '../../lib/format';

// The lesson columns show only when someone in the sheet is paid by the lesson.
const ALL_FIELDS = [
    { key: 'base_salary', label: 'الأساسي' },
    { key: 'lessons', label: 'الحصص', lesson: true, plain: true },
    { key: 'lesson_rate', label: 'أجر الحصة', lesson: true },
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
    const [paying, setPaying] = useState(false);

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
    const byLesson = run.lines.some((l) => Number(l.lesson_rate) > 0);
    const FIELDS = ALL_FIELDS.filter((f) => byLesson || !f.lesson);
    const gross = (l) => Number(l.base_salary) + Number(l.lesson_pay) + Number(l.allowances);
    const owed = Number(run.totals.net) - Number(run.totals.paid);
    const inParts = run.status === 'approved' && Number(run.totals.paid) > 0;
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

    const recordPay = async (data) => {
        const now = await api.payrollAction(id, 'pay', data);
        notify('success', now.status === 'paid' ? 'سُجّل الصرف، واكتمل كشف الشهر' : 'سُجّل الصرف، والباقي متأخرات');
        load();
    };
    const voidPayment = async (payment, reason) => {
        await api.payrollAction(id, `payments/${payment}/void`, { reason });
        notify('success', 'أُلغي الصرف');
        load();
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
            <PaySalaries isOpen={paying} onClose={() => setPaying(false)} onPay={recordPay} title={title} lines={run.lines} />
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
                    <Link to="/dashboard/expenses" className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-primary-700 mb-2">
                        <ArrowRight className="w-4 h-4" /> المصروفات والرواتب
                    </Link>
                    <h1 className="text-2xl font-bold text-gray-800">{title}</h1>
                    <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium ${PAYROLL_STATUS_STYLES[run.status]}`}>{run.status_display}</span>
                    <p className="text-sm text-gray-600 mt-2">
                        {run.approved_by_name && `اعتمده ${run.approved_by_name} · `}
                        {run.paid_on && `اكتمل صرفه ${formatDate(run.paid_on)}${run.paid_method_display && ` (${run.paid_method_display})`} بواسطة ${run.paid_by_name}`}
                        {inParts && <b className="text-gray-800">صُرف {formatMoney(run.totals.paid)} وبقي {formatMoney(owed)} ج.س</b>}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {isAdmin && draft && (
                        <button data-write onClick={() => window.confirm(`اعتماد كشف ${monthLabel(run.year, run.month)} بصافي ${formatMoney(run.totals.net)} ج.س؟`) && act('approve', {}, 'اعتُمد الكشف')} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                            <CheckCircle2 className="w-4 h-4" /> اعتماد
                        </button>
                    )}
                    {run.status === 'approved' && (
                        <button data-write onClick={() => setPaying(true)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                            <Banknote className="w-4 h-4" /> تسجيل الصرف
                        </button>
                    )}
                    {isAdmin && run.status === 'approved' && !inParts && (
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
                    عدّل المبالغ في الخانات ثم انتقل منها للحفظ. {byLesson && 'اكتب عدد حصص الشهر لمن يُحسب أجره بالحصة، أو خذه من جدول الحصص. '}خصم السلفة مقترح من القسط الشهري ولا يتجاوز رصيد السلفة.
                    {!isAdmin && ' يعتمد الكشفَ مديرُ النظام.'}
                </div>
            )}

            {draft && byLesson && <LessonCounts runId={id} onFilled={() => { notify('success', 'كُتبت أعداد الحصص في الكشف'); load(); }} />}

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-x-auto print:shadow-none">
                <table className="w-full text-sm border-collapse">
                    <thead>
                        <tr className="bg-gray-50 text-gray-600">
                            {/* The name stays in view while the amounts scroll sideways on a phone. */}
                            <th className="sticky right-0 z-10 bg-gray-50 text-right font-medium p-3 min-w-[140px] print:static">الموظف</th>
                            {FIELDS.map((f) => <th key={f.key} className="text-center font-medium p-3">{f.label}</th>)}
                            <th className="text-center font-medium p-3">الإجمالي</th>
                            <th className="text-center font-medium p-3">الصافي</th>
                            {inParts && <th className="text-center font-medium p-3">المصروف</th>}
                            {inParts && <th className="text-center font-medium p-3">المتبقي</th>}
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
                                        {line.arrears && <span className="block text-red-700">متأخرات من أشهر سابقة {formatMoney(line.arrears)}</span>}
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
                                        ) : f.plain ? line[f.key] : formatMoney(line[f.key])}
                                    </td>
                                ))}
                                <td className="p-3 text-center text-gray-800">{formatMoney(gross(line))}</td>
                                <td className="p-3 text-center font-bold text-gray-800">{formatMoney(line.net)}</td>
                                {inParts && <td className="p-3 text-center text-gray-800">{formatMoney(line.paid)}</td>}
                                {inParts && <td className={`p-3 text-center ${Number(line.owed) > 0 ? 'font-bold text-red-700' : 'text-gray-600'}`}>{formatMoney(line.owed)}</td>}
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
                            {FIELDS.map((f) => <td key={f.key} className="p-3 text-center">{f.lesson ? '' : formatMoney(run.totals[f.key])}</td>)}
                            <td className="p-3 text-center">{formatMoney(gross(run.totals))}</td>
                            <td className="p-3 text-center">{formatMoney(run.totals.net)}</td>
                            {inParts && <td className="p-3 text-center">{formatMoney(run.totals.paid)}</td>}
                            {inParts && <td className="p-3 text-center">{formatMoney(owed)}</td>}
                            <td className="hidden print:table-cell" />
                            {draft && <td className="print:hidden" />}
                        </tr>
                    </tfoot>
                </table>
            </div>

            {run.payments.length > 0 && <PaymentsList payments={run.payments} canVoid={isAdmin} onVoid={voidPayment} />}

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
