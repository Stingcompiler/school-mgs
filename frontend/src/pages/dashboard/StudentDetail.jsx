import { useEffect, useRef, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import FeeSummary from '../../components/common/FeeSummary';
import LoadError from '../../components/common/LoadError';
import { savedAtOf } from '../../lib/offline';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import PaymentModal from '../../components/dashboard/PaymentModal';
import PortalAccessCard from '../../components/dashboard/PortalAccessCard';
import AttendanceSummary from '../../components/students/AttendanceSummary';
import PersonalInfoCard from '../../components/students/PersonalInfoCard';
import DeleteStudent from '../../components/students/DeleteStudent';
import FamilyPanel from '../../components/students/FamilyPanel';
import RecentChanges from '../../components/students/RecentChanges';
import WaitingSlips from '../../components/students/WaitingSlips';
import TuitionDiscount from '../../components/students/TuitionDiscount';
import JoiningModal from '../../components/students/JoiningModal';
import {
    AddChargeModal, CloseEnrollmentModal, DiscountModal, NewEnrollmentModal,
} from '../../components/students/EnrollmentModals';
import { LOCALE, errorText, formatDate, formatMoney, khartoumToday } from '../../lib/format';
import {
    ArrowRight, Edit, BookOpen,
    CreditCard, FileText, Plus, ScrollText, CalendarCheck, Percent, Trash2, Printer
} from 'lucide-react';

const STATUS_STYLES = {
    active: 'bg-green-100 text-green-700',
    promoted: 'bg-primary-100 text-primary-700',
    repeated: 'bg-amber-100 text-amber-700',
    graduated: 'bg-accent-100 text-accent-700',
    transferred: 'bg-gray-100 text-gray-700',
    withdrawn: 'bg-red-100 text-red-700',
};

function DeliveryStatus({ title, status }) {
    return (
        <div className="flex flex-wrap justify-between gap-2 py-3">
            <dt className="font-medium text-gray-800">{title}</dt>
            <dd className="text-gray-600">
                {status?.is_delivered ? 'تم التسليم' : 'لم يُسلّم بعد'}
                {status?.is_delivered && status.delivered_at && ` · ${formatDate(status.delivered_at)}`}
            </dd>
        </div>
    );
}

const formatSavedAt = (at) => new Date(at).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

function StudentDetail() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const navigate = useNavigate();
    const { state } = useLocation();
    const { hasRole } = useAuth();
    const canEditStudent = hasRole('admin', 'registrar');
    const canPay = hasRole('admin', 'finance');
    const canSeeFinance = hasRole('admin', 'finance', 'registrar');
    const isAdmin = hasRole('admin');

    const [student, setStudent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [modal, setModal] = useState(null); // {type, enrollment?, charge?}
    const [toast, setToast] = useState(null);

    const [loadError, setLoadError] = useState('');
    // The latest request wins: a slow answer for the previous student (e.g.
    // after switching to a sibling) must never land on this one's page.
    const latest = useRef(0);

    // Opening another student starts clean: no old name, balance or dialog.
    useEffect(() => {
        setStudent(null);
        setModal(null);
        setLoading(true);
        loadStudent();
    }, [id]);

    // Only a student that does not exist (or is outside this account's stages)
    // goes back to the list; a dropped connection keeps the page with a retry.
    const loadStudent = async () => {
        const request = ++latest.current;
        const forId = id;
        setLoadError('');
        try {
            const data = await api.getStudent(forId);
            if (request !== latest.current) return;
            setStudent(data);
        } catch (error) {
            if (request !== latest.current) return;
            const shownIsThis = student && String(student.id) === String(forId);
            if (error.status === 404) navigate('/dashboard/students');
            else if (!shownIsThis) setLoadError(errorText(error, 'تعذر تحميل ملف الطالب'));
            else showToast('error', errorText(error, 'تعذر تحديث ملف الطالب'));
        } finally {
            if (request === latest.current) setLoading(false);
        }
    };

    const showToast = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };

    const closeModalAndReload = (message) => {
        setModal(null);
        loadStudent();
        if (message) showToast('success', message);
    };

    const handlePaymentSuccess = (result) => {
        setModal(null);
        if (result.queued) { navigate(`/dashboard/offline-payments/${result.slip}`); return; }
        // Straight to the receipt so the cashier can print it.
        if (result.receipt?.id) {
            navigate(`/dashboard/receipts/${result.receipt.id}`, {
                state: { unlocked: result.uniform_unlocked, alreadyRecorded: result.already_recorded },
            });
            return;
        }
        closeModalAndReload('حُفظ التحويل بانتظار التأكيد. أكّده من صفحة المالية بعد ظهوره في الحساب.');
    };

    const handleDeleteCharge = async (charge) => {
        try {
            await api.deleteCharge(charge.id);
            closeModalAndReload('تم حذف المطالبة');
        } catch (err) {
            setModal(null);
            showToast('error', errorText(err, 'تعذر حذف المطالبة'));
        }
    };


    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    if (loadError) return <LoadError message={loadError} onRetry={() => { setLoading(true); loadStudent(); }} />;
    // Nothing to act on until the student shown is the one in the address.
    if (!student || String(student.id) !== String(id)) return null;

    const enrollments = student.enrollments || [];
    const current = enrollments.find((e) => e.id === student.current_enrollment) || null;
    const shown = current || enrollments[0] || null;
    const today = khartoumToday();
    // This student's own figures came from the saved copy (the network failed):
    // say so beside them, not only in the shared banner another request can clear.
    const savedAt = savedAtOf(student);
    // Staff without money access get no totals (the server leaves them out).
    const totalOwedAllYears = enrollments.reduce((sum, e) => sum + Number(e.totals?.remaining || 0), 0);

    return (
        <div className="space-y-6">
            {toast && (
                <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>
                    {toast.message}
                </div>
            )}

            {/* Print Header */}
            <div className="hidden print:block text-center mb-6 border-b-2 border-gray-800 pb-4">
                <h1 className="text-2xl font-bold mb-2">{schoolName}</h1>
                <h2 className="text-xl font-bold mb-2">تقرير بيانات الطالب</h2>
                <div className="flex justify-between mt-2 text-sm text-gray-600 px-4">
                    <p>التاريخ: {new Date().toLocaleDateString(LOCALE)}</p>
                    <p>العام الدراسي: {shown?.academic_year_name || '-'}</p>
                </div>
            </div>

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:mb-6">
                <div className="flex items-center gap-4">
                    <Link to="/dashboard/students" state={state?.list} aria-label="العودة إلى قائمة الطلاب" className="p-2 rounded-lg hover:bg-gray-100 transition-colors print:hidden">
                        <ArrowRight className="w-5 h-5" />
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800">{student.name}</h1>
                        <p className="text-gray-600 font-mono">{student.student_code}</p>
                        {canSeeFinance && shown && (
                            <p className="mt-1 text-sm text-gray-700 print:hidden">
                                المتبقي لعام <bdi>{shown.academic_year_name}</bdi> <strong>{formatMoney(shown.totals.remaining)} ج.س</strong>
                                {enrollments.length > 1 && ` · لكل الأعوام ${formatMoney(totalOwedAllYears)} ج.س`}
                            </p>
                        )}
                        {savedAt !== null && (
                            <p role="status" className="mt-1 text-sm text-amber-800 print:hidden">
                                نسخة محفوظة على هذا الجهاز من {formatSavedAt(savedAt)}، وقد لا تشمل آخر الدفعات.{' '}
                                <button type="button" onClick={() => loadStudent()} className="font-bold underline">تحديث</button>
                            </p>
                        )}
                    </div>
                </div>
                <div className="flex flex-wrap gap-3 print:hidden">
                    {canPay && (
                        <button data-write
                            onClick={() => setModal({ type: 'pay', enrollment: shown })}
                            disabled={totalOwedAllYears <= 0}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                        >
                            <CreditCard className="w-4 h-4" />
                            تسجيل دفعة
                        </button>
                    )}
                    {canEditStudent && (
                        <Link data-write
                            to={`/dashboard/students/${id}/edit`}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-gray-700 hover:underline font-medium"
                        >
                            <Edit className="w-4 h-4" />
                            تعديل
                        </Link>
                    )}
                    {canEditStudent && (
                        <Link to={`/dashboard/students/${id}/letters`} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-gray-700 hover:underline font-medium">
                            <ScrollText className="w-4 h-4" />
                            شهادة نقل أو خطاب قيد
                        </Link>
                    )}
                    <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-gray-700 hover:underline font-medium"
                    >
                        <FileText className="w-4 h-4" />
                        طباعة
                    </button>
                </div>
            </div>

            {state?.saved && (
                <p role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-green-50 p-4 text-sm text-green-800 print:hidden">
                    {state.saved === 'added' ? 'أُضيف الطالب إلى سجل المدرسة.' : 'حُفظت التعديلات.'}
                    {state.saved === 'added' && canEditStudent && <Link to="/dashboard/students/new" className="py-1 font-bold underline">إضافة طالب آخر</Link>}
                </p>
            )}

            {canSeeFinance && <WaitingSlips studentId={student.id} onSent={loadStudent} />}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 print:block">
                <div className="lg:col-span-2 space-y-6 print:w-full">
                    <PersonalInfoCard student={student} canEdit={canEditStudent} />

                    {/* Academic Info Card */}
                    <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 print:shadow-none print:border print:border-gray-300 print:p-4">
                        <h2 className="font-bold text-gray-800 mb-4 flex items-center gap-2 print:text-lg">
                            <BookOpen className="w-5 h-5 text-accent-600 print:hidden" />
                            البيانات الأكاديمية
                        </h2>
                        {!current && (
                            <div className="mb-4 p-3 rounded-xl bg-amber-50 text-amber-800 text-sm flex flex-wrap items-center justify-between gap-2 print:hidden">
                                <span>الطالب غير مقيد في العام الدراسي الحالي.</span>
                                {canEditStudent && (
                                    <button data-write onClick={() => setModal({ type: 'enroll' })} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium">
                                        قيد في عام دراسي
                                    </button>
                                )}
                            </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 print:grid-cols-3">
                            <div className="py-2 print:bg-transparent print:border print:border-gray-200">
                                <p className="text-sm text-primary-700 print:text-black">الصف</p>
                                <p className="font-bold text-primary-700 text-lg print:text-black">{shown?.class_name || '-'}</p>
                            </div>
                            <div className="py-2 print:bg-transparent print:border print:border-gray-200">
                                <p className="text-sm text-accent-600 print:text-black">التخصص</p>
                                <p className="font-bold text-accent-700 text-lg print:text-black">{shown?.has_specialization ? shown.specialization_display : '-'}</p>
                            </div>
                            {hasRole('admin', 'registrar', 'academic') ? (
                                <Link
                                    to={`/dashboard/students/${student.id}/report-card${shown ? `?year=${shown.academic_year}` : ''}`}
                                    className="p-4 rounded-xl bg-amber-50 hover:bg-amber-100 transition-colors print:hidden"
                                >
                                    <p className="text-sm text-amber-600">النتائج</p>
                                    <p className="font-bold text-amber-700 text-lg">كشف الدرجات ←</p>
                                </Link>
                            ) : <div />}
                            {student.result && (
                                <div className="sm:col-span-3 p-3 rounded-xl bg-gray-50 text-sm text-gray-600 print:hidden">
                                    نتيجة مسجلة قبل نظام الامتحانات: المجموع {student.result.total_score}
                                    {(student.result.subjects || []).length > 0 && (
                                        <> — {student.result.subjects.map((s) => `${s.subject_name}: ${Number(s.score)}`).join('، ')}</>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Enrollments by year, with their charges */}
                    {enrollments.map((enrollment) => (
                        <div key={enrollment.id} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:shadow-none print:border print:border-gray-300 print:p-4 print:break-inside-avoid">
                            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                                <div>
                                    <h2 className="font-bold text-gray-800 flex items-center gap-2 print:text-lg">
                                        <CalendarCheck className="w-5 h-5 text-primary-700 print:hidden" />
                                        {enrollment.academic_year_name} — {enrollment.class_name}
                                    </h2>
                                    <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium ${STATUS_STYLES[enrollment.status] || ''}`}>
                                        {enrollment.status_display}
                                    </span>
                                    {(enrollment.certificate?.registered_on || enrollment.certificate?.seat_number) && (
                                        <p className="text-sm text-gray-700 mt-2">
                                            امتحان الشهادة: {enrollment.certificate.seat_number ? <>رقم الجلوس <bdi className="font-bold">{enrollment.certificate.seat_number}</bdi></> : 'سُجّل، ولم يصل رقم الجلوس'}
                                            {enrollment.certificate.center && ` · المركز: ${enrollment.certificate.center}`}
                                        </p>
                                    )}
                                    {enrollment.joined_on && (
                                        <p className="text-sm text-gray-700 mt-2">
                                            التحق في <bdi>{formatDate(enrollment.joined_on)}</bdi>
                                            {canSeeFinance && (enrollment.fee_months ? ` · الرسوم الدراسية عن ${enrollment.fee_months} من ${enrollment.year_months} ${enrollment.year_months > 10 ? 'شهراً' : 'أشهر'}` : ' · الرسوم الدراسية للعام كاملاً')}
                                        </p>
                                    )}
                                    {enrollment.attendance && <div className="mt-2"><AttendanceSummary data={enrollment.attendance} /></div>}
                                    {enrollment.notes && <p className="text-sm text-gray-600 mt-2 whitespace-pre-line">{enrollment.notes}</p>}
                                </div>
                                <div className="flex flex-wrap gap-2 print:hidden">
                                    {/* The button at the top is for the year shown there. */}
                                    {canPay && enrollment.id !== shown?.id && Number(enrollment.totals.remaining) > 0 && (
                                        <button data-write onClick={() => setModal({ type: 'pay', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 text-sm font-medium">
                                            <CreditCard className="w-4 h-4" /> دفعة
                                        </button>
                                    )}
                                    {canPay && (
                                        <button data-write onClick={() => setModal({ type: 'charge', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm font-medium">
                                            <Plus className="w-4 h-4" /> مطالبة
                                        </button>
                                    )}
                                    {isAdmin && canSeeFinance && Number(enrollment.totals.remaining) > 0 && (
                                        <button data-write onClick={() => setModal({ type: 'percent', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm font-medium">
                                            خصم بنسبة
                                        </button>
                                    )}
                                    {isAdmin && enrollment.status === 'active' && (
                                        <button data-write onClick={() => setModal({ type: 'joining', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm font-medium">
                                            تاريخ الالتحاق
                                        </button>
                                    )}
                                    {canEditStudent && enrollment.status === 'active' && (
                                        <button data-write onClick={() => setModal({ type: 'close', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-700 text-sm font-medium">
                                            قرار نهاية العام
                                        </button>
                                    )}
                                </div>
                            </div>

                            {canSeeFinance && (
                                <>
                                    <FeeSummary totals={enrollment.totals} />
                                    {enrollment.pending_transfers?.length > 0 && (
                                        <div className="mb-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                                            <p className="font-bold">بانتظار التأكيد، ولم يُخصم من المتبقي:</p>
                                            {enrollment.pending_transfers.map((t) => (
                                                <p key={t.id}>{formatMoney(t.amount)} ج.س · {t.method_display} <bdi dir="ltr" className="break-all">{t.reference}</bdi> · {formatDate(t.sent_on)}</p>
                                            ))}
                                            {canPay && <Link to="/dashboard/finance?tab=transfers" className="font-bold underline print:hidden">مراجعتها في المالية</Link>}
                                        </div>
                                    )}
                                    {Number(enrollment.totals.credit) > 0 && (
                                        <p className="text-sm text-accent-700 mb-3">مبلغ مدفوع لم يُخصَّص لمطالبة: {formatMoney(enrollment.totals.credit)} ج.س</p>
                                    )}

                                    {enrollment.charges.length === 0 ? (
                                        <p className="text-center text-gray-600 py-4 text-sm">
                                            لا توجد مطالبات. أضف خطة رسوم لهذا الصف من الإعدادات ثم طبّقها، أو أضف مطالبة يدوياً.
                                        </p>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="text-gray-600 border-b border-gray-100">
                                                        <th className="py-2 text-right font-medium">البند</th>
                                                        <th className="py-2 text-right font-medium hidden sm:table-cell">الاستحقاق</th>
                                                        <th className="py-2 text-right font-medium">الصافي</th>
                                                        <th className="py-2 text-right font-medium">المسدد</th>
                                                        <th className="py-2 text-right font-medium">المتبقي</th>
                                                        {isAdmin && <th className="py-2 print:hidden"></th>}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-gray-50">
                                                    {enrollment.charges.map((c) => {
                                                        const left = Number(c.remaining);
                                                        const overdue = left > 0 && c.due_date && c.due_date < today;
                                                        return (
                                                            <tr key={c.id}>
                                                                <td className="py-2">
                                                                    <p className="font-medium text-gray-800">{c.description}</p>
                                                                    {c.plan_amount && <p className="text-xs text-gray-600">للعام كاملاً {formatMoney(c.plan_amount)}</p>}
                                                                    {Number(c.discount) > 0 && (
                                                                        <p className="text-xs text-accent-700">خصم {formatMoney(c.discount)} — {c.discount_reason}</p>
                                                                    )}
                                                                </td>
                                                                <td className={`py-2 hidden sm:table-cell ${overdue ? 'text-red-600 font-medium' : 'text-gray-600'}`}>
                                                                    {c.due_date ? formatDate(c.due_date) : '-'}
                                                                </td>
                                                                <td className="py-2">{formatMoney(c.net_amount)}</td>
                                                                <td className="py-2 text-primary-700">{formatMoney(c.paid)}</td>
                                                                <td className={`py-2 font-bold ${overdue ? 'text-red-700' : 'text-gray-800'}`}>
                                                                    {left > 0 ? formatMoney(left) : 'مسدد'}
                                                                </td>
                                                                {isAdmin && (
                                                                    <td className="py-2 print:hidden">
                                                                        <div className="flex gap-1 justify-end">
                                                                            <button data-write title="خصم أو إعفاء" aria-label="خصم أو إعفاء" onClick={() => setModal({ type: 'discount', charge: c })} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600">
                                                                                <Percent className="w-4 h-4" />
                                                                            </button>
                                                                            {Number(c.paid) === 0 && (
                                                                                <button data-write title="حذف" aria-label="حذف المطالبة" onClick={() => setModal({ type: 'deleteCharge', charge: c })} className="p-1.5 rounded-lg hover:bg-red-50 text-red-500">
                                                                                    <Trash2 className="w-4 h-4" />
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    </td>
                                                                )}
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    ))}
                </div>

                {/* Sidebar */}
                <div className="space-y-6 print:hidden">
                    {canSeeFinance && <FamilyPanel studentId={student.id} onHeld={() => handlePaymentSuccess({})} />}
                    {canEditStudent && <PortalAccessCard studentId={student.id} studentName={student.name} />}

                    <section className="border-y border-gray-200 py-3">
                        <h2 className="font-bold text-gray-900">
                            تسليم الزي والكتب
                            {student.uniform_status?.academic_year_name && <span className="font-normal text-gray-600"> · <bdi>{student.uniform_status.academic_year_name}</bdi></span>}
                        </h2>
                        <dl className="divide-y divide-gray-200">
                            <DeliveryStatus title="الزي" status={student.uniform_status} />
                            <DeliveryStatus title="الكتب" status={student.book_status} />
                        </dl>
                        {(!student.uniform_status?.is_delivered || !student.book_status?.is_delivered) && (
                            <p className="text-sm text-gray-600">يُسلَّم الزي والكتب كل عام بعد سداد القسط الأول من رسوم ذلك العام كاملاً.</p>
                        )}
                    </section>

                    {isAdmin && <RecentChanges studentId={student.id} version={student} />}

                    {canSeeFinance && (
                        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                            <h2 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
                                <FileText className="w-5 h-5" />
                                الإيصالات
                            </h2>
                            {student.receipts?.length > 0 ? (
                                <div className="divide-y divide-gray-200">
                                    {student.receipts.map((receipt) => (
                                        <div key={receipt.id} className="py-3 text-sm flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className={`font-bold ${receipt.voided_at ? 'text-gray-600 line-through' : 'text-primary-800'}`}>{formatMoney(receipt.amount)} ج.س{receipt.voided_at && <span className="mr-2 text-xs text-red-700 no-underline inline-block">ملغى</span>}</p>
                                                <p className="text-gray-600 truncate">
                                                    {receipt.academic_year_name} · {receipt.method_display} · {formatDate(receipt.paid_at)}
                                                </p>
                                            </div>
                                            {hasRole('admin', 'finance') && (
                                                <Link to={`/dashboard/receipts/${receipt.id}`} title="عرض وطباعة" aria-label="عرض الإيصال" className="p-2 rounded-lg hover:bg-gray-200 text-gray-600 shrink-0">
                                                    <Printer className="w-4 h-4" />
                                                </Link>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-center text-gray-600 py-4">لا توجد إيصالات</p>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {isAdmin && <DeleteStudent student={student} />}

            <ConfirmDialog
                isOpen={modal?.type === 'deleteCharge'}
                onClose={() => setModal(null)}
                onConfirm={() => handleDeleteCharge(modal.charge)}
                isDestructive
                title="حذف المطالبة"
                message={modal?.charge ? `«${modal.charge.description}» — ${formatMoney(modal.charge.amount)} ج.س. تُحذف من حساب ${student.name} لهذا العام.` : ''}
                confirmLabel="حذف المطالبة"
            />
            {modal?.type === 'joining' && (
                <JoiningModal enrollment={modal.enrollment} onClose={() => setModal(null)} onDone={closeModalAndReload} />
            )}
            {modal?.type === 'percent' && (
                <TuitionDiscount enrollment={modal.enrollment} onClose={() => setModal(null)} onDone={closeModalAndReload} />
            )}
            {modal?.type === 'pay' && (
                <PaymentModal
                    student={student}
                    enrollments={enrollments}
                    initialEnrollmentId={modal.enrollment?.id}
                    onClose={() => setModal(null)}
                    onSuccess={handlePaymentSuccess}
                />
            )}
            {modal?.type === 'close' && (
                <CloseEnrollmentModal enrollment={modal.enrollment} onClose={() => setModal(null)} onDone={() => closeModalAndReload('تم حفظ قرار نهاية العام')} />
            )}
            {modal?.type === 'enroll' && (
                <NewEnrollmentModal student={student} onClose={() => setModal(null)} onDone={() => closeModalAndReload('تم قيد الطالب')} />
            )}
            {modal?.type === 'charge' && (
                <AddChargeModal enrollment={modal.enrollment} onClose={() => setModal(null)} onDone={() => closeModalAndReload('تمت إضافة المطالبة')} />
            )}
            {modal?.type === 'discount' && (
                <DiscountModal charge={modal.charge} onClose={() => setModal(null)} onDone={() => closeModalAndReload('تم حفظ الخصم')} />
            )}
        </div>
    );
}

export default StudentDetail;
