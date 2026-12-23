import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { STAGE_KEY } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatMoney, formatDateTime } from '../../lib/format';
import LoadError from '../../components/common/LoadError';
import MyClasses from './home/MyClasses';
import SetupGuide from './home/SetupGuide';
import MySchools from './home/MySchools';
import { RecentPayments, TopArrears } from './home/Payments';

function DashboardHome() {
    const navigate = useNavigate();
    const { schoolName, hasRole, isOwner, user } = useAuth();
    const isTeacher = hasRole('teacher');
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');

    const load = () => {
        setLoading(true);
        setLoadError('');
        api.getDashboardStats()
            .then(setStats)
            .catch((err) => setLoadError(errorText(err, 'تعذر تحميل أرقام لوحة التحكم')))
            .finally(() => setLoading(false));
    };
    useEffect(load, []);

    if (loadError) return <LoadError message={loadError} onRetry={load} />;

    if (loading) {
        return (
            <div className="flex items-center justify-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    // Sections the server leaves empty for this role are not shown.
    const showMessages = stats?.unread_messages !== null && stats?.unread_messages !== undefined;
    const finance = stats?.finance;

    const selectedStage = localStorage.getItem(STAGE_KEY);
    const stageNames = user?.stages?.filter((stage) => !selectedStage || String(stage.id) === selectedStage)
        .map((stage) => stage.name).join('، ');
    const metrics = [
        {
            title: isTeacher ? 'طلاب صفوفي' : 'الطلاب المقيدون',
            value: stats?.total_students || 0,
        },
        hasRole('admin', 'registrar') && {
            title: 'الزيّ المُسلّم',
            value: stats?.total_uniforms_delivered || 0,
        },
        finance && {
            title: 'المحصّل هذا العام',
            value: `${formatMoney(finance.total_collected)} ج.س`,
        },
        Number(finance?.exam_collected) > 0 && {
            title: 'رسوم امتحان محصّلة (ليست من الدخل)',
            value: `${formatMoney(finance.exam_collected)} ج.س`,
            link: '/dashboard/finance?tab=exam',
        },
        finance && {
            title: 'الرصيد المتبقي لهذا العام',
            value: `${formatMoney(finance.total_outstanding)} ج.س`,
            link: '/dashboard/finance?tab=arrears',
        },
        stats?.exams && {
            title: 'امتحانات قيد الرصد',
            value: stats.exams.draft,
            link: '/dashboard/exams?status=draft',
        },
        stats?.exams && {
            title: 'بانتظار الاعتماد',
            value: stats.exams.submitted,
            link: '/dashboard/exams?status=submitted',
        },
        finance?.waiting_transfers?.count > 0 && {
            title: 'تحويلات بانتظار التأكيد',
            value: `${formatMoney(finance.waiting_transfers.amount)} ج.س (${finance.waiting_transfers.count})`,
            link: '/dashboard/finance?tab=transfers',
        },
        finance && finance.month_expenses != null && {
            title: 'مصروفات هذا الشهر',
            value: `${formatMoney(finance.month_expenses)} ج.س`,
            link: '/dashboard/expenses',
        },
        showMessages && {
            title: 'رسائل غير مقروءة',
            value: stats.unread_messages,
            link: '/dashboard/messages',
        },
    ].filter(Boolean);

    const isFinance = hasRole('finance');
    const isAcademic = hasRole('academic', 'stage_manager');
    const pageTitle = {
        finance: 'تحصيل الرسوم',
        teacher: 'التدريس',
        academic: 'متابعة الصفوف والنتائج',
        stage_manager: 'متابعة الصفوف والنتائج',
        admin: 'متابعة المدرسة',
        registrar: 'شؤون الطلاب',
    }[user?.role] || 'لوحة التحكم';
    const gradeRows = stats?.students_by_grade || [];

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-gray-800">{pageTitle}</h1>
                <p className="text-gray-600">
                    <span className="hidden lg:inline">{schoolName}{(stageNames || stats?.academic_year) && ' · '}</span>
                    {stageNames}{stageNames && stats?.academic_year && ' · '}
                    {stats?.academic_year && <>العام الدراسي <bdi>{stats.academic_year.name}</bdi></>}
                </p>
                {stats && !stats.academic_year && (
                    <p className="mt-2 p-3 rounded-xl bg-amber-50 text-amber-800 text-sm">
                        لم يُحدّد العام الدراسي الحالي.{isOwner && <Link className="ms-2 underline" to="/dashboard/settings?tab=years">إعدادات الأعوام</Link>}
                    </p>
                )}
            </div>

            {isOwner && <SetupGuide />}
            {isTeacher && <MyClasses />}
            {(isAcademic || (isOwner && stats?.exams?.submitted > 0)) && (
                <section>
                    <h2 className="font-bold text-gray-800">امتحانات بانتظار الاعتماد</h2>
                    {stats?.exams?.awaiting_review?.map((exam) => <Link key={exam.id} to={`/dashboard/exams/${exam.id}`}
                        className="block py-2 border-b border-gray-200 text-gray-800 hover:underline">{exam.name} · {exam.grade_level__name}</Link>)}
                    {stats?.exams?.submitted === 0 && <p className="mt-1 text-sm text-gray-600">لا شيء الآن.</p>}
                    <Link to="/dashboard/exams?status=submitted" className="inline-flex py-2 text-sm font-bold text-primary-700 underline">عرضها في صفحة الامتحانات</Link>
                </section>
            )}
            {hasRole('admin', 'finance', 'registrar') && (
                <section>
                    <h2 className="mb-2 font-bold text-gray-800">{isFinance && user?.subscription?.status !== 'expired' ? 'اختر طالباً لتسجيل دفعة' : 'ابحث في سجل الطلاب'}</h2>
                    <form role="search" className="flex flex-wrap items-center gap-2" onSubmit={(event) => {
                        event.preventDefault();
                        const search = new FormData(event.currentTarget).get('student').trim();
                        navigate('/dashboard/students', { state: { search } });
                    }}>
                        <input name="student" aria-label="بحث في سجل الطلاب" placeholder="اسم الطالب أو كوده أو هاتف ولي الأمر"
                            className="min-w-0 max-w-md flex-1 basis-48 rounded-lg bg-white border border-gray-300 px-3 py-2.5 text-sm placeholder:text-gray-600" />
                        <button type="submit" className="rounded-lg bg-primary-700 text-white px-4 py-2.5 font-bold">بحث</button>
                        {hasRole('admin', 'registrar') && <Link data-write to="/dashboard/students/new" className="px-2 py-2 font-bold text-primary-700 underline">إضافة طالب</Link>}
                    </form>
                </section>
            )}

            {isFinance && finance && <RecentPayments finance={finance} />}
            {isFinance && finance && <TopArrears yearId={stats?.academic_year?.id} />}
            <section className="border-y border-gray-200 py-4">
                <h2 className="mb-2 font-bold text-gray-800">{isTeacher ? 'ملخص صفوفي' : stageNames ? 'ملخص المراحل المحددة' : 'ملخص العام الدراسي'}</h2>
                <dl className="grid sm:grid-cols-2 gap-x-8">
                    {metrics.map(({ title, value, link }) => (
                        <div key={title} className="flex justify-between items-baseline gap-3 border-b border-gray-100 py-2">
                            <dt className="text-sm text-gray-700">{link ? <Link to={link} className="text-primary-700 hover:underline">{title}</Link> : title}</dt>
                            <dd className="font-bold text-gray-900">{value}</dd>
                        </div>
                    ))}
                </dl>
            </section>
            {!isFinance && finance && <RecentPayments finance={finance} />}
            {!isFinance && finance && <TopArrears yearId={stats?.academic_year?.id} />}
            {isOwner && <MySchools currentId={user?.school?.id} multiSchool={!!user?.multi_school} />}

            {!isTeacher && (
                <div className="bg-white rounded-2xl p-4 sm:p-6 ring-1 ring-gray-200">
                    <h2 className="font-bold text-gray-800 mb-4">الطلاب حسب الصف</h2>
                    <div className="space-y-4">
                        {gradeRows.length === 0 && <p className="text-gray-600 text-center py-4">لا يوجد طلاب مقيدون</p>}
                        {gradeRows.map((grade) => (
                            <div key={grade.id} className="flex items-center gap-4">
                                <div className="w-28 text-gray-600 font-medium text-sm">{grade.name}</div>
                                <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                                    <div
                                        className="h-full bg-primary-700 rounded-full transition-all duration-500"
                                        style={{ width: `${(grade.count / Math.max(stats?.total_students || 1, 1)) * 100}%` }}
                                    />
                                </div>
                                <div className="w-12 text-left font-bold text-gray-800">{grade.count}</div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Recent Messages */}
            {showMessages && (
                <div className="bg-white rounded-2xl p-4 sm:p-6 ring-1 ring-gray-200">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="font-bold text-gray-800">آخر الرسائل</h2>
                        <Link to="/dashboard/messages" className="text-primary-700 hover:text-primary-800 text-sm font-medium">
                            عرض رسائل الزوار
                        </Link>
                    </div>
                    {stats.recent_messages.length > 0 ? (
                        <div className="divide-y divide-gray-200">
                            {stats.recent_messages.map((message) => (
                                <Link
                                    key={message.id}
                                    to="/dashboard/messages"
                                    className="flex items-center gap-3 py-3 hover:bg-gray-50"
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <p className={`font-medium truncate ${!message.is_read ? 'text-gray-900' : 'text-gray-700'}`}>
                                                {message.name}
                                            </p>
                                            {!message.is_read && <span className="w-2 h-2 rounded-full bg-primary-500 flex-shrink-0" />}
                                        </div>
                                        <p className="text-sm text-gray-600 truncate">{message.subject}</p>
                                    </div>
                                    <span className="text-xs text-gray-600 flex-shrink-0">{formatDateTime(message.created_at, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                </Link>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-8 text-gray-600">لا توجد رسائل حتى الآن</div>
                    )}
                </div>
            )}
        </div>
    );
}

export default DashboardHome;
