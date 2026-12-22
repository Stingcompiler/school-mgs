import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileText, BookOpen, Plus, Trash2 } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import ExportButton from '../../components/common/ExportButton';
import { useAuth } from '../../context/AuthContext';
import {
    EXAM_KINDS, EXAM_STATUS_STYLES, SPEC_LABELS, errorText, formatDate, formatMark, smallInputClass,
} from '../../lib/format';

function Toast({ toast }) {
    if (!toast) return null;
    return <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>;
}

function useToast() {
    const [toast, setToast] = useState(null);
    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };
    return [toast, notify];
}

// ------------------------------------------------------------- exam list

function ExamList({ notify }) {
    const { hasRole } = useAuth();
    const canManage = hasRole('admin', 'academic');
    const [params, setParams] = useSearchParams();
    const [years, setYears] = useState([]);
    const [grades, setGrades] = useState([]);
    const [exams, setExams] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const [form, setForm] = useState({ grade_level: '', name: '', kind: 'monthly', exam_date: '' });
    const [showForm, setShowForm] = useState(false);

    const year = params.get('year') || '';
    const grade = params.get('grade') || '';
    const status = params.get('status') || '';

    const setFilter = (key, value) => {
        const next = new URLSearchParams(params);
        if (value) next.set(key, value); else next.delete(key);
        setParams(next, { replace: true });
    };

    useEffect(() => {
        setLoadError('');
        Promise.all([api.getAcademicYears(), api.getGradeLevels(true)]).then(([y, g]) => {
            setYears(y);
            setGrades(g);
            if (!params.get('year')) {
                const current = y.find((x) => x.is_current) || y[0];
                if (current) setFilter('year', String(current.id));
            }
        }).catch((err) => { setLoadError(errorText(err, 'تعذر تحميل الأعوام والصفوف')); setLoading(false); });
    }, [attempt]);

    // `first`: a failed list load replaces the list with a retry; after an
    // action a failed reload only notifies.
    const load = (first = true) => {
        if (!year) return;
        setLoading(true);
        setLoadError('');
        api.getExams({ year, grade, status })
            .then(setExams)
            .catch((err) => (first ? setLoadError(errorText(err, 'تعذر تحميل الامتحانات')) : notify('error', 'تعذر تحديث قائمة الامتحانات. أعد تحميل الصفحة.')))
            .finally(() => setLoading(false));
    };
    useEffect(() => { load(); }, [year, grade, status, attempt]);

    const create = async (e) => {
        e.preventDefault();
        try {
            await api.createExam({ ...form, academic_year: Number(year), exam_date: form.exam_date || null });
            notify('success', 'تم إنشاء الامتحان، ويمكن رصد الدرجات الآن');
            setForm({ grade_level: form.grade_level, name: '', kind: form.kind, exam_date: '' });
            setShowForm(false);
            load(false);
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الامتحان'));
        }
    };

    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
                <select value={year} onChange={(e) => setFilter('year', e.target.value)} aria-label="العام الدراسي" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                </select>
                <select value={grade} onChange={(e) => setFilter('grade', e.target.value)} aria-label="الصف" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    <option value="">كل الصفوف</option>
                    {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <select value={status} onChange={(e) => setFilter('status', e.target.value)} aria-label="الحالة" className="px-3 py-2 rounded-lg border border-gray-200 text-sm">
                    <option value="">كل الحالات</option>
                    <option value="draft">رصد الدرجات</option>
                    <option value="submitted">قيد المراجعة</option>
                    <option value="approved">معتمد</option>
                    <option value="published">منشور</option>
                </select>
                <span className="mr-auto" />
                <ExportButton load={() => api.download('/exams/', { year, grade, status })} disabled={loading || exams.length === 0} />
                {canManage && (
                    <button data-write onClick={() => setShowForm((v) => !v)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                        <Plus className="w-4 h-4" /> امتحان جديد
                    </button>
                )}
            </div>

            {showForm && (
                <form onSubmit={create} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end p-4 rounded-xl bg-gray-50">
                    <label className="text-sm text-gray-600">الصف
                        <select required value={form.grade_level} onChange={(e) => setForm({ ...form, grade_level: e.target.value })} className={smallInputClass}>
                            <option value="">اختر</option>
                            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">النوع
                        <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} className={smallInputClass}>
                            {EXAM_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">الاسم
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اختبار أكتوبر" className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">التاريخ
                        <input type="date" value={form.exam_date} onChange={(e) => setForm({ ...form, exam_date: e.target.value })} className={smallInputClass} />
                    </label>
                    <button type="submit" className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">إنشاء</button>
                    <p className="sm:col-span-5 text-xs text-gray-600">
                        تُنسخ مواد الصف ودرجاتها إلى الامتحان عند إنشائه؛ تعديل مواد الصف لاحقاً لا يغيّر امتحاناً قائماً.
                    </p>
                </form>
            )}

            {loading ? (
                <div className="flex justify-center py-10">
                    <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" />
                </div>
            ) : loadError ? (
                <LoadError message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
            ) : exams.length === 0 ? (
                <p className="text-center text-gray-600 py-10">لا توجد امتحانات بهذه الشروط.</p>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-gray-600 border-b border-gray-100">
                                <th className="text-right font-medium py-3">الامتحان</th>
                                <th className="text-right font-medium py-3">الصف</th>
                                <th className="text-right font-medium py-3 hidden sm:table-cell">النوع</th>
                                <th className="text-right font-medium py-3 hidden md:table-cell">التاريخ</th>
                                <th className="text-right font-medium py-3">الحالة</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {exams.map((exam) => (
                                <tr key={exam.id} className="hover:bg-gray-50">
                                    <td className="py-3">
                                        <Link to={`/dashboard/exams/${exam.id}`} className="font-medium text-primary-700 hover:underline">{exam.name}</Link>
                                        <span className="text-xs text-gray-600 mr-2">{exam.subjects_count} مواد</span>
                                    </td>
                                    <td className="py-3 text-gray-700">{exam.grade_name}</td>
                                    <td className="py-3 text-gray-600 hidden sm:table-cell">{exam.kind_display}</td>
                                    <td className="py-3 text-gray-600 hidden md:table-cell">{formatDate(exam.exam_date)}</td>
                                    <td className="py-3">
                                        <span className={`px-3 py-1 rounded-full text-xs font-medium ${EXAM_STATUS_STYLES[exam.status]}`}>{exam.status_display}</span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

// ------------------------------------------------------------ curriculum

function Curriculum({ notify }) {
    const { readOnly } = useAuth();
    const [subjects, setSubjects] = useState([]);
    const [grades, setGrades] = useState([]);
    const [gradeId, setGradeId] = useState('');
    const [gradeSubjects, setGradeSubjects] = useState([]);
    const [newSubject, setNewSubject] = useState('');
    const [row, setRow] = useState({ subject: '', specialization: '', max_score: 100, pass_score: 50 });
    const [teachers, setTeachers] = useState([]);
    const [assignments, setAssignments] = useState([]);
    const [assign, setAssign] = useState({ user: '', grade_level: '', subject: '' });
    const [assignSubjects, setAssignSubjects] = useState([]);
    useEffect(() => {
        setAssignSubjects([]);
        if (assign.grade_level) api.getGradeSubjects(assign.grade_level).then(setAssignSubjects).catch(() => {});
    }, [assign.grade_level]);

    const [loadError, setLoadError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const loadSubjects = () => api.getSubjects().then(setSubjects);
    const loadAssignments = () => api.getTeacherAssignments().then(setAssignments);

    // Empty subject and teacher tables would look like "nothing set up yet".
    useEffect(() => {
        setLoadError('');
        Promise.all([loadSubjects(), loadAssignments(), api.getGradeLevels(true).then((g) => {
            setGrades(g);
            if (g[0]) setGradeId((current) => current || String(g[0].id));
        }), api.getTeachers().then(setTeachers)])
            .catch((err) => setLoadError(errorText(err, 'تعذر تحميل المواد والتكليفات')));
    }, [attempt]);

    const loadGradeSubjects = () => gradeId && api.getGradeSubjects(gradeId).then(setGradeSubjects)
        .catch((err) => setLoadError(errorText(err, 'تعذر تحميل مواد الصف')));

    useEffect(() => { loadGradeSubjects(); }, [gradeId]);

    const grade = grades.find((g) => String(g.id) === gradeId);
    const activeSubjects = subjects.filter((s) => s.is_active);

    const run = async (fn, message) => {
        try {
            await fn();
            if (message) notify('success', message);
            return true;
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
            return false;
        }
    };

    const addSubject = async (e) => {
        e.preventDefault();
        const order = (subjects.reduce((m, s) => Math.max(m, s.order), 0) || 0) + 10;
        if (await run(() => api.saveSubject({ name: newSubject.trim(), order }), 'تمت إضافة المادة')) {
            setNewSubject('');
            loadSubjects();
        }
    };

    const addGradeSubject = async (e) => {
        e.preventDefault();
        const ok = await run(() => api.saveGradeSubject({
            ...row, grade_level: Number(gradeId), subject: Number(row.subject),
            max_score: Number(row.max_score), pass_score: Number(row.pass_score),
        }), 'تمت إضافة المادة للصف');
        if (ok) {
            setRow({ ...row, subject: '' });
            loadGradeSubjects();
        }
    };

    const updateMarks = async (item, key, value) => {
        // The API sends "100.00" and the box shows "100": compare numbers, not text.
        if (value === '' || Number(value) === Number(item[key])) return;
        if (await run(() => api.saveGradeSubject({ id: item.id, [key]: Number(value) }))) loadGradeSubjects();
        else loadGradeSubjects();
    };

    const addAssignment = async (e) => {
        e.preventDefault();
        const ok = await run(() => api.createTeacherAssignment({
            user: Number(assign.user), grade_level: Number(assign.grade_level), subject: Number(assign.subject),
        }), 'تم التكليف');
        if (ok) {
            setAssign({ ...assign, subject: '' });
            loadAssignments();
        }
    };
    // One line per teacher: their classes and subjects.
    const byTeacher = Object.values(assignments.reduce((acc, a) => {
        (acc[a.user] ||= { user: a.user, name: a.user_name, items: [] }).items.push(a);
        return acc;
    }, {}));

    if (loadError) return <LoadError message={loadError} onRetry={() => setAttempt((n) => n + 1)} />;

    return (
        <div className="space-y-6">
            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                <h2 className="font-bold text-gray-800 mb-1">مواد كل صف</h2>
                <p className="text-sm text-gray-600 mb-4">
                    حدد المواد التي يدرسها كل صف ودرجتها الكاملة ودرجة النجاح. في الصفوف ذات التخصصات
                    يمكن قصر المادة على تخصص واحد.
                </p>
                <select value={gradeId} onChange={(e) => setGradeId(e.target.value)} aria-label="الصف" className="px-3 py-2 rounded-lg border border-gray-200 text-sm mb-4">
                    {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
                <div className="overflow-x-auto">
                    <table className="w-full text-sm min-w-[520px]">
                        <thead>
                            <tr className="text-gray-600 border-b border-gray-100">
                                <th className="text-right font-medium py-2">المادة</th>
                                {grade?.has_specialization && <th className="text-right font-medium py-2">التخصص</th>}
                                <th className="text-right font-medium py-2 w-28">الدرجة الكاملة</th>
                                <th className="text-right font-medium py-2 w-28">درجة النجاح</th>
                                <th className="w-10" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {gradeSubjects.length === 0 && (
                                <tr><td colSpan={5} className="py-4 text-center text-amber-600">لم تُحدَّد مواد لهذا الصف بعد.</td></tr>
                            )}
                            {gradeSubjects.map((item) => (
                                <tr key={item.id}>
                                    <td className="py-2 font-medium text-gray-800">{item.subject_name}</td>
                                    {grade?.has_specialization && (
                                        <td className="py-2 text-gray-600">{item.specialization ? SPEC_LABELS[item.specialization] : 'كل الطلاب'}</td>
                                    )}
                                    <td className="py-2 pl-2">
                                        <input type="text" inputMode="decimal" min="1" defaultValue={formatMark(item.max_score)} readOnly={readOnly} onBlur={(e) => updateMarks(item, 'max_score', e.target.value)} className={smallInputClass} />
                                    </td>
                                    <td className="py-2 pl-2">
                                        <input type="text" inputMode="decimal" min="0" defaultValue={formatMark(item.pass_score)} readOnly={readOnly} onBlur={(e) => updateMarks(item, 'pass_score', e.target.value)} className={smallInputClass} />
                                    </td>
                                    <td className="py-2">
                                        <button data-write
                                            onClick={async () => { if (await run(() => api.deleteGradeSubject(item.id), 'تم الحذف')) loadGradeSubjects(); }}
                                            aria-label="حذف" className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <form onSubmit={addGradeSubject} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
                    <label className="text-sm text-gray-600 col-span-2 sm:col-span-1">المادة
                        <select required value={row.subject} onChange={(e) => setRow({ ...row, subject: e.target.value })} className={smallInputClass}>
                            <option value="">اختر</option>
                            {activeSubjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">التخصص
                        <select value={row.specialization} disabled={!grade?.has_specialization} onChange={(e) => setRow({ ...row, specialization: e.target.value })} className={smallInputClass}>
                            <option value="">كل الطلاب</option>
                            <option value="Sci">علمي فقط</option>
                            <option value="Lit">أدبي فقط</option>
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">الكاملة
                        <input type="text" inputMode="decimal" min="1" required value={row.max_score} onChange={(e) => setRow({ ...row, max_score: e.target.value })} className={smallInputClass} />
                    </label>
                    <label className="text-sm text-gray-600">النجاح
                        <input type="text" inputMode="decimal" min="0" required value={row.pass_score} onChange={(e) => setRow({ ...row, pass_score: e.target.value })} className={smallInputClass} />
                    </label>
                    <button type="submit" className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                        <Plus className="w-4 h-4" /> إضافة
                    </button>
                </form>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                <h2 className="font-bold text-gray-800 mb-1">تكليف المعلمين</h2>
                <p className="text-sm text-gray-600 mb-4">
                    يرى المعلم صفوفه وطلابها وامتحاناتها فقط، ويرصد درجات المواد المكلّف بها. تُنشأ حساباتهم من الإعدادات ← المستخدمون.
                </p>
                <div className="divide-y divide-gray-100">
                    {assignments.length === 0 && <p className="text-gray-600 py-2 text-sm">لا توجد تكليفات.</p>}
                    {byTeacher.map((t) => (
                        <div key={t.user} className="py-3 text-sm">
                            <p className="font-medium text-gray-800 mb-1">{t.name}</p>
                            <div className="flex flex-wrap gap-2">
                                {t.items.map((a) => (
                                    <span key={a.id} className="inline-flex items-center gap-1 ps-3 pe-1 py-1 rounded-lg bg-gray-50 border border-gray-100">
                                        {a.subject_name} · {a.grade_name}
                                        <button data-write
                                            onClick={async () => { if (await run(() => api.deleteTeacherAssignment(a.id), 'أُلغي التكليف')) loadAssignments(); }}
                                            aria-label={`إلغاء تكليف ${t.name}: ${a.subject_name} · ${a.grade_name}`} className="p-1 text-red-500 hover:bg-red-50 rounded"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
                <form onSubmit={addAssignment} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <label className="text-sm text-gray-600">المعلم
                        <select required value={assign.user} onChange={(e) => setAssign({ ...assign, user: e.target.value })} className={smallInputClass}>
                            <option value="">{teachers.length ? 'اختر' : 'لا توجد حسابات معلمين'}</option>
                            {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">الصف
                        <select required value={assign.grade_level} onChange={(e) => setAssign({ ...assign, grade_level: e.target.value, subject: '' })} className={smallInputClass}>
                            <option value="">اختر</option>
                            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">المادة
                        <select required value={assign.subject} onChange={(e) => setAssign({ ...assign, subject: e.target.value })} className={smallInputClass}>
                            <option value="">{!assign.grade_level ? 'اختر الصف أولاً' : assignSubjects.length ? 'اختر' : 'لا مواد لهذا الصف'}</option>
                            {[...new Map(assignSubjects.map((gs) => [gs.subject, gs])).values()].map((gs) => (
                                <option key={gs.subject} value={gs.subject}>{gs.subject_name}</option>
                            ))}
                        </select>
                    </label>
                    <button type="submit" className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                        <Plus className="w-4 h-4" /> تكليف
                    </button>
                </form>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
                <h2 className="font-bold text-gray-800 mb-4">قائمة المواد</h2>
                <div className="flex flex-wrap gap-2">
                    {subjects.map((s) => (
                        <button
                            key={s.id}
                            onClick={async () => {
                                if (await run(() => api.saveSubject({ id: s.id, is_active: !s.is_active }))) loadSubjects();
                            }}
                            title={s.is_active ? 'اضغط لإيقاف المادة' : 'اضغط لتفعيل المادة'}
                            className={`px-3 py-1.5 rounded-full text-sm ${s.is_active ? 'bg-primary-50 text-primary-700' : 'bg-gray-100 text-gray-600 line-through'}`}
                        >
                            {s.name}
                        </button>
                    ))}
                </div>
                <form onSubmit={addSubject} className="mt-4 flex gap-3">
                    <input required value={newSubject} onChange={(e) => setNewSubject(e.target.value)} placeholder="اسم مادة جديدة" className={smallInputClass} />
                    <button type="submit" className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                        <Plus className="w-4 h-4" /> مادة
                    </button>
                </form>
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ page

function Exams() {
    const { hasRole } = useAuth();
    const [toast, notify] = useToast();
    const [tab, setTab] = useState('exams');
    const canManage = hasRole('admin', 'academic');

    return (
        <div className="space-y-6">
            <Toast toast={toast} />
            <div>
                <h1 className="text-2xl font-bold text-gray-800">الامتحانات والنتائج</h1>
                <p className="text-gray-600">رصد ← مراجعة ← اعتماد ← نشر</p>
            </div>
            {canManage && (
                <div className="flex flex-wrap gap-2">
                    {[{ key: 'exams', label: 'الامتحانات', icon: FileText }, { key: 'curriculum', label: 'المواد والمعلمون', icon: BookOpen }].map((t) => (
                        <button
                            key={t.key}
                            onClick={() => setTab(t.key)}
                            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${tab === t.key ? 'bg-primary-700 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                        >
                            <t.icon className="w-4 h-4" /> {t.label}
                        </button>
                    ))}
                </div>
            )}
            {tab === 'exams' ? <ExamList notify={notify} /> : <Curriculum notify={notify} />}
        </div>
    );
}

export default Exams;
