/** A grade's classes (فصول) and the students in each: define them, distribute the students, print the lists. */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import api from '../../api';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { SPEC_LABELS, STUDENTS, countOf, errorText, smallInputClass } from '../../lib/format';

const NONE = 'none';
const inClass = (student, key) => (key === NONE ? !student.section : student.section === key);

/** One sheet per class, or the class being viewed. */
function PrintLists({ data, groups, schoolName }) {
    const cell = 'border border-gray-400 px-2 py-1.5 text-right';
    const tracks = data.students.some((s) => s.track);
    return (
        <div className="hidden print:block">
            {groups.map((g, i) => (
                <section key={g.key} className={i ? 'break-before-page' : ''}>
                    <h1 className="text-xl font-bold text-center">{schoolName}</h1>
                    <p className="text-center mb-4">
                        قائمة طلاب {data.grade.name}{g.key === NONE ? (data.sections.length ? ' — بلا فصل' : '') : ` — فصل ${g.name}`}، <bdi>{data.year}</bdi>
                    </p>
                    <table className="w-full text-sm border-collapse">
                        <thead><tr>{['م', 'الاسم', 'الكود', ...(tracks ? ['التخصص'] : []), 'ملاحظات'].map((h) => <th key={h} className={cell}>{h}</th>)}</tr></thead>
                        <tbody>
                            {g.students.map((s, n) => (
                                <tr key={s.enrollment} className="break-inside-avoid">
                                    <td className={cell}>{n + 1}</td>
                                    <td className={cell}>{s.name}</td>
                                    <td className={cell}>{s.code}</td>
                                    {tracks && <td className={cell}>{SPEC_LABELS[s.track]}</td>}
                                    <td className={`${cell} w-1/3`} />
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            ))}
        </div>
    );
}

export default function Sections() {
    const { schoolName, readOnly } = useAuth();
    const [params, setParams] = useSearchParams();
    const gradeId = params.get('grade') || '';
    const [grades, setGrades] = useState([]);
    const [years, setYears] = useState([]);
    const [year, setYear] = useState(''); // '' = the current year
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [message, setMessage] = useState(null);
    const [busy, setBusy] = useState(false);
    const [view, setView] = useState(''); // '' = everyone, NONE, or a class id
    const [picked, setPicked] = useState(new Set());
    const [target, setTarget] = useState('');
    const [newName, setNewName] = useState('');
    const [renaming, setRenaming] = useState(null);
    const [removing, setRemoving] = useState(null);
    const [spreading, setSpreading] = useState(false);
    const request = useRef(0);

    const loadLists = () => {
        setFailed('');
        Promise.all([api.getGradeLevels(true), api.getAcademicYears()])
            .then(([g, y]) => {
                setGrades(g);
                setYears(y);
                if (!gradeId && g[0]) setParams({ grade: String(g[0].id) }, { replace: true });
            })
            .catch((err) => setFailed(errorText(err, 'تعذر تحميل الصفوف')));
    };
    useEffect(loadLists, []);

    const load = async () => {
        if (!gradeId) return;
        const id = ++request.current;
        try {
            const next = await api.getSectionRoster(gradeId, year);
            if (request.current === id) { setData(next); setFailed(''); }
        } catch (err) {
            if (request.current === id) setFailed(errorText(err, 'تعذر تحميل طلاب الصف'));
        }
    };
    useEffect(() => {
        setData(null);
        setView('');
        setPicked(new Set());
        setTarget('');
        setRenaming(null);
        setMessage(null);
        load();
    }, [gradeId, year]);

    const run = async (fn, success) => {
        setBusy(true);
        setMessage(null);
        try {
            await fn();
            await load();
            setMessage({ text: success });
            return true;
        } catch (err) {
            setMessage({ error: true, text: errorText(err, 'تعذر الحفظ') });
            return false;
        } finally {
            setBusy(false);
        }
    };

    if (failed) return <LoadError message={failed} onRetry={() => { loadLists(); load(); }} />;

    const sections = data?.sections || [];
    const students = data?.students || [];
    const nameOf = (id) => sections.find((s) => s.id === id)?.name || '';
    const shown = view ? students.filter((s) => inClass(s, view)) : students;
    const unplaced = students.filter((s) => !s.section);
    const chosen = shown.filter((s) => picked.has(s.enrollment));
    const groups = [...sections.map((s) => ({ key: s.id, name: s.name })), { key: NONE, name: 'بلا فصل' }]
        .map((g) => ({ ...g, students: students.filter((s) => inClass(s, g.key)) }));

    const addSection = async (e) => {
        e.preventDefault();
        if (await run(() => api.createSection({ grade_level: Number(gradeId), name: newName }), `أُضيف الفصل ${newName.trim()}.`)) setNewName('');
    };
    const rename = async (e) => {
        e.preventDefault();
        if (await run(() => api.updateSection(renaming.id, { name: renaming.name }), 'حُفظ اسم الفصل.')) setRenaming(null);
    };
    const remove = async () => {
        await run(() => api.deleteSection(removing.id), `حُذف الفصل ${removing.name}.`);
        setRemoving(null);
        setView('');
    };
    const move = async (e) => {
        e.preventDefault();
        const section = target === NONE ? null : Number(target);
        const done = await run(
            () => api.assignSections(chosen.map((s) => ({ enrollment: s.enrollment, section }))),
            section ? `نُقل إلى الفصل ${nameOf(section)}: ${countOf(chosen.length, STUDENTS)}.` : `أُخرج من الفصل: ${countOf(chosen.length, STUDENTS)}.`,
        );
        if (done) setPicked(new Set());
    };
    // By name, each to the class with the fewest students; those already placed stay.
    const spread = async () => {
        const sizes = sections.map((s) => ({ id: s.id, count: students.filter((x) => x.section === s.id).length }));
        const plan = unplaced.map((s) => {
            const smallest = sizes.reduce((a, b) => (b.count < a.count ? b : a));
            smallest.count += 1;
            return { enrollment: s.enrollment, section: smallest.id };
        });
        await run(() => api.assignSections(plan), `وُزّع على الفصول: ${countOf(plan.length, STUDENTS)}.`);
        setSpreading(false);
    };
    const toggle = (id) => setPicked((old) => {
        const next = new Set(old);
        if (!next.delete(id)) next.add(id);
        return next;
    });
    const allPicked = shown.length > 0 && chosen.length === shown.length;
    const tab = (key, label, count) => (
        <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setPicked(new Set()); }}
            className={`px-3 py-1.5 rounded-xl text-sm font-medium ${view === key ? 'bg-primary-100 text-primary-700' : 'bg-gray-100 text-gray-700'}`}>
            {label} ({count})
        </button>
    );

    return (
        <div className="space-y-6">
            <ConfirmDialog isOpen={!!removing} onClose={() => setRemoving(null)} onConfirm={remove} busy={busy} isDestructive
                title={`حذف الفصل ${removing?.name}؟`} confirmLabel="حذف الفصل"
                message="يُلغى معه تكليف المعلمين بهذا الفصل. إن كان فيه طلاب فانقلهم أولاً." />
            <ConfirmDialog isOpen={spreading} onClose={() => setSpreading(false)} onConfirm={spread} busy={busy}
                title="توزيع من لا فصل لهم؟" confirmLabel="توزيع"
                message={`يوزَّع ${countOf(unplaced.length, STUDENTS)} حسب ترتيب الأسماء، كلٌّ إلى الفصل الأقل عدداً. لا يتغير فصل من وُضع من قبل، ويمكنك نقل أي طالب بعد ذلك.`} />

            <div className="flex items-start gap-3 print:hidden">
                <Link to="/dashboard/students" aria-label="العودة إلى قائمة الطلاب" className="p-2 rounded-lg hover:bg-gray-100">
                    <ArrowRight className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">الفصول</h1>
                    <p className="text-gray-600">
                        إن كان في الصف أكثر من فصل، مثل (أ) و(ب)، فأضف فصوله ثم ضع كل طالب في فصله. الصف ذو الفصل الواحد لا يحتاج إلى ذلك.
                    </p>
                </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
                    <label className="text-sm text-gray-600">الصف
                        <select value={gradeId} onChange={(e) => setParams({ grade: e.target.value }, { replace: true })} className={smallInputClass}>
                            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">العام الدراسي
                        <select value={year} onChange={(e) => setYear(e.target.value)} className={smallInputClass}>
                            <option value="">العام الحالي</option>
                            {years.filter((y) => !y.is_current).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                        </select>
                    </label>
                </div>

                {!data ? <p role="status" className="mt-4 text-gray-600">{grades.length || !years.length ? 'جارٍ التحميل…' : 'لا توجد صفوف. أضفها من الإعدادات.'}</p> : (
                    <>
                        <h2 className="font-bold text-gray-800 mt-6 mb-2">فصول {data.grade.name}</h2>
                        {sections.length === 0 && <p className="text-sm text-gray-600">لم تُضف فصول لهذا الصف، فيُعامل فصلاً واحداً.</p>}
                        <ul className="divide-y divide-gray-100 max-w-2xl">
                            {sections.map((s) => (
                                <li key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                                    {renaming?.id === s.id ? (
                                        <form onSubmit={rename} className="flex flex-1 items-center gap-2">
                                            <input autoFocus required maxLength={30} aria-label={`اسم الفصل ${s.name}`} value={renaming.name}
                                                onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} className={smallInputClass} />
                                            <button data-write type="submit" disabled={busy} className="px-3 py-2 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">حفظ</button>
                                            <button type="button" onClick={() => setRenaming(null)} className="px-3 py-2 rounded-xl bg-gray-100 text-gray-700">إلغاء</button>
                                        </form>
                                    ) : (
                                        <>
                                            <span><b className="text-gray-800">{s.name}</b> <span className="text-gray-600">· {countOf(students.filter((x) => x.section === s.id).length, STUDENTS)}</span></span>
                                            <span className="flex gap-1">
                                                <button data-write type="button" onClick={() => setRenaming(s)} aria-label={`تعديل اسم الفصل ${s.name}`} className="p-2 rounded-lg text-gray-600 hover:bg-gray-100"><Pencil className="w-4 h-4" /></button>
                                                <button data-write type="button" onClick={() => setRemoving(s)} aria-label={`حذف الفصل ${s.name}`} className="p-2 rounded-lg text-red-600 hover:bg-red-50"><Trash2 className="w-4 h-4" /></button>
                                            </span>
                                        </>
                                    )}
                                </li>
                            ))}
                        </ul>
                        <form data-write onSubmit={addSection} className="mt-3 flex flex-wrap items-end gap-2">
                            <label className="text-sm text-gray-600 w-40">اسم الفصل الجديد
                                <input required maxLength={30} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="مثلاً: أ" className={smallInputClass} />
                            </label>
                            <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium disabled:opacity-50">
                                <Plus className="w-4 h-4" aria-hidden /> إضافة فصل
                            </button>
                        </form>
                        <p role="status" className={`mt-3 text-sm ${message?.error ? 'text-red-600' : 'text-green-700'}`}>{message?.text}</p>
                    </>
                )}
            </div>

            {data && (
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                        <h2 className="font-bold text-gray-800">طلاب {data.grade.name}{data.year && <> · <bdi>{data.year}</bdi></>}</h2>
                        <div className="flex flex-wrap gap-2">
                            {sections.length > 0 && unplaced.length > 0 && (
                                <button data-write type="button" onClick={() => setSpreading(true)} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">
                                    توزيع من لا فصل لهم
                                </button>
                            )}
                            {shown.length > 0 && (
                                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">
                                    <Printer className="w-4 h-4" aria-hidden /> طباعة {view || !sections.length ? 'القائمة' : 'قوائم الفصول'}
                                </button>
                            )}
                        </div>
                    </div>
                    {students.length === 0 ? <p className="text-sm text-gray-600">لا يوجد طلاب مقيدون في هذا الصف لهذا العام.</p> : (
                        <>
                            {sections.length > 0 && (
                                <div className="flex flex-wrap gap-2 mb-3">
                                    {tab('', 'الكل', students.length)}
                                    {groups.map((g) => tab(g.key, g.name, g.students.length))}
                                </div>
                            )}
                            {sections.length > 0 && !readOnly && shown.length > 0 && (
                                <form onSubmit={move} className="flex flex-wrap items-end justify-between gap-3 py-3 border-y border-gray-100">
                                    <label className="flex items-center gap-2 text-sm text-gray-700 py-2">
                                        <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(shown.map((s) => s.enrollment)))} className="w-4 h-4" />
                                        {chosen.length ? `المحددون: ${chosen.length}` : 'تحديد الكل'}
                                    </label>
                                    <div className="flex items-center gap-2">
                                        <select required aria-label="الفصل الذي يُنقل إليه المحددون" value={target} onChange={(e) => setTarget(e.target.value)} className={smallInputClass}>
                                            <option value="">نقل إلى فصل…</option>
                                            {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                            <option value={NONE}>بلا فصل</option>
                                        </select>
                                        <button data-write type="submit" disabled={busy || !chosen.length} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">نقل</button>
                                    </div>
                                </form>
                            )}
                            {shown.length === 0 && <p className="text-sm text-gray-600">لا أحد هنا.</p>}
                            <ul className="divide-y divide-gray-100">
                                {shown.map((s) => (
                                    <li key={s.enrollment}>
                                        <label className="py-2 flex items-center gap-3 text-sm">
                                            {sections.length > 0 && !readOnly && (
                                                <input type="checkbox" checked={picked.has(s.enrollment)} onChange={() => toggle(s.enrollment)} className="w-4 h-4 shrink-0" />
                                            )}
                                            <span className="flex-1 min-w-0">
                                                <span className="font-medium text-gray-800">{s.name}</span>
                                                <span className="text-gray-600"> · <bdi>{s.code}</bdi>{s.track && ` · ${SPEC_LABELS[s.track]}`}</span>
                                            </span>
                                            {sections.length > 0 && (
                                                <span className={s.section ? 'font-bold text-gray-800' : 'text-gray-600'}>{nameOf(s.section) || 'بلا فصل'}</span>
                                            )}
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </div>
            )}
            {data && <PrintLists data={data} schoolName={schoolName}
                groups={groups.filter((g) => g.students.length && (!view || g.key === view))} />}
        </div>
    );
}
