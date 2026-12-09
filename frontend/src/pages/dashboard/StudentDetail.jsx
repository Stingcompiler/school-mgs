import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import PaymentModal from '../../components/dashboard/PaymentModal';
import PortalAccessCard from '../../components/dashboard/PortalAccessCard';
import {
    AddChargeModal, CloseEnrollmentModal, DiscountModal, NewEnrollmentModal,
} from '../../components/students/EnrollmentModals';
import { errorText, formatDate, formatMoney } from '../../lib/format';
import {
    ArrowRight, Edit, Phone, MapPin, User, BookOpen,
    CreditCard, Shirt, FileText, Plus, CalendarCheck, Percent, Trash2, Printer
} from 'lucide-react';

const STATUS_STYLES = {
    active: 'bg-green-100 text-green-700',
    promoted: 'bg-primary-100 text-primary-700',
    repeated: 'bg-amber-100 text-amber-700',
    graduated: 'bg-accent-100 text-accent-700',
    transferred: 'bg-gray-100 text-gray-700',
    withdrawn: 'bg-red-100 text-red-700',
};

function DeliveryCard({ icon: Icon, title, status }) {
    return (
        <div className="bg-white rounded-2xl p-6 shadow-lg">
            <h2 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
                <Icon className="w-5 h-5" />
                {title}
            </h2>
            {status?.is_delivered ? (
                <div className="p-4 rounded-xl bg-green-50 border border-green-100 text-center">
                    <p className="font-bold text-green-700">تم التسليم ✓</p>
                    <p className="text-sm text-green-600">{status.delivered_at ? formatDate(status.delivered_at) : ''}</p>
                </div>
            ) : (
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 text-center">
                    <p className="font-medium text-gray-600">لم يتم التسليم</p>
                    <p className="text-sm text-gray-500">يتم التسليم عند سداد القسط الأول كاملاً</p>
                </div>
            )}
        </div>
    );
}

