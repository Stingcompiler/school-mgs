import { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import api from '../../api';
import { Search, Plus, Eye, Trash2, ChevronRight, ChevronLeft } from 'lucide-react';
import LoadError from '../../components/common/LoadError';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ExportButton from '../../components/common/ExportButton';
import { useAuth } from '../../context/AuthContext';
import { formatMoney } from '../../lib/format';

function StudentList() {
    // 1. Pagination State
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [itemsPerPage] = useState(10); // Adjust this number as needed

    const [students, setStudents] = useState([]);
    const [loading, setLoading] = useState(true);
    const { state } = useLocation();
    const [search, setSearch] = useState(state?.search || '');
    const requestId = useRef(0);
    const [loadFailed, setLoadFailed] = useState(false);
    const [showFilters, setShowFilters] = useState(false);
    const [levelFilter, setLevelFilter] = useState('');
    const [sectionFilter, setSectionFilter] = useState('');
    const [specFilter, setSpecFilter] = useState('');
    const [yearFilter, setYearFilter] = useState(''); // '' = current year
    const [years, setYears] = useState([]);
    const [grades, setGrades] = useState([]);
    const { hasRole } = useAuth();
    const filtered = Boolean(search || levelFilter || yearFilter || specFilter);
    const canAdd = hasRole('admin', 'registrar');
    const sections = grades.find((g) => String(g.id) === levelFilter)?.sections || [];
    const canDelete = hasRole('admin');
    const showMoney = hasRole('admin', 'finance', 'registrar');

    useEffect(() => {
        Promise.all([api.getAcademicYears(), api.getGradeLevels(true)])
            .then(([y, g]) => { setYears(y); setGrades(g); })
            .catch(() => {});
    }, []);

    // 2. Reset page to 1 when filters change
    useEffect(() => {
        setCurrentPage(1);
    }, [search, levelFilter, sectionFilter, specFilter, yearFilter]);

    // 3. Load students when page or filters change
    useEffect(() => {
        loadStudents();
    }, [currentPage, search, levelFilter, sectionFilter, specFilter, yearFilter]);

    const filters = () => ({
        ...(search && { search }),
        ...(levelFilter && { grade: levelFilter }),
        ...(sectionFilter && { section: sectionFilter }),
        ...(yearFilter && { year: yearFilter }),
        ...(specFilter && { specialization: specFilter }),
    });

    const loadStudents = async () => {
        const id = ++requestId.current;
        setLoadFailed(false);
        setLoading(true);
        try {
            const params = {
                page: currentPage,
                limit: itemsPerPage, // Send limit to backend
                ...filters(),
            };

            const response = await api.getStudents(params);

            if (requestId.current !== id) return;
            setStudents(response.results || response);
            setTotalPages(response.results ? Math.ceil(response.count / itemsPerPage) : 1);
        } catch {
            if (requestId.current === id) setLoadFailed(true);
        } finally {
            if (requestId.current === id) setLoading(false);
        }
    };

    // Confirm Dialog State
    const [confirmDialog, setConfirmDialog] = useState({
        isOpen: false,
        studentId: null,
    });

    // Toast State
    const [toast, setToast] = useState(null);

    const showToast = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 3000);
    };

    const handleDeleteClick = (id) => {
        setConfirmDialog({
            isOpen: true,
            studentId: id,
        });
    };

    const handleConfirmDelete = async () => {
        const id = confirmDialog.studentId;
        if (!id) return;

        try {
            await api.deleteStudent(id);
            showToast('success', 'حُذف الطالب');
            // Reload current page
            loadStudents();
        } catch (error) {
            console.error('Failed to delete student:', error);
            showToast('error', error.message && error.message !== 'An error occurred' ? error.message : 'تعذر حذف الطالب');
        } finally {
            setConfirmDialog({ isOpen: false, studentId: null });
        }
    };

    const gradeLabel = (student) => student.enrollment?.class_name || 'غير مقيد';
    const specOf = (student) => (student.enrollment?.has_specialization ? student.enrollment.specialization : null);

    const getSpecLabel = (spec) => {
        const labels = { 'Sci': 'علمي', 'Lit': 'أدبي', 'Gen': 'عام' };
        return labels[spec] || spec;
    };

    // Pagination Handlers
    const handlePrevPage = () => {
        if (currentPage > 1) setCurrentPage(prev => prev - 1);
    };

    const handleNextPage = () => {
        if (currentPage < totalPages) setCurrentPage(prev => prev + 1);
    };

    return (
        <div className="space-y-6">
            {/* Toast Notification */}
            {toast && (
                <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>
                    {toast.message}
                </div>
            )}

            {/* Confirm Dialog */}
            <ConfirmDialog
                isOpen={confirmDialog.isOpen}
                onClose={() => setConfirmDialog({ ...confirmDialog, isOpen: false })}
                onConfirm={handleConfirmDelete}
                confirmLabel="حذف الطالب"
                title={`حذف ${students.find((s) => s.id === confirmDialog.studentId)?.name || 'الطالب'}؟`}
                message="يُحذف فقط الطالب المسجل بالخطأ (بلا مدفوعات أو درجات). لا يمكن التراجع عن هذا الإجراء."
                isDestructive={true}
            />

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">الطلاب</h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {canAdd && <>
                        <Link data-write
                            to="/dashboard/students/new"
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium hover:opacity-90 transition-opacity"
                        >
                            <Plus className="w-5 h-5" />
                            إضافة طالب
                        </Link>
                        <Link data-write to="/dashboard/students/import" className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200">
                            إضافة من Excel
                        </Link>
                        <Link to="/dashboard/students/missing" className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200">
                            بيانات ناقصة
                        </Link>
                        <Link to="/dashboard/letters" className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200">
                            شهادات النقل والقيد
                        </Link>
                        <Link to="/dashboard/statistics" className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200">
                            إحصاء المدرسة
                        </Link>
                    </>}
                    {hasRole('admin', 'registrar', 'academic') && [['sections', 'الفصول'], ['certificates', 'مرشحو الشهادات']].map(([page, label]) => (
                        <Link key={page} to={`/dashboard/${page}${levelFilter && `?grade=${levelFilter}`}`} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200">
                            {label}
                        </Link>
                    ))}
                    <ExportButton load={() => api.download('/students/', filters())} disabled={loading || students.length === 0} />
                </div>
            </div>

            {/* Filters */}
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4">
                <div className="flex flex-col xl:flex-row gap-3">
                    {/* Search */}
                    <div className="flex-1 min-w-0 relative">
                        <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-600" />
                        <input
                            type="text"
                            aria-label="بحث عن طالب"
                            placeholder="اسم الطالب أو كوده أو هاتف ولي الأمر"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="w-full text-sm pr-11 pl-2 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all placeholder:text-gray-600"
                        />
                    </div>

                    <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className="md:hidden self-start text-sm font-bold text-primary-700">تصفية{(levelFilter || specFilter || yearFilter) && ' · مفعّلة'}</button>
                    <div className={`${showFilters ? 'flex' : 'hidden'} flex-col gap-2 md:flex md:flex-row md:flex-wrap`}>
                        <select
                            aria-label="الصف"
                            value={levelFilter}
                            onChange={(e) => { setLevelFilter(e.target.value); setSectionFilter(''); }}
                            className="px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                        >
                            <option value="">جميع الصفوف</option>
                            {grades.map((g) => (
                                <option key={g.id} value={g.id}>{g.name}</option>
                            ))}
                        </select>

                        {sections.length > 0 && (
                            <select
                                aria-label="الفصل"
                                value={sectionFilter}
                                onChange={(e) => setSectionFilter(e.target.value)}
                                className="px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                            >
                                <option value="">كل الفصول</option>
                                {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                <option value="none">بلا فصل</option>
                            </select>
                        )}

                        {/* Year Filter */}
                        <select
                            value={yearFilter}
                            onChange={(e) => setYearFilter(e.target.value)}
                            aria-label="العام الدراسي"
                            className="px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                        >
                            <option value="">العام الحالي</option>
                            {years.filter((y) => !y.is_current).map((y) => (
                                <option key={y.id} value={y.id}>{y.name}</option>
                            ))}
                            <option value="all">كل الأعوام</option>
                        </select>

                        {/* Specialization Filter */}
                        <select
                            aria-label="التخصص"
                            value={specFilter}
                            onChange={(e) => setSpecFilter(e.target.value)}
                            className="px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                        >
                            <option value="">جميع التخصصات</option>
                            <option value="Gen">عام</option>
                            <option value="Sci">علمي</option>
                            <option value="Lit">أدبي</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* Table */}
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-hidden flex flex-col min-h-48">
                {loading ? (
                    <div className="flex-1 flex items-center justify-center">
                        <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
                    </div>
                ) : loadFailed ? (
                    <LoadError message="تعذّر تحميل سجل الطلاب" onRetry={loadStudents} />
                ) : students.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center py-16">
                        <p className="text-gray-600 mb-4">{filtered ? 'لم نعثر على طالب بهذه البيانات.' : 'لا يوجد طلاب في سجل العام الحالي.'}</p>
                        {filtered && <button type="button" className="font-bold text-primary-700 underline" onClick={() => {
                            setSearch(''); setLevelFilter(''); setSectionFilter(''); setSpecFilter(''); setYearFilter('');
                        }}>مسح المرشحات</button>}
                    </div>
                ) : (
                    <>
                        {/* Mobile Card View */}
                        <div className="sm:hidden flex-1 divide-y divide-gray-100">
                            {students.map((student) => (
                                <div key={student.id} className="p-4 hover:bg-gray-50 transition-colors">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 mb-1">
                                                <Link to={`/dashboard/students/${student.id}`} className="font-bold text-gray-800 hover:underline">{student.name}</Link>
                                                <span className="px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 text-xs font-medium shrink-0">
                                                    {gradeLabel(student)}
                                                </span>
                                            </div>
                                            <p className="text-xs text-gray-600 font-mono mb-2">{student.student_code}</p>
                                            {showMoney && (
                                                <div className="flex flex-wrap gap-x-3 text-sm text-gray-600">
                                                    <span>المدفوع {formatMoney(student.total_paid)} ج.س</span>
                                                    <span>المتبقي {formatMoney(student.remaining_amount)} ج.س</span>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                            <Link
                                                to={`/dashboard/students/${student.id}`}
                                                aria-label={`فتح ملف ${student.name}`}
                                                className="p-2 rounded-lg text-primary-700 hover:bg-primary-50"
                                            >
                                                <Eye className="w-5 h-5" />
                                            </Link>
                                            {canDelete && (
                                                <button data-write
                                                    onClick={() => handleDeleteClick(student.id)}
                                                    aria-label="حذف الطالب"
                                                    className="p-2 rounded-lg bg-red-50 text-red-600"
                                                >
                                                    <Trash2 className="w-5 h-5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Desktop/Tablet Table View */}
                        <div className="hidden sm:block overflow-x-auto flex-1">
                            <table className="w-full">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-100">
                                        <th className="px-4 py-4 text-right text-sm font-medium text-gray-600">الكود</th>
                                        <th className="px-4 py-4 text-right text-sm font-medium text-gray-600">الاسم</th>
                                        <th className="px-4 py-4 text-right text-sm font-medium text-gray-600">الصف</th>
                                        <th className="hidden lg:table-cell px-4 py-4 text-right text-sm font-medium text-gray-600">التخصص</th>
                                        {showMoney && <th className="px-4 py-4 text-right text-sm font-medium text-gray-600">المدفوع</th>}
                                        <th className="hidden xl:table-cell px-4 py-4 text-right text-sm font-medium text-gray-600">الزي</th>
                                        <th className="px-4 py-4 text-right text-sm font-medium text-gray-600">الإجراءات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {students.map((student) => (
                                        <tr key={student.id} className="hover:bg-gray-50 transition-colors">
                                            <td className="px-4 py-4 text-sm font-mono text-gray-600">{student.student_code}</td>
                                            <td className="px-4 py-4">
                                                <Link className="font-bold text-gray-800 hover:underline" to={`/dashboard/students/${student.id}`}>{student.name}</Link>
                                                <p className="text-sm text-gray-600">{student.parent_name}</p>
                                            </td>
                                            <td className="px-4 py-4">
                                                <span className="px-3 py-1 rounded-full bg-primary-100 text-primary-700 text-sm font-medium">
                                                    {gradeLabel(student)}
                                                </span>
                                            </td>
                                            <td className="hidden lg:table-cell px-4 py-4">
                                                <span className={`px-3 py-1 rounded-full text-sm font-medium ${specOf(student) === 'Sci'
                                                    ? 'bg-accent-100 text-accent-700'
                                                    : specOf(student) === 'Lit'
                                                        ? 'bg-amber-100 text-amber-700'
                                                        : 'bg-gray-100 text-gray-700'
                                                    }`}>
                                                    {specOf(student) ? getSpecLabel(specOf(student)) : '-'}
                                                </span>
                                            </td>
                                            {showMoney && (
                                                <td className="px-4 py-4">
                                                    <p className="font-bold text-primary-600">{formatMoney(student.total_paid)} ج.س</p>
                                                    <p className="text-sm text-gray-600">المتبقي: {formatMoney(student.remaining_amount)}</p>
                                                </td>
                                            )}
                                            <td className="hidden xl:table-cell px-4 py-4">
                                                {student.uniform_delivered ? (
                                                    <span className="px-3 py-1 rounded-full bg-green-100 text-green-700 text-sm font-medium">
                                                        تم التسليم
                                                    </span>
                                                ) : (
                                                    <span className="px-3 py-1 rounded-full bg-gray-100 text-gray-600 text-sm font-medium">
                                                        لم يُسلّم
                                                    </span>
                                                )}
                                            </td>
                                            <td className="px-4 py-4">
                                                <div className="flex items-center gap-2">
                                                    <Link
                                                        to={`/dashboard/students/${student.id}`}
                                                        aria-label={`فتح ملف ${student.name}`}
                                                        className="p-2 rounded-lg hover:bg-primary-50 text-primary-700"
                                                    >
                                                        <Eye className="w-5 h-5" />
                                                    </Link>
                                                    {canDelete && (
                                                        <button data-write
                                                            onClick={() => handleDeleteClick(student.id)}
                                                            aria-label="حذف الطالب"
                                                            className="p-2 rounded-lg hover:bg-red-50 text-red-600 transition-colors"
                                                        >
                                                            <Trash2 className="w-5 h-5" />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        {/* Pagination Controls */}
                        <div className="border-t border-gray-100 p-4 bg-gray-50 flex flex-col sm:flex-row items-center justify-between gap-4">
                            <span className="text-sm text-gray-600">
                                صفحة {currentPage} من {totalPages}
                            </span>

                            <div className="flex items-center gap-2">
                                <button
                                    onClick={handlePrevPage}
                                    aria-label="الصفحة السابقة"
                                    disabled={currentPage === 1}
                                    className="p-2 rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                >
                                    <ChevronRight className="w-5 h-5" aria-hidden />
                                </button>

                                <div className="hidden sm:flex items-center gap-1">
                                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                                        // Only show first, last, and current surrounding pages to avoid clutter
                                        (page === 1 || page === totalPages || (page >= currentPage - 1 && page <= currentPage + 1)) && (
                                            <button
                                                key={page}
                                                onClick={() => setCurrentPage(page)}
                                                className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors ${currentPage === page
                                                    ? 'bg-primary-600 text-white'
                                                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
                                                    }`}
                                            >
                                                {page}
                                            </button>
                                        )
                                    ))}
                                </div>

                                <button
                                    onClick={handleNextPage}
                                    aria-label="الصفحة التالية"
                                    disabled={currentPage === totalPages}
                                    className="p-2 rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                >
                                    <ChevronLeft className="w-5 h-5" aria-hidden />
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

export default StudentList;