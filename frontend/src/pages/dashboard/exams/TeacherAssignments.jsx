/** Which teacher enters which subject, for a whole grade or for one of its classes. */
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { errorText, smallInputClass } from '../../../lib/format';

export default function TeacherAssignments({ grades, run }) {
    const [teachers, setTeachers] = useState([]);
    const [assignments, setAssignments] = useState([]);
    const [form, setForm] = useState({ user: '', grade_level: '', section: '', subject: '' });
    const [subjects, setSubjects] = useState([]);
    const [failed, setFailed] = useState('');

    const loadAssignments = () => api.getTeacherAssignments().then(setAssignments);
    const load = () => {
        setFailed('');
        Promise.all([loadAssignments(), api.getTeachers().then(setTeachers)])
            .catch((err) => setFailed(errorText(err, 'تعذر تحميل تكليفات المعلمين')));
    };
    useEffect(load, []);
    useEffect(() => {
        setSubjects([]);
        if (form.grade_level) api.getGradeSubjects(form.grade_level).then(setSubjects).catch(() => {});
    }, [form.grade_level]);

    const sections = grades.find((g) => String(g.id) === form.grade_level)?.sections || [];

    const add = async (e) => {
        e.preventDefault();
        const ok = await run(() => api.createTeacherAssignment({
            user: Number(form.user), grade_level: Number(form.grade_level), subject: Number(form.subject),
            section: form.section ? Number(form.section) : null,
        }), 'تم التكليف');
        if (ok) {
            setForm({ ...form, subject: '' });
            loadAssignments();
        }
    };
    // One line per teacher: their classes and subjects.
    const byTeacher = Object.values(assignments.reduce((acc, a) => {
        (acc[a.user] ||= { user: a.user, name: a.user_name, items: [] }).items.push(a);
        return acc;
    }, {}));
    const label = (a) => `${a.subject_name} · ${a.grade_name}${a.section_name ? ` (${a.section_name})` : ''}`;

    if (failed) return <LoadError message={failed} onRetry={load} />;

    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            <h2 className="font-bold text-gray-800 mb-1">تكليف المعلمين</h2>
            <p className="text-sm text-gray-600 mb-4">
                يرى المعلم صفوفه وطلابها وامتحاناتها فقط، ويرصد درجات المواد المكلّف بها. إن كان الصف مقسّماً إلى فصول فيمكن تكليفه بفصل بعينه.
                تُنشأ حساباتهم من الإعدادات ← المستخدمون.
            </p>
            <div className="divide-y divide-gray-100">
                {assignments.length === 0 && <p className="text-gray-600 py-2 text-sm">لا توجد تكليفات.</p>}
                {byTeacher.map((t) => (
                    <div key={t.user} className="py-3 text-sm">
                        <p className="font-medium text-gray-800 mb-1">{t.name}</p>
                        <div className="flex flex-wrap gap-2">
                            {t.items.map((a) => (
                                <span key={a.id} className="inline-flex items-center gap-1 ps-3 pe-1 py-1 rounded-lg bg-gray-50 border border-gray-100">
                                    {label(a)}
                                    <button data-write
                                        onClick={async () => { if (await run(() => api.deleteTeacherAssignment(a.id), 'أُلغي التكليف')) loadAssignments(); }}
                                        aria-label={`إلغاء تكليف ${t.name}: ${label(a)}`} className="p-1 text-red-500 hover:bg-red-50 rounded"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </span>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
            <form onSubmit={add} className={`mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 gap-3 items-end ${sections.length ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}>
                <label className="text-sm text-gray-600">المعلم
                    <select required value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} className={smallInputClass}>
                        <option value="">{teachers.length ? 'اختر' : 'لا توجد حسابات معلمين'}</option>
                        {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                </label>
                <label className="text-sm text-gray-600">الصف
                    <select required value={form.grade_level} onChange={(e) => setForm({ ...form, grade_level: e.target.value, section: '', subject: '' })} className={smallInputClass}>
                        <option value="">اختر</option>
                        {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                </label>
                {sections.length > 0 && (
                    <label className="text-sm text-gray-600">الفصل
                        <select value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} className={smallInputClass}>
                            <option value="">كل الفصول</option>
                            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </label>
                )}
                <label className="text-sm text-gray-600">المادة
                    <select required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className={smallInputClass}>
                        <option value="">{!form.grade_level ? 'اختر الصف أولاً' : subjects.length ? 'اختر' : 'لا مواد لهذا الصف'}</option>
                        {[...new Map(subjects.map((gs) => [gs.subject, gs])).values()].map((gs) => (
                            <option key={gs.subject} value={gs.subject}>{gs.subject_name}</option>
                        ))}
                    </select>
                </label>
                <button type="submit" className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">
                    <Plus className="w-4 h-4" /> تكليف
                </button>
            </form>
        </div>
    );
}
