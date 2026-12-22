/** One class's register for one day. Everyone starts as present; the teacher changes who is not. */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import api from '../../api';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { STATUSES, weekday } from '../../lib/attendance';
import { errorText, formatDate, formatDateTime, khartoumToday } from '../../lib/format';
import { OFFLINE_EVENT, pendingAttendance, readDraft, writeDraft } from '../../lib/offline';

export default function AttendanceSheet() {
    const { readOnly } = useAuth();
    const [params] = useSearchParams();
    const grade = params.get('grade');
    const section = params.get('section') || '';
    const date = params.get('date') || khartoumToday();
    const draftId = `attendance-${grade}-${section}-${date}`;
    const [sheet, setSheet] = useState(null);
    const [seen, setSeen] = useState({}); // what is saved (or waiting to be sent), by enrollment
    const [values, setValues] = useState({});
    const [failed, setFailed] = useState('');
    const [message, setMessage] = useState(null);
    const [busy, setBusy] = useState(false);
    const [clearing, setClearing] = useState(false);

    const show = (students, saved, typed = {}) => {
        setSeen(saved);
        setValues(Object.fromEntries(students.map(({ enrollment: id }) => [id, typed[id] || saved[id] || 'present'])));
    };
    const load = async () => {
        const data = await api.getAttendanceSheet(grade, section, date);
        const waiting = pendingAttendance(date);
        const saved = Object.fromEntries(data.students.map((s) => [s.enrollment, s.enrollment in waiting ? waiting[s.enrollment] : s.status]));
        show(data.students, saved, (data.can_edit && readDraft(draftId)) || {});
        setSheet(data);
    };
    const open = () => {
        setSheet(null);
        setFailed('');
        setMessage(null);
        load().catch((err) => setFailed(errorText(err, 'تعذر تحميل كشف الحضور')));
    };
    useEffect(open, [grade, section, date]);

    // Kept on the device while typing, so leaving the page loses nothing.
    useEffect(() => {
        if (sheet?.can_edit) writeDraft(draftId, Object.fromEntries(Object.entries(values).filter(([id, v]) => v !== (seen[id] || 'present'))));
    }, [values, seen, sheet]);

    // Once a register that waited for the connection is sent, show what the server now has.
    const queued = Boolean(message?.queued);
    useEffect(() => {
        if (!queued) return undefined;
        const onSent = () => { if (!Object.keys(pendingAttendance(date)).length) open(); };
        window.addEventListener(OFFLINE_EVENT, onSent);
        return () => window.removeEventListener(OFFLINE_EVENT, onSent);
    }, [queued, date]);

    const back = `/dashboard/attendance?date=${date}`;
    if (failed) return <LoadError message={failed} onRetry={open} />;
    if (!sheet) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;

    const { students } = sheet;
    const editing = sheet.can_edit && !readOnly;
    const changed = students.filter((s) => values[s.enrollment] !== seen[s.enrollment]);
    const recorded = students.filter((s) => seen[s.enrollment]);
    const save = async (rows, success) => {
        setBusy(true);
        setMessage(null);
        try {
            const result = await api.saveAttendance(date, rows.map((r) => ({ ...r, was: seen[r.enrollment] ?? null })),
                `${sheet.class_name} يوم ${formatDate(date)}`, `/dashboard/attendance/class?${params}`);
            if (result.queued) {
                show(students, { ...seen, ...Object.fromEntries(rows.map((r) => [r.enrollment, r.status])) });
                setMessage({ queued: true, text: 'لا يوجد اتصال: حُفظ الحضور على هذا الجهاز ويُرسل تلقائياً عند عودة الاتصال.' });
            } else {
                writeDraft(draftId, {});
                setMessage(result.kept.length
                    ? { error: true, text: `سجّل غيرك حالة أخرى لهؤلاء بعد أن فتحت الكشف، فبقيت كما سجّلها: ${result.kept.join('، ')}. راجعهم وعدّل ما يلزم.` }
                    : { text: success });
                await load();
            }
        } catch (err) {
            setMessage({ error: true, text: errorText(err, 'تعذر حفظ الحضور') });
        } finally {
            setBusy(false);
            setClearing(false);
        }
    };

    return (
        <div className="space-y-6">
            <ConfirmDialog isOpen={clearing} onClose={() => setClearing(false)} busy={busy} isDestructive
                onConfirm={() => save(recorded.map((s) => ({ enrollment: s.enrollment, status: null })), 'أُلغي تسجيل هذا اليوم.')}
                title="إلغاء تسجيل هذا اليوم؟" confirmLabel="إلغاء التسجيل"
                message={`يُحذف حضور ${sheet.class_name} يوم ${weekday(date)} ${formatDate(date)} ونتائج الاتصال بأسر الغائبين فيه. استعمله إذا سُجّل اليوم خطأً، كيوم عطلة.`} />
            <div className="flex items-start gap-3">
                <Link to={back} aria-label="العودة إلى الحضور" className="p-2 rounded-lg hover:bg-gray-100"><ArrowRight className="w-5 h-5" /></Link>
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">حضور {sheet.class_name}</h1>
                    <p className="text-gray-600">{weekday(date)} <bdi>{formatDate(date)}</bdi></p>
                </div>
            </div>
            <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
                {recorded.length === 0 ? (
                    <p className="text-sm text-amber-900">لم يُسجَّل حضور هذا اليوم بعد.{editing && ' غيّر حالة من غاب أو تأخر، ثم احفظ ليُسجَّل الباقون حاضرين.'}</p>
                ) : sheet.recorded_at && (
                    <p className="text-sm text-gray-600">آخر تسجيل: <bdi>{sheet.recorded_by}</bdi>، <bdi>{formatDateTime(sheet.recorded_at)}</bdi></p>
                )}
                {!sheet.can_edit && <p className="mt-1 text-sm text-gray-600">مضى على هذا اليوم أكثر من أسبوع. اطلب من الإدارة تعديله.</p>}
                <ul className="mt-2 divide-y divide-gray-100">
                    {students.map((s) => (
                        <li key={s.enrollment} className="py-3 sm:flex items-center justify-between gap-4">
                            <p className="text-sm font-medium text-gray-800">{s.name} <bdi className="font-normal text-gray-600">{s.code}</bdi></p>
                            <div role="group" aria-label={`حضور ${s.name}`} className="mt-2 sm:mt-0 grid grid-cols-4 gap-1 sm:w-72 shrink-0">
                                {STATUSES.map(({ value, label, className }) => {
                                    const on = values[s.enrollment] === value && (editing || seen[s.enrollment]);
                                    return (
                                        <button key={value} type="button" aria-pressed={Boolean(on)} disabled={!editing || busy}
                                            onClick={() => setValues((old) => ({ ...old, [s.enrollment]: value }))}
                                            className={`py-2 rounded-xl text-sm ${on ? `${className} font-bold` : 'bg-gray-100 text-gray-600'}`}>{label}</button>
                                    );
                                })}
                            </div>
                        </li>
                    ))}
                </ul>
                <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-white border-t border-gray-200 flex flex-wrap items-center gap-3">
                    {editing && (
                        <button data-write type="button" disabled={busy || !changed.length}
                            onClick={() => save(changed.map((s) => ({ enrollment: s.enrollment, status: values[s.enrollment] })), 'حُفظ الحضور.')}
                            className="px-5 py-2.5 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">{busy ? 'جارٍ الحفظ…' : 'حفظ الحضور'}</button>
                    )}
                    {(editing || recorded.length > 0) && (
                        <span className="text-sm text-gray-700">{STATUSES.map(({ value, label }) => `${label} ${students.filter((s) => values[s.enrollment] === value).length}`).join(' · ')}</span>
                    )}
                    <p role="status" className={`w-full text-sm empty:hidden ${message?.error ? 'text-red-600' : 'text-green-700'}`}>{message?.text}</p>
                </div>
                {editing && recorded.length > 0 && (
                    <button data-write type="button" onClick={() => setClearing(true)} disabled={busy} className="mt-2 py-2 text-sm text-red-700 underline">إلغاء تسجيل هذا اليوم</button>
                )}
            </section>
        </div>
    );
}
