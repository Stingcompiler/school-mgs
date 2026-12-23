import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api from '../../api';
import { Plus, ChevronRight, ChevronLeft } from 'lucide-react';
import LoadError from '../../components/common/LoadError';
import StudentFilters from '../../components/students/StudentFilters';
import ExportButton from '../../components/common/ExportButton';
import { useAuth } from '../../context/AuthContext';
import { formatMoney } from '../../lib/format';

const PER_PAGE = 10;
const secondary = 'px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200';

function StudentList() {
    // The search, filters and page live in the history entry, so going back from
    // a student finds them again. Not in the address: it would keep names and
    // phone numbers in the browser history of a shared computer.
    const { state } = useLocation();
    const navigate = useNavigate();
    const { search = '', grade = '', section = '', specialization = '', year = '', page: currentPage = 1 } = state || {};
    const update = (change) => navigate('.', {
        replace: true, preventScrollReset: true,
        state: { search, grade, section, specialization, year, page: 1, ...change },
    });

    const [totalPages, setTotalPages] = useState(1);
    const [students, setStudents] = useState([]);
    const [loading, setLoading] = useState(true);
    const requestId = useRef(0);
    const [loadFailed, setLoadFailed] = useState(false);
    const [showMore, setShowMore] = useState(false);
    const [years, setYears] = useState([]);
    const [grades, setGrades] = useState([]);
    const { hasRole } = useAuth();
    const filtered = Boolean(search || grade || year || specialization);
    const canAdd = hasRole('admin', 'registrar');
    const hasPages = hasRole('admin', 'registrar', 'academic');
    const showMoney = hasRole('admin', 'finance', 'registrar');

    useEffect(() => {
        Promise.all([api.getAcademicYears(), api.getGradeLevels(true)])
            .then(([y, g]) => { setYears(y); setGrades(g); })
            .catch(() => {});
    }, []);

    useEffect(() => {
        loadStudents();
    }, [currentPage, search, grade, section, specialization, year]);

    const filters = () => Object.fromEntries(Object.entries({ search, grade, section, year, specialization }).filter(([, v]) => v));

    const loadStudents = async () => {
        const id = ++requestId.current;
        setLoadFailed(false);
        setLoading(true);
        try {
            const params = {
                page: currentPage,
                limit: PER_PAGE,
                ...filters(),
            };

            const response = await api.getStudents(params);

            if (requestId.current !== id) return;
            setStudents(response.results || response);
            setTotalPages(response.results ? Math.ceil(response.count / PER_PAGE) : 1);
        } catch (error) {
            if (requestId.current !== id) return;
            // The kept page may be gone since: the list got shorter.
            if (error.status === 404 && currentPage > 1) update({});
            else setLoadFailed(true);
        } finally {
            if (requestId.current === id) setLoading(false);
        }
    };

    const gradeLabel = (student) => student.enrollment?.class_name || 'غير مقيد';
    const specOf = (student) => (student.enrollment?.has_specialization ? student.enrollment.specialization : null);

    const getSpecLabel = (spec) => {
        const labels = { 'Sci': 'علمي', 'Lit': 'أدبي', 'Gen': 'عام' };
        return labels[spec] || spec;
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h1 className="text-2xl font-bold text-gray-800">الطلاب</h1>
                <div className="flex flex-wrap items-center gap-2">
                    {canAdd && (
                        <Link data-write to="/dashboard/students/new"
                            className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium hover:opacity-90 transition-opacity">
                            <Plus className="w-5 h-5" aria-hidden /> إضافة طالب
                        </Link>
                    )}
                    {hasPages && (
                        <button type="button" aria-expanded={showMore} aria-controls="students-more" onClick={() => setShowMore(!showMore)}
                            className={`sm:hidden ${secondary}`}>{showMore ? 'أقل' : 'المزيد'}</button>
                    )}
                    {/* On a phone these wait behind «المزيد», so the search and the names come first. */}
                    <div id="students-more" className={`${showMore || !hasPages ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-2 sm:contents`}>
                        {canAdd && <>
                            <Link data-write to="/dashboard/students/import" className={secondary}>إضافة من Excel</Link>
                            <Link to="/dashboard/students/missing" className={secondary}>بيانات ناقصة</Link>
                            <Link to="/dashboard/letters" className={secondary}>شهادات النقل والقيد</Link>
                            <Link to="/dashboard/statistics" className={secondary}>إحصاء المدرسة</Link>
                        </>}
                        {hasPages && [['sections', 'الفصول'], ['certificates', 'مرشحو الشهادات']].map(([to, label]) => (
                            <Link key={to} to={`/dashboard/${to}${grade && `?grade=${grade}`}`} className={secondary}>{label}</Link>
                        ))}
                        <ExportButton load={() => api.download('/students/', filters())} disabled={loading || students.length === 0} />
                    </div>
                </div>
            </div>

            <StudentFilters view={{ search, grade, section, specialization, year }} grades={grades} years={years} onChange={update} />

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
                        {filtered && <button type="button" className="font-bold text-primary-700 underline" onClick={() => navigate('.', { replace: true, state: null })}>مسح المرشحات</button>}
                    </div>
                ) : (
                    <>
                        {/* Phone: the whole row opens the student */}
                        <ul className="sm:hidden flex-1 divide-y divide-gray-100">
                            {students.map((student) => (
                                <li key={student.id}>
                                    <Link to={`/dashboard/students/${student.id}`} state={{ list: state }} className="block px-4 py-3 hover:bg-gray-50 transition-colors">
                                        <span className="block font-bold text-gray-800">{student.name}</span>
                                        <span className="block text-sm text-gray-600">{gradeLabel(student)} · <bdi className="font-mono">{student.student_code}</bdi></span>
                                        {showMoney && (
                                            <span className="flex flex-wrap gap-x-3 text-sm text-gray-600">
                                                <span>المدفوع {formatMoney(student.total_paid)}</span>
                                                <span>المتبقي <strong className="text-gray-800">{formatMoney(student.remaining_amount)}</strong> ج.س</span>
                                            </span>
                                        )}
                                    </Link>
                                </li>
                            ))}
                        </ul>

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
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {students.map((student) => (
                                        <tr key={student.id} className="hover:bg-gray-50 transition-colors">
                                            <td className="px-4 py-4 text-sm font-mono text-gray-600">{student.student_code}</td>
                                            <td className="px-4 py-4">
                                                <Link className="font-bold text-gray-800 hover:underline" to={`/dashboard/students/${student.id}`} state={{ list: state }}>{student.name}</Link>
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
                                                    <p className="font-bold text-primary-700">{formatMoney(student.total_paid)} ج.س</p>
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
                                    onClick={() => update({ page: currentPage - 1 })}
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
                                                aria-current={currentPage === page ? 'page' : undefined}
                                                onClick={() => update({ page })}
                                                className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors ${currentPage === page
                                                    ? 'bg-primary-700 text-white'
                                                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-50'
                                                    }`}
                                            >
                                                {page}
                                            </button>
                                        )
                                    ))}
                                </div>

                                <button
                                    onClick={() => update({ page: currentPage + 1 })}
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