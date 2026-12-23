/** Certificate exam candidates of one grade: missing papers, registration with the authority, seat numbers. */
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import api from '../../api';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ExportButton from '../../components/common/ExportButton';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { SPEC_LABELS, STUDENTS, countOf, errorText, formatDate, khartoumToday, smallInputClass } from '../../lib/format';

const LABELS = { id_number: 'رقم الوثيقة', birth_date: 'تاريخ الميلاد', gender: 'النوع', specialization: 'التخصص' };
const GENDERS = { m: 'ذكر', f: 'أنثى' };
const isRegistered = (s) => Boolean(s.registered_on || s.seat_number);
const VIEWS = [
    ['', 'الكل', () => true],
    ['missing', 'بيانات ناقصة', (s) => s.missing.length > 0],
    ['unregistered', 'لم يُسجّلوا', (s) => !isRegistered(s)],
    ['seatless', 'بلا رقم جلوس', (s) => isRegistered(s) && !s.seat_number],
];

function PrintList({ data, students, schoolName }) {
    const cell = 'border border-gray-400 px-1.5 py-1.5 text-right';
    const tracks = data.grade.has_specialization;
    return (
        <div className="hidden print:block">
            <h1 className="text-xl font-bold text-center">{schoolName}</h1>
            <p className="text-center mb-4">مرشحو الشهادة: {data.grade.name}، <bdi>{data.year}</bdi></p>
            <table className="w-full text-xs border-collapse">
                <thead><tr>{['م', 'الاسم', 'النوع', 'تاريخ الميلاد', 'رقم الوثيقة ونوعها', ...(tracks ? ['التخصص'] : []), 'رقم الجلوس', 'المركز'].map((h) => <th key={h} className={cell}>{h}</th>)}</tr></thead>
                <tbody>
                    {students.map((s, n) => (
                        <tr key={s.enrollment} className="break-inside-avoid">
                            <td className={cell}>{n + 1}</td>
                            <td className={cell}>{s.name}</td>
                            <td className={cell}>{GENDERS[s.gender]}</td>
                            <td className={cell}>{s.birth_date && formatDate(s.birth_date)}</td>
                            <td className={cell}>{s.id_number && <><bdi>{s.id_number}</bdi> ({s.id_document})</>}</td>
                            {tracks && <td className={cell}>{s.track !== 'Gen' && SPEC_LABELS[s.track]}</td>}
                            <td className={cell}><bdi>{s.seat_number}</bdi></td>
                            <td className={cell}>{s.center}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function Row({ student: s, picked, onPick, seat, onSeat, readOnly, canEdit }) {
    return (
        <li className="py-3 flex flex-wrap items-start gap-3 text-sm">
            {!readOnly && <input type="checkbox" aria-label={`تحديد ${s.name}`} checked={picked} onChange={onPick} className="mt-1 w-4 h-4 shrink-0" />}
            <div className="flex-1 min-w-0 basis-48 text-gray-600">
                <Link to={`/dashboard/students/${s.student}`} className="font-bold text-gray-800 hover:text-primary-600">{s.name}</Link>
                <p><bdi>{s.code}</bdi>{s.section && ` · فصل ${s.section}`}{s.track && s.track !== 'Gen' && ` · ${SPEC_LABELS[s.track]}`}{s.id_number && <> · {s.id_document} <bdi>{s.id_number}</bdi></>}</p>
                {s.missing.length > 0 && (
                    <p className="text-amber-900">ينقصه: {s.missing.map((k) => LABELS[k]).join('، ')}
                        {canEdit && <>. <Link data-write to={`/dashboard/students/${s.student}/edit`} className="font-bold underline">إكمال</Link></>}</p>
                )}
                {s.transferred && <p className="text-gray-700">حُوّل لمدرسة أخرى بعد تسجيله هنا. راجع إدارة الامتحانات: باسم أي مدرسة يجلس؟</p>}
                {s.short_name && <p className="text-amber-900">الاسم أقل من أربعة أجزاء. طابقه مع الوثيقة.</p>}
                <p className={isRegistered(s) ? 'text-green-700' : ''}>
                    {s.registered_on ? <>سُجّل في <bdi>{formatDate(s.registered_on)}</bdi></> : s.seat_number ? 'مسجل' : 'لم يُسجّل بعد'}{s.center && ` · المركز: ${s.center}`}
                </p>
            </div>
            <label className="w-36 text-gray-600">رقم الجلوس
                <input value={seat} onChange={(e) => onSeat(e.target.value)} disabled={readOnly} maxLength={30} dir="ltr" inputMode="numeric"
                    aria-label={`رقم جلوس ${s.name}`} className={smallInputClass} />
            </label>
        </li>
    );
}

export default function Certificates() {
    const { schoolName, readOnly, hasRole } = useAuth();
    const [params, setParams] = useSearchParams();
    const gradeId = params.get('grade') || '';
    const [grades, setGrades] = useState(null);
    const [years, setYears] = useState([]);
    const [year, setYear] = useState(''); // '' = the current year
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [message, setMessage] = useState(null);
    const [busy, setBusy] = useState(false);
    const [view, setView] = useState('');
    const [picked, setPicked] = useState(new Set());
    const [seats, setSeats] = useState({}); // typed and not saved yet, by enrollment
    const [date, setDate] = useState(khartoumToday);
    const [center, setCenter] = useState('');
    const [removing, setRemoving] = useState(false);
    const [leaving, setLeaving] = useState(null); // the grade or year chosen while numbers are unsaved
    const request = useRef(0);

    const loadLists = () => {
        setFailed('');
        Promise.all([api.getGradeLevels(true), api.getAcademicYears()]).then(([g, y]) => {
            setGrades(g);
            setYears(y);
            // The certificate is the last grade's in most schools; the others are one choice away.
            if (!gradeId && g.length) setParams({ grade: String(g[g.length - 1].id) }, { replace: true });
        }).catch((err) => setFailed(errorText(err, 'تعذر تحميل الصفوف')));
    };
    useEffect(loadLists, []);

    const load = async () => {
        if (!gradeId) return;
        const id = ++request.current;
        try {
            const next = await api.getCertificates(gradeId, year);
            if (request.current === id) { setData(next); setFailed(''); }
        } catch (err) {
            if (request.current === id) setFailed(errorText(err, 'تعذر تحميل قائمة المرشحين'));
        }
    };
    useEffect(() => {
        setData(null);
        setView('');
        setPicked(new Set());
        setSeats({});
        setMessage(null);
        load();
    }, [gradeId, year]);

    const students = data?.students || [];
    const changed = students.filter((s) => seats[s.enrollment] !== undefined && seats[s.enrollment].trim() !== s.seat_number);
    const unsaved = changed.length > 0;
    useEffect(() => {
        if (!unsaved) return undefined;
        const warn = (e) => e.preventDefault();
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [unsaved]);

    if (failed) return <LoadError message={failed} onRetry={() => { loadLists(); load(); }} />;

    const save = async (rows, success) => {
        setBusy(true);
        setMessage(null);
        try {
            await api.saveCertificates(rows);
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
    const shown = students.filter(VIEWS.find(([key]) => key === view)[2]);
    const chosen = shown.filter((s) => picked.has(s.enrollment));
    const forChosen = async (values, success) => {
        if (await save(chosen.map((s) => ({ enrollment: s.enrollment, ...values })), success)) setPicked(new Set());
    };
    const saveSeats = async () => {
        if (await save(changed.map((s) => ({ enrollment: s.enrollment, seat_number: seats[s.enrollment] })),
            `حُفظت أرقام الجلوس: ${changed.length}.`)) setSeats({});
    };
    const unregister = async () => {
        await forChosen({ registered_on: null, seat_number: '', center: '' }, `أُلغي تسجيل: ${countOf(chosen.length, STUDENTS)}.`);
        setSeats((old) => Object.fromEntries(Object.entries(old).filter(([id]) => !picked.has(Number(id)))));
        setRemoving(false);
    };
    const move = (go) => (unsaved ? setLeaving(() => go) : go());
    const toggle = (id) => setPicked((old) => {
        const next = new Set(old);
        if (!next.delete(id)) next.add(id);
        return next;
    });
    const allPicked = shown.length > 0 && chosen.length === shown.length;
    const incomplete = chosen.filter((s) => s.missing.length).length;
    const action = 'px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50';

    return (
        <div className="space-y-6">
            <ConfirmDialog isOpen={removing} onClose={() => setRemoving(false)} onConfirm={unregister} busy={busy} isDestructive
                title="إلغاء تسجيل المحددين؟" confirmLabel="إلغاء التسجيل"
                message={`يُمسح تاريخ التسجيل ورقم الجلوس والمركز المحفوظة هنا لعدد: ${countOf(chosen.length, STUDENTS)}. لا يغيّر ذلك تسجيلهم لدى الجهة المنظمة للامتحان.`} />
            <ConfirmDialog isOpen={!!leaving} onClose={() => setLeaving(null)} onConfirm={() => { leaving(); setLeaving(null); }} isDestructive
                title="أرقام جلوس لم تُحفظ" confirmLabel="المتابعة دون حفظ" message={`كتبت أرقاماً لم تُحفظ بعد (${changed.length}). إن تابعت ضاعت.`} />

            <div className="flex items-start gap-3 print:hidden">
                <Link to="/dashboard/students" aria-label="العودة إلى قائمة الطلاب" className="p-2 rounded-lg hover:bg-gray-100">
                    <ArrowRight className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">مرشحو الشهادات</h1>
                    <p className="text-gray-600">
                        تابع طلاب صف الشهادة: ما ينقص بياناتهم، ومن سجّلته المدرسة لدى الجهة المنظمة للامتحان، وأرقام الجلوس بعد وصولها. يظهر التسجيل ورقم الجلوس لولي الأمر في البوابة.
                    </p>
                </div>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
                    <label className="text-sm text-gray-600">الصف
                        <select value={gradeId} onChange={(e) => { const grade = e.target.value; move(() => setParams({ grade }, { replace: true })); }} className={smallInputClass}>
                            {(grades || []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                        </select>
                    </label>
                    <label className="text-sm text-gray-600">العام الدراسي
                        <select value={year} onChange={(e) => { const next = e.target.value; move(() => setYear(next)); }} className={smallInputClass}>
                            <option value="">العام الحالي</option>
                            {years.filter((y) => !y.is_current).map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                        </select>
                    </label>
                </div>
                {!data ? (
                    <p role="status" className="mt-4 text-gray-600">{grades?.length === 0 ? 'لا توجد صفوف. أضفها من الإعدادات.' : 'جارٍ التحميل…'}</p>
                ) : students.length === 0 ? (
                    <p className="mt-4 text-gray-600">لا يوجد طلاب مقيدون في {data.grade.name} للعام <bdi>{data.year}</bdi>.</p>
                ) : (
                    <>
                        <div className="mt-4 flex flex-wrap gap-2">
                            {VIEWS.map(([key, label, test]) => (
                                <button key={key} type="button" aria-pressed={view === key} onClick={() => { setView(key); setPicked(new Set()); }}
                                    className={`px-3 py-1.5 rounded-xl text-sm font-medium ${view === key ? 'bg-primary-100 text-primary-700' : 'bg-gray-100 text-gray-700'}`}>
                                    {label} ({students.filter(test).length})
                                </button>
                            ))}
                        </div>
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => window.print()} disabled={!shown.length} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium disabled:opacity-50">
                                <Printer className="w-4 h-4" aria-hidden /> طباعة القائمة
                            </button>
                            <ExportButton load={() => api.download('/certificates/', { grade: gradeId, ...(year && { year }) })} disabled={unsaved}
                                title={unsaved ? 'احفظ أرقام الجلوس أولاً' : undefined} />
                        </div>
                        <p className="mt-2 text-sm text-gray-600">القائمة للمراجعة والنقل منها، وليست نموذج الوزارة.</p>
                    </>
                )}
            </div>

            {students.length > 0 && (
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
                    {!readOnly && shown.length > 0 && (
                        <div className="pb-3 border-b border-gray-100 space-y-3">
                            <label className="flex items-center gap-2 text-sm text-gray-700">
                                <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(shown.map((s) => s.enrollment)))} className="w-4 h-4" />
                                {chosen.length ? `المحددون: ${chosen.length}` : 'تحديد الكل'}
                            </label>
                            {chosen.length > 0 && (
                                <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                                    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); forChosen({ registered_on: date }, `سُجّل: ${countOf(chosen.length, STUDENTS)}.`); }}>
                                        <label className="text-sm text-gray-600">تاريخ التسجيل
                                            <input type="date" required max={khartoumToday()} value={date} onChange={(e) => setDate(e.target.value)} className={smallInputClass} />
                                        </label>
                                        <button type="submit" disabled={busy} className={action}>سُجّلوا للامتحان</button>
                                    </form>
                                    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); forChosen({ center: center.trim() }, 'حُفظ مركز الامتحان.'); }}>
                                        <label className="text-sm text-gray-600">مركز الامتحان
                                            <input required maxLength={150} value={center} onChange={(e) => setCenter(e.target.value)} className={smallInputClass} />
                                        </label>
                                        <button type="submit" disabled={busy} className={action}>حفظ المركز</button>
                                    </form>
                                    {chosen.some((s) => isRegistered(s) || s.center) && (
                                        <button type="button" disabled={busy} onClick={() => setRemoving(true)} className="px-4 py-2 rounded-xl bg-red-50 text-red-700 text-sm font-medium">إلغاء التسجيل</button>
                                    )}
                                </div>
                            )}
                            {incomplete > 0 && <p className="text-sm text-amber-900">بين المحددين من تنقص بياناته: {incomplete}. راجعهم قبل إرسال القائمة.</p>}
                        </div>
                    )}
                    <p role="status" className={`mt-2 text-sm ${message?.error ? 'text-red-600' : 'text-green-700'}`}>{message?.error && unsaved ? '' : message?.text}</p>
                    {shown.length === 0 ? <p className="text-sm text-gray-600">لا أحد في هذه القائمة.</p> : (
                        <ul className="divide-y divide-gray-100">
                            {shown.map((s) => (
                                <Row key={s.enrollment} student={s} readOnly={readOnly} canEdit={hasRole('admin', 'registrar')}
                                    picked={picked.has(s.enrollment)} onPick={() => toggle(s.enrollment)}
                                    seat={seats[s.enrollment] ?? s.seat_number} onSeat={(value) => setSeats((old) => ({ ...old, [s.enrollment]: value }))} />
                            ))}
                        </ul>
                    )}
                    {unsaved && (
                        <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-white border-t border-gray-200 flex flex-wrap items-center gap-3">
                            <button data-write type="button" onClick={saveSeats} disabled={busy} className={action}>{busy ? 'جارٍ الحفظ…' : `حفظ أرقام الجلوس (${changed.length})`}</button>
                            {message?.error && <p role="alert" className="text-sm text-red-600">{message.text}</p>}
                        </div>
                    )}
                </div>
            )}
            {data && <PrintList data={data} students={shown} schoolName={schoolName} />}
        </div>
    );
}
