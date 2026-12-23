import { useEffect, useState } from 'react';
import api from '../../../api';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import LoadError from '../../../components/common/LoadError';
import { weekday } from '../../../lib/attendance';
import { countOf, errorText, khartoumToday, smallInputClass } from '../../../lib/format';
import { LESSONS, classQuery } from '../../../lib/timetable';

const card = 'bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6';

function LessonRow({ lesson, free, canEdit, busy, onPick }) {
    const now = lesson.cover;
    const same = free.filter((t) => t.subjects.includes(lesson.subject));
    const rest = free.filter((t) => !t.subjects.includes(lesson.subject));
    const option = (t) => <option key={t.id} value={t.id}>{t.name}{t.covers ? ` (غطّى ${countOf(t.covers, LESSONS)} هذا الشهر)` : ''}</option>;
    return (
        <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <span className="text-gray-700"><b className="text-gray-900">الحصة {lesson.period}</b> · {lesson.class_name} · {lesson.subject_name}</span>
            {canEdit ? (
                <span className="w-full sm:w-72"><select data-write aria-label={`بديل الحصة ${lesson.period} في ${lesson.class_name}`} value={now?.id || ''} disabled={busy} onChange={(e) => onPick(lesson, e.target.value)} className={smallInputClass}>
                    <option value="">{free.length || now ? 'بلا بديل' : 'لا معلم متفرغ في هذه الحصة'}</option>
                    {now && <option value={now.id}>{now.name}</option>}
                    {same.length > 0 && <optgroup label="يدرّسون المادة">{same.map(option)}</optgroup>}
                    {rest.length > 0 && <optgroup label="متفرغون">{rest.map(option)}</optgroup>}
                </select></span>
            ) : <span className={now ? 'text-gray-800' : 'text-red-700'}>{now ? `البديل: ${now.name}` : 'بلا بديل'}</span>}
        </li>
    );
}

/** The day's absent teachers, their lessons, and who takes each one. */
export default function AbsentTeachers({ canEdit }) {
    const [date, setDate] = useState(khartoumToday());
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [error, setError] = useState('');
    const [form, setForm] = useState({ user: '', reason: '' });
    const [busy, setBusy] = useState(false);
    const [removing, setRemoving] = useState(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let stale = false;
        setData(null);
        setFailed('');
        if (date) api.getTeacherDay(date).then((d) => !stale && setData(d)).catch((err) => !stale && setFailed(errorText(err, 'تعذر تحميل غياب المعلمين')));
        return () => { stale = true; };
    }, [date, attempt]);

    const send = async (action) => {
        setBusy(true);
        setError('');
        try {
            setData(await action());
            return true;
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
            return false;
        } finally {
            setBusy(false);
        }
    };
    const add = async (e) => {
        e.preventDefault();
        if (await send(() => api.addTeacherAbsence(Number(form.user), date, form.reason))) setForm({ user: '', reason: '' });
    };
    const present = data?.teachers.filter((t) => !data.absences.some((a) => a.user === t.id)) || [];

    return (
        <div className="space-y-4">
            <section className={card}>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="text-sm text-gray-600">اليوم{date && `: ${weekday(date)}`}
                        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={smallInputClass} />
                    </label>
                    {canEdit && data && (
                        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
                            <label className="text-sm text-gray-600">معلم غائب
                                <select required value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} className={smallInputClass}>
                                    <option value="">اختر المعلم</option>
                                    {present.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                </select>
                            </label>
                            <label className="text-sm text-gray-600">السبب (اختياري)
                                <input value={form.reason} maxLength={200} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={smallInputClass} />
                            </label>
                            <button data-write type="submit" disabled={busy} className="rounded-xl bg-primary-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">تسجيل الغياب</button>
                        </form>
                    )}
                </div>
                {data && !data.teachers.length && <p className="mt-3 text-sm text-gray-600">لا توجد حسابات بصلاحية «معلم». يُنشئها المدير من الإعدادات ← المستخدمون.</p>}
                {data && !data.school_day && <p className="mt-3 text-sm text-amber-900">هذا اليوم ليس من أيام الدراسة في الجدول.</p>}
                {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
            </section>
            {failed ? <LoadError message={failed} onRetry={() => setAttempt((n) => n + 1)} /> : !data ? <p className="py-12 text-center text-gray-600">{date ? 'جارٍ التحميل…' : 'اختر اليوم.'}</p>
                : data.absences.length === 0 ? <p className="py-12 text-center text-gray-600">لم يُسجَّل غياب معلم في هذا اليوم.</p>
                    : data.absences.map((a) => (
                        <section key={a.id} className={card}>
                            <div className="flex items-start justify-between gap-3">
                                <div><h2 className="font-bold text-gray-800">{a.name}</h2>{a.reason && <p className="text-sm text-gray-600">{a.reason}</p>}</div>
                                {canEdit && <button data-write type="button" onClick={() => { setError(''); setRemoving(a); }} className="rounded-xl bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-700">حذف الغياب</button>}
                            </div>
                            {a.lessons.length === 0 ? <p className="mt-2 text-sm text-gray-600">لا حصص له في الجدول هذا اليوم.</p> : (
                                <ul className="mt-2 divide-y divide-gray-100">
                                    {a.lessons.map((l) => (
                                        <LessonRow key={`${l.grade}-${l.section}-${l.period}`} lesson={l} free={data.free[l.period] || []} canEdit={canEdit} busy={busy}
                                            onPick={(lesson, substitute) => send(() => api.setLessonCover(a.id, { ...classQuery(lesson), period: lesson.period, substitute: substitute ? Number(substitute) : null }))} />
                                    ))}
                                </ul>
                            )}
                        </section>
                    ))}
            <ConfirmDialog isOpen={!!removing} onClose={() => setRemoving(null)} busy={busy} error={error} isDestructive title="حذف الغياب" confirmLabel="حذف"
                message={removing ? `يُحذف غياب ${removing.name} في هذا اليوم، ومعه بدلاء حصصه.` : ''}
                onConfirm={async () => { if (await send(() => api.removeTeacherAbsence(removing.id))) setRemoving(null); }} />
        </div>
    );
}
