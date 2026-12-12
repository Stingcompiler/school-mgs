import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { OWNER_SCHOOL_KEY, STAGE_KEY } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatMoney, smallInputClass } from '../../lib/format';
import LoadError from '../../components/common/LoadError';
import { BookOpen, Building2 } from 'lucide-react';

/** A teacher's classes this year: the subjects they teach in each and its students. */
function MyClasses() {
    const [data, setData] = useState(null);
    const [open, setOpen] = useState(null);
    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getMyClasses().then(setData).catch(() => setFailed(true)); };
    useEffect(load, []);
    if (failed) return <LoadError message="تعذر تحميل صفوفك" onRetry={load} />;
    if (!data) return null;
    return (
        <div className="bg-white rounded-xl p-4 sm:p-6 border border-gray-200">
            <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2"><BookOpen className="w-5 h-5 text-primary-600" /> صفوفي</h2>
            {data.classes.length === 0 ? (
                <p className="text-gray-500 text-sm py-4 text-center">لم تُكلَّف بصفوف بعد. يكلّفك المالك أو مدير المرحلة من صفحة الامتحانات.</p>
            ) : (
                <div className="divide-y divide-gray-100">
                    {data.classes.map((c) => (
                        <div key={c.grade} className="py-3">
                            <button type="button" onClick={() => setOpen(open === c.grade ? null : c.grade)} aria-expanded={open === c.grade}
                                className="w-full flex flex-wrap items-center justify-between gap-2 text-right">
                                <span>
                                    <span className="font-medium text-gray-800">{c.grade_name}</span>
                                    {c.stage_name && <span className="text-xs text-gray-400"> · {c.stage_name}</span>}
                                    <span className="block text-sm text-primary-700">{c.subjects.join('، ')}</span>
                                </span>
                                <span className="text-sm text-gray-500">{c.students.length} طالب {open === c.grade ? '▴' : '▾'}</span>
                            </button>
                            {c.open_exams?.map((exam) => <Link key={exam.id} to={`/dashboard/exams/${exam.id}`}
                                className="block py-2 text-sm font-bold text-primary-700 underline">فتح كشف الدرجات · {exam.name}</Link>)}
                            <Link to={`/dashboard/exams?grade=${c.grade}`} className="inline-block py-2 text-sm font-bold text-primary-700 hover:underline">امتحانات {c.grade_name}</Link>
                            {open === c.grade && (
                                <ol className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm list-decimal list-inside text-gray-700">
                                    {c.students.map((s) => (
                                        <li key={s.code}>{s.name} <span className="text-xs text-gray-400 font-mono">{s.code}</span>
                                            {s.track && <span className="text-xs text-gray-500"> · {s.track}</span>}</li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Ask the platform for another school; when it is created it joins this account. */
function RequestSchool({ onDone }) {
    const [form, setForm] = useState({ school_name: '', city: '', phone: '', students_estimate: '', message: '' });
    const [state, setState] = useState(null);
    const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
    const send = async (e) => {
        e.preventDefault();
        setState('sending');
        try {
            const res = await api.requestSchool(form);
            setState({ code: res.code });
        } catch (err) {
            setState({ error: errorText(err, 'تعذر إرسال الطلب') });
        }
    };
    if (state?.code) {
        return (
            <div className="mt-4 p-4 rounded-xl bg-green-50 text-green-800 text-sm">
                وصل طلبك (رقم <b dir="ltr">{state.code}</b>). سنتواصل معك، وحين نجهّز المدرسة تُضاف إلى حسابك هذا
                وتختارها من أعلى لوحتك. <button onClick={onDone} className="underline">إغلاق</button>
            </div>
        );
    }
    return (
        <form onSubmit={send} className="mt-4 p-4 rounded-xl bg-gray-50 grid sm:grid-cols-2 gap-3">
            <p className="sm:col-span-2 text-sm text-gray-600">مدرسة أخرى تديرها من هذا الحساب نفسه، باشتراكها الخاص وفترة تجربة مجانية.</p>
            <label className="text-sm text-gray-600">اسم المدرسة
                <input required value={form.school_name} onChange={set('school_name')} className={smallInputClass} />
            </label>
            <label className="text-sm text-gray-600">المدينة
                <input value={form.city} onChange={set('city')} className={smallInputClass} />
            </label>
            <label className="text-sm text-gray-600">هاتف للتواصل
                <input required value={form.phone} onChange={set('phone')} className={smallInputClass} dir="ltr" placeholder="0912345678" />
            </label>
            <label className="text-sm text-gray-600">عدد الطلاب التقريبي
                <input type="number" min="0" value={form.students_estimate} onChange={set('students_estimate')} className={smallInputClass} />
            </label>
            <label className="sm:col-span-2 text-sm text-gray-600">ملاحظات (المراحل، الفروع...)
                <textarea rows={2} value={form.message} onChange={set('message')} className={smallInputClass} />
            </label>
            {state?.error && <p className="sm:col-span-2 text-sm text-red-600">{state.error}</p>}
            <div className="sm:col-span-2 flex gap-2">
                <button disabled={state === 'sending'} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">
                    {state === 'sending' ? 'جاري الإرسال...' : 'إرسال الطلب'}
                </button>
                <button type="button" onClick={onDone} className="px-4 py-2 rounded-xl bg-white text-gray-600 text-sm">إلغاء</button>
            </div>
        </form>
    );
}

/** A regular plan: running several schools comes with Enterprise; ask for the upgrade. */
function RequestUpgrade({ onDone }) {
    const [form, setForm] = useState({ phone: '', message: '' });
    const [state, setState] = useState(null);
    const send = async (e) => {
        e.preventDefault();
        setState('sending');
        try {
            const res = await api.requestUpgrade(form);
            setState({ code: res.code });
        } catch (err) {
            setState({ error: errorText(err, 'تعذر إرسال الطلب') });
        }
    };
    if (state?.code) {
        return (
            <div className="mt-4 p-4 rounded-xl bg-green-50 text-green-800 text-sm">
                وصل طلب الترقية (رقم <b dir="ltr">{state.code}</b>). سنتواصل معك لإتمامها، وبعدها تطلب مدارسك الأخرى من هنا.
                {' '}<button onClick={onDone} className="underline">إغلاق</button>
            </div>
        );
    }
    return (
        <form onSubmit={send} className="mt-4 p-4 rounded-xl bg-violet-50 grid sm:grid-cols-2 gap-3">
            <p className="sm:col-span-2 text-sm text-violet-900">
                إدارة أكثر من مدرسة من حساب واحد متاحة في <b>باقة المؤسسات (Enterprise)</b>: لكل مدرسة اشتراكها وبياناتها، وتتنقّل بينها
                من أعلى لوحتك مع لوحة تجمع أرقامها. اطلب ترقية باقتك وسنتواصل معك.
            </p>
            <label className="text-sm text-gray-600">هاتف للتواصل
                <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={smallInputClass} dir="ltr" placeholder="0912345678" />
            </label>
            <label className="text-sm text-gray-600">ملاحظات (عدد المدارس، الفروع...)
                <input value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={smallInputClass} />
            </label>
            {state?.error && <p className="sm:col-span-2 text-sm text-red-600">{state.error}</p>}
            <div className="sm:col-span-2 flex gap-2">
                <button disabled={state === 'sending'} className="px-4 py-2 rounded-xl bg-violet-600 text-white text-sm font-medium disabled:opacity-50">
                    {state === 'sending' ? 'جاري الإرسال...' : 'طلب الترقية'}
                </button>
                <button type="button" onClick={onDone} className="px-4 py-2 rounded-xl bg-white text-gray-600 text-sm">إلغاء</button>
            </div>
        </form>
    );
}

/** The owner's schools: each school's figures this year, side by side; and asking for another. */
function MySchools({ currentId, multiSchool }) {
    const [rows, setRows] = useState(null);
    const [asking, setAsking] = useState(false);
    const [failed, setFailed] = useState(false);
    const load = () => { setFailed(false); api.getMySchools().then(setRows).catch(() => setFailed(true)); };
    useEffect(load, []);
    if (failed) return <LoadError message="تعذر تحميل أرقام مدارسك" onRetry={load} />;
    if (!rows?.length) return null;
    const open = (id) => {
        localStorage.setItem(OWNER_SCHOOL_KEY, id);
        localStorage.removeItem(STAGE_KEY);
        window.location.assign('/dashboard');
    };
    const money = (v) => (v === undefined ? '—' : <span dir="ltr">{formatMoney(v)}</span>);
    const total = (k) => rows.reduce((sum, r) => sum + Number(r[k] || 0), 0);
    return (
        <div className="bg-white rounded-xl p-4 sm:p-6 border border-gray-200">
            <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
                <div>
                    <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2"><Building2 className="w-5 h-5 text-primary-600" /> مدارسي</h2>
                    {rows.length > 1 && <p className="text-sm text-gray-500">اختر المدرسة التي تريد فتحها.</p>}
                </div>
                {!asking && (multiSchool ? (
                    <button onClick={() => setAsking(true)} className="px-3 py-2 rounded-xl bg-primary-50 text-primary-700 text-sm font-medium hover:bg-primary-100">
                        + طلب مدرسة أخرى
                    </button>
                ) : (
                    <button onClick={() => setAsking(true)} className="px-3 py-2 rounded-xl text-primary-700 text-sm font-medium hover:underline">
                        طلب ترقية لإدارة عدة مدارس
                    </button>
                ))}
            </div>
            {rows.length > 1 && <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="text-gray-500 border-b border-gray-100">
                            <th className="text-right font-medium py-2">المدرسة</th>
                            <th className="text-right font-medium py-2">الطلاب</th>
                            <th className="text-right font-medium py-2">المحصّل</th>
                            <th className="text-right font-medium py-2">المتبقي</th>
                            <th className="text-right font-medium py-2 hidden md:table-cell">مصروفات الشهر</th>
                            <th className="text-right font-medium py-2 hidden md:table-cell">الاشتراك</th>
                            <th />
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {rows.map((r) => (
                            <tr key={r.id} className={r.id === currentId ? 'bg-primary-50/40' : ''}>
                                <td className="py-2 font-medium">
                                    {r.name}
                                    {r.subscription?.plan && <span className="ms-2 inline-block rounded-md bg-primary-50 px-1.5 py-0.5 text-xs font-bold text-primary-700">الباقة: {r.subscription.plan.name}</span>}
                                    {r.year && <span className="block text-xs text-gray-600">{r.year}</span>}
                                </td>
                                <td className="py-2">{r.students ?? '—'}</td>
                                <td className="py-2 text-green-700">{money(r.collected)}</td>
                                <td className="py-2">{money(r.outstanding)}</td>
                                <td className="py-2 hidden md:table-cell">{money(r.month_expenses)}</td>
                                <td className="py-2 hidden md:table-cell text-xs text-gray-500">{r.is_active ? (r.subscription?.status_display || '—') : 'موقوفة'}</td>
                                <td className="py-2 text-left">
                                    {r.id === currentId ? <span className="text-xs text-primary-700">الحالية</span>
                                        : r.is_active && <button onClick={() => open(r.id)} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200 text-xs">فتح</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    {rows.length > 1 && <tfoot>
                        <tr className="border-t-2 border-gray-200 font-bold text-gray-800">
                            <td className="py-2">الإجمالي</td>
                            <td className="py-2">{total('students')}</td>
                            <td className="py-2">{money(total('collected'))}</td>
                            <td className="py-2">{money(total('outstanding'))}</td>
                            <td className="py-2 hidden md:table-cell">{money(total('month_expenses'))}</td>
                            <td className="hidden md:table-cell" /><td />
                        </tr>
                    </tfoot>}
                </table>
            </div>}
            {asking && (multiSchool ? <RequestSchool onDone={() => setAsking(false)} /> : <RequestUpgrade onDone={() => setAsking(false)} />)}
        </div>
    );
}

function RecentPayments({ finance }) {
    return (
        <div className="bg-white rounded-xl p-4 sm:p-6 border border-gray-200">
            <h2 className="font-bold text-gray-800 mb-4">آخر المدفوعات</h2>
            {finance.recent_payments.length > 0 ? (
                <div className="divide-y divide-gray-200">
                    {finance.recent_payments.map((payment) => (
                        <Link
                            key={payment.id}
                            to={payment.receipt_id ? `/dashboard/receipts/${payment.receipt_id}` : `/dashboard/students/${payment.student_id}`}
                            className="flex items-center justify-between py-3 gap-4 hover:bg-gray-50"
                        >
                            <div>
                                <p className="font-medium text-gray-800">{payment.student_name}</p>
                                <p className="text-sm text-gray-500">
                                    {payment.method_display} · {new Date(payment.paid_at).toLocaleDateString('ar-SD')}
                                </p>
                                {payment.receipt_id && <p className="mt-1 text-sm text-primary-700 underline">عرض الإيصال {payment.receipt_number && <bdi className="font-mono text-xs" title={payment.receipt_number}>…{payment.receipt_number.slice(-8)}</bdi>}</p>}
                            </div>
                            <p className="font-bold text-gray-900">{formatMoney(payment.amount)} ج.س</p>
                        </Link>
                    ))}
                </div>
            ) : (
                <div className="text-center py-8 text-gray-500">لم تُسجّل دفعات لهذا العام بعد</div>
            )}
        </div>
    );
}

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
        finance && {
            title: 'الرصيد المتبقي لهذا العام',
            value: `${formatMoney(finance.total_outstanding)} ج.س`,
            link: '/dashboard/finance',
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

    const formatDate = (dateString) =>
        new Date(dateString).toLocaleDateString('ar-SD', {
            month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        });

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-gray-800">{pageTitle}</h1>
                <p className="text-gray-500">
                    <span className="hidden lg:inline">{schoolName}{(stageNames || stats?.academic_year) && ' · '}</span>
                    {stageNames}{stageNames && stats?.academic_year && ' · '}
                    {stats?.academic_year && <>العام الدراسي <bdi>{stats.academic_year.name}</bdi></>}
                </p>
                {stats && !stats.academic_year && (
                    <p className="mt-2 p-3 rounded-xl bg-amber-50 text-amber-800 text-sm">
                        لم يُحدّد العام الدراسي الحالي.{isOwner && <Link className="ms-2 underline" to="/dashboard/settings">إعدادات الأعوام</Link>}
                    </p>
                )}
            </div>

            {isTeacher && <MyClasses />}
            {(isAcademic || (isOwner && stats?.exams?.submitted > 0)) && (
                <section>
                    <h2 className="font-bold text-gray-800">امتحانات بانتظار الاعتماد</h2>
                    {stats?.exams?.awaiting_review?.map((exam) => <Link key={exam.id} to={`/dashboard/exams/${exam.id}`}
                        className="block py-2 border-b border-gray-200 text-gray-800 hover:underline">{exam.name} · {exam.grade_level__name}</Link>)}
                    {stats?.exams?.submitted === 0 && <p className="mt-1 text-sm text-gray-600">لا توجد امتحانات بانتظار الاعتماد.</p>}
                    <Link to="/dashboard/exams?status=submitted" className="inline-flex py-2 text-sm font-bold text-primary-700 underline">عرض الامتحانات بانتظار الاعتماد</Link>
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
            {isOwner && <MySchools currentId={user?.school?.id} multiSchool={!!user?.multi_school} />}

            {!isTeacher && (
                <div className="bg-white rounded-xl p-4 sm:p-6 border border-gray-200">
                    <h2 className="font-bold text-gray-800 mb-4">الطلاب حسب الصف</h2>
                    <div className="space-y-4">
                        {gradeRows.length === 0 && <p className="text-gray-500 text-center py-4">لا يوجد طلاب مقيدون</p>}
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
                <div className="bg-white rounded-xl p-4 sm:p-6 border border-gray-200">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="font-bold text-gray-800">آخر الرسائل</h2>
                        <Link to="/dashboard/messages" className="text-primary-600 hover:text-primary-700 text-sm font-medium">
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
                                        <p className="text-sm text-gray-500 truncate">{message.subject}</p>
                                    </div>
                                    <span className="text-xs text-gray-600 flex-shrink-0">{formatDate(message.created_at)}</span>
                                </Link>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-8 text-gray-500">لا توجد رسائل حتى الآن</div>
                    )}
                </div>
            )}
        </div>
    );
}

export default DashboardHome;