function StudentDetail() {
    const { schoolName } = useAuth();
    const { id } = useParams();
    const navigate = useNavigate();
    const { hasRole } = useAuth();
    const canEditStudent = hasRole('admin', 'registrar');
    const canPay = hasRole('admin', 'finance');
    const canSeeFinance = hasRole('admin', 'finance', 'registrar');
    const isAdmin = hasRole('admin');

    const [student, setStudent] = useState(null);
    const [loading, setLoading] = useState(true);
    const [modal, setModal] = useState(null); // {type, enrollment?, charge?}
    const [toast, setToast] = useState(null);

    useEffect(() => {
        loadStudent();
    }, [id]);

    const loadStudent = async () => {
        try {
            const data = await api.getStudent(id);
            setStudent(data);
        } catch (error) {
            navigate('/dashboard/students');
        } finally {
            setLoading(false);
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
        // Straight to the receipt so the cashier can print it.
        if (result.receipt?.id) {
            navigate(`/dashboard/receipts/${result.receipt.id}`, {
                state: { unlocked: result.uniform_unlocked },
            });
            return;
        }
        loadStudent();
    };

    const handleDeleteCharge = async (charge) => {
        if (!window.confirm(`حذف المطالبة «${charge.description}»؟`)) return;
        try {
            await api.deleteCharge(charge.id);
            closeModalAndReload('تم حذف المطالبة');
        } catch (err) {
            showToast('error', errorText(err, 'تعذر حذف المطالبة'));
        }
    };

    const formatWhatsAppUrl = (phone) => {
        if (!phone) return '#';
        let cleanPhone = phone.replace(/\D/g, '');
        if (cleanPhone.startsWith('0')) {
            cleanPhone = '249' + cleanPhone.substring(1);
        }
        return `https://wa.me/${cleanPhone}`;
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    if (!student) return null;

    const enrollments = student.enrollments || [];
    const current = enrollments.find((e) => e.id === student.current_enrollment) || null;
    const shown = current || enrollments[0] || null;
    const totalOwedAllYears = enrollments.reduce((sum, e) => sum + Number(e.totals.remaining), 0);

    return (
        <div className="space-y-6 animate-fadeIn">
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
                    <p>التاريخ: {new Date().toLocaleDateString('ar-SD')}</p>
                    <p>العام الدراسي: {shown?.academic_year_name || '-'}</p>
                </div>
            </div>

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 print:mb-6">
                <div className="flex items-center gap-4">
                    <Link to="/dashboard/students" className="p-2 rounded-lg hover:bg-gray-100 transition-colors print:hidden">
                        <ArrowRight className="w-5 h-5" />
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800">{student.name}</h1>
                        <p className="text-gray-500 font-mono">{student.student_code}</p>
                    </div>
                </div>
                <div className="flex flex-wrap gap-3 print:hidden">
                    {canEditStudent && (
                        <Link data-write
                            to={`/dashboard/students/${id}/edit`}
                            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors font-medium"
                        >
                            <Edit className="w-4 h-4" />
                            تعديل
                        </Link>
                    )}
                    <button
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors font-medium"
                    >
                        <FileText className="w-4 h-4" />
                        طباعة
                    </button>
                    {canPay && (
                        <button data-write
                            onClick={() => setModal({ type: 'pay', enrollment: shown })}
                            disabled={totalOwedAllYears <= 0}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl gradient-primary text-white font-medium hover:opacity-90 transition-opacity shadow-lg shadow-primary-500/30 disabled:opacity-50"
                        >
                            <CreditCard className="w-4 h-4" />
                            إضافة دفعة
                        </button>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 print:block">
                <div className="lg:col-span-2 space-y-6 print:w-full">
                    {/* Personal Info Card */}
                    <div className="bg-white rounded-2xl p-6 shadow-lg print:shadow-none print:border print:border-gray-300 print:p-4">
                        <h2 className="font-bold text-gray-800 mb-4 flex items-center gap-2 print:text-lg">
                            <User className="w-5 h-5 text-primary-600 print:hidden" />
                            البيانات الأساسية
                        </h2>
                        <div className="hidden print:flex gap-4 mb-4 pb-4 border-b border-gray-200">
                            <div className="flex-1 p-2 border border-gray-300 rounded text-center">
                                <p className="text-sm font-bold mb-1">حالة الزي</p>
                                <p className="text-lg font-bold">{student.uniform_status?.is_delivered ? 'تم التسليم ✓' : 'لم يتم التسليم'}</p>
                            </div>
                            <div className="flex-1 p-2 border border-gray-300 rounded text-center">
                                <p className="text-sm font-bold mb-1">حالة الكتب</p>
                                <p className="text-lg font-bold">{student.book_status?.is_delivered ? 'تم التسليم ✓' : 'لم يتم التسليم'}</p>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <p className="text-sm text-gray-500">العنوان</p>
                                <p className="font-medium text-gray-800 flex items-center gap-2">
                                    <MapPin className="w-4 h-4 text-gray-400 print:hidden" />
                                    {student.address || '-'}
                                </p>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500">ولي الأمر</p>
                                <p className="font-medium text-gray-800">{student.parent_name}</p>
                            </div>
                            <div>
                                <p className="text-sm text-gray-500">هاتف ولي الأمر</p>
                                <div className="font-medium text-gray-800 flex items-center gap-2">
                                    <Phone className="w-4 h-4 text-gray-400 print:hidden" />
                                    <a href={formatWhatsAppUrl(student.parent_phone)} target="_blank" rel="noopener noreferrer" className="hover:text-primary-600 transition-colors">
                                        {student.parent_phone}
                                    </a>
                                </div>
                            </div>
                            <div className="print:hidden">
                                <p className="text-sm text-gray-500">هاتف الطالب</p>
                                <div className="font-medium text-gray-800">
                                    {student.phone ? (
                                        <a href={formatWhatsAppUrl(student.phone)} target="_blank" rel="noopener noreferrer" className="hover:text-primary-600 transition-colors flex items-center gap-2">
                                            <Phone className="w-4 h-4 text-gray-400" />
                                            {student.phone}
                                        </a>
                                    ) : '-'}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Academic Info Card */}
                    <div className="bg-white rounded-2xl p-6 shadow-lg print:shadow-none print:border print:border-gray-300 print:p-4">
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
                            <div className="p-4 rounded-xl bg-primary-50 print:bg-transparent print:border print:border-gray-200">
                                <p className="text-sm text-primary-600 print:text-black">الصف</p>
                                <p className="font-bold text-primary-700 text-lg print:text-black">{shown?.grade_level_name || '-'}</p>
                            </div>
                            <div className="p-4 rounded-xl bg-accent-50 print:bg-transparent print:border print:border-gray-200">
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
                        <div key={enrollment.id} className="bg-white rounded-2xl p-6 shadow-lg print:shadow-none print:border print:border-gray-300 print:p-4 print:break-inside-avoid">
                            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                                <div>
                                    <h2 className="font-bold text-gray-800 flex items-center gap-2 print:text-lg">
                                        <CalendarCheck className="w-5 h-5 text-primary-600 print:hidden" />
                                        {enrollment.academic_year_name} — {enrollment.grade_level_name}
                                    </h2>
                                    <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-medium ${STATUS_STYLES[enrollment.status] || ''}`}>
                                        {enrollment.status_display}
                                    </span>
                                    {enrollment.notes && <p className="text-sm text-gray-500 mt-2 whitespace-pre-line">{enrollment.notes}</p>}
                                </div>
                                <div className="flex flex-wrap gap-2 print:hidden">
                                    {canPay && Number(enrollment.totals.remaining) > 0 && (
                                        <button data-write onClick={() => setModal({ type: 'pay', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 text-sm font-medium">
                                            <CreditCard className="w-4 h-4" /> دفعة
                                        </button>
                                    )}
                                    {canPay && (
                                        <button data-write onClick={() => setModal({ type: 'charge', enrollment })} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm font-medium">
                                            <Plus className="w-4 h-4" /> مطالبة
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
                                    <div className="grid grid-cols-3 gap-3 mb-4 text-center">
                                        <div className="p-3 rounded-xl bg-gray-50">
                                            <p className="text-xs text-gray-500">المطلوب</p>
                                            <p className="font-bold text-gray-800">{formatMoney(enrollment.totals.total_charges)}</p>
                                        </div>
                                        <div className="p-3 rounded-xl bg-primary-50">
                                            <p className="text-xs text-primary-600">المدفوع</p>
                                            <p className="font-bold text-primary-700">{formatMoney(enrollment.totals.total_paid)}</p>
                                        </div>
                                        <div className="p-3 rounded-xl bg-red-50">
                                            <p className="text-xs text-red-500">المتبقي</p>
                                            <p className="font-bold text-red-600">{formatMoney(enrollment.totals.remaining)}</p>
                                        </div>
                                    </div>
                                    {Number(enrollment.totals.credit) > 0 && (
                                        <p className="text-sm text-accent-700 mb-3">رصيد دائن غير مخصص: {formatMoney(enrollment.totals.credit)} ج.س</p>
                                    )}

                                    {enrollment.charges.length === 0 ? (
                                        <p className="text-center text-gray-500 py-4 text-sm">
                                            لا توجد مطالبات. أضف خطة رسوم لهذا الصف من الإعدادات ثم طبّقها، أو أضف مطالبة يدوياً.
                                        </p>
                                    ) : (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="text-gray-500 border-b border-gray-100">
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
                                                        const overdue = left > 0 && c.due_date && new Date(c.due_date) < new Date();
                                                        return (
                                                            <tr key={c.id}>
                                                                <td className="py-2">
                                                                    <p className="font-medium text-gray-800">{c.description}</p>
                                                                    {Number(c.discount) > 0 && (
                                                                        <p className="text-xs text-accent-700">خصم {formatMoney(c.discount)} — {c.discount_reason}</p>
                                                                    )}
                                                                </td>
                                                                <td className={`py-2 hidden sm:table-cell ${overdue ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
                                                                    {c.due_date ? formatDate(c.due_date) : '-'}
                                                                </td>
                                                                <td className="py-2">{formatMoney(c.net_amount)}</td>
                                                                <td className="py-2 text-primary-700">{formatMoney(c.paid)}</td>
                                                                <td className={`py-2 font-bold ${left > 0 ? 'text-red-600' : 'text-green-600'}`}>
                                                                    {left > 0 ? formatMoney(left) : '✓'}
                                                                </td>
                                                                {isAdmin && (
                                                                    <td className="py-2 print:hidden">
                                                                        <div className="flex gap-1 justify-end">
                                                                            <button data-write title="خصم أو إعفاء" aria-label="خصم أو إعفاء" onClick={() => setModal({ type: 'discount', charge: c })} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500">
                                                                                <Percent className="w-4 h-4" />
                                                                            </button>
                                                                            {Number(c.paid) === 0 && (
                                                                                <button data-write title="حذف" aria-label="حذف المطالبة" onClick={() => handleDeleteCharge(c)} className="p-1.5 rounded-lg hover:bg-red-50 text-red-500">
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
                    {canSeeFinance && (
                        <div className="bg-white rounded-2xl p-6 shadow-lg">
                            <h2 className="font-bold text-gray-800 mb-4">الملخص المالي</h2>
                            <div className="space-y-4">
                                <div className="flex justify-between items-center">
                                    <span className="text-gray-500">المدفوع ({shown?.academic_year_name || '-'})</span>
                                    <span className="font-bold text-primary-600 text-xl">{formatMoney(shown?.totals.total_paid)} ج.س</span>
                                </div>
                                <div className="border-t border-gray-100 pt-4 flex justify-between items-center">
                                    <span className="text-gray-500">المتبقي ({shown?.academic_year_name || '-'})</span>
                                    <span className="font-bold text-red-500 text-xl">{formatMoney(shown?.totals.remaining)} ج.س</span>
                                </div>
                                {enrollments.length > 1 && (
                                    <div className="border-t border-gray-100 pt-4 flex justify-between items-center">
                                        <span className="text-gray-500">المتبقي لكل الأعوام</span>
                                        <span className="font-bold text-red-600">{formatMoney(totalOwedAllYears)} ج.س</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {canEditStudent && <PortalAccessCard studentId={student.id} studentName={student.name} />}

                    <DeliveryCard icon={Shirt} title="حالة الزي" status={student.uniform_status} />
                    <DeliveryCard icon={BookOpen} title="حالة الكتب" status={student.book_status} />

                    {canSeeFinance && (
                        <div className="bg-white rounded-2xl p-6 shadow-lg">
                            <h2 className="font-bold text-gray-800 mb-4 flex items-center gap-2">
                                <FileText className="w-5 h-5" />
                                الإيصالات
                            </h2>
                            {student.receipts?.length > 0 ? (
                                <div className="space-y-2">
                                    {student.receipts.map((receipt) => (
                                        <div key={receipt.id} className="p-3 rounded-lg bg-gray-50 text-sm flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className={`font-bold ${receipt.voided_at ? 'text-gray-400 line-through' : 'text-primary-600'}`}>{formatMoney(receipt.amount)} ج.س{receipt.voided_at && <span className="mr-2 text-xs text-red-600 no-underline inline-block">ملغى</span>}</p>
                                                <p className="text-gray-500 truncate">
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
                                <p className="text-center text-gray-500 py-4">لا توجد إيصالات</p>
                            )}
                        </div>
                    )}
                </div>
            </div>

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
