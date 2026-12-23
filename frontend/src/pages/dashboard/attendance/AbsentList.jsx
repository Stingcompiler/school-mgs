import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Phone } from 'lucide-react';
import api from '../../../api';
import { SecondGuardianLine } from '../../../components/students/SecondGuardian';
import { useAuth } from '../../../context/AuthContext';
import { CONTACTS, STATUS_LABELS, absenceMessageLink, days } from '../../../lib/attendance';
import { errorText, smallInputClass } from '../../../lib/format';

function FollowUp({ row, onDone, onCancel }) {
    const [contact, setContact] = useState(row.contact);
    const [note, setNote] = useState(row.note);
    const [excused, setExcused] = useState(row.status === 'excused');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await api.followUpAbsence(row.id, { contact, note: note.trim(), status: excused ? 'excused' : 'absent' });
            await onDone();
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ'));
            setBusy(false);
        }
    };
    return (
        <form data-write onSubmit={submit} className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="text-gray-600">نتيجة الاتصال
                <select autoFocus required value={contact} onChange={(e) => setContact(e.target.value)} className={smallInputClass}>
                    <option value="">اختر…</option>
                    {Object.entries(CONTACTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </label>
            <label className="text-gray-600">السبب أو الملاحظة
                <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} className={smallInputClass} />
            </label>
            <label className="flex items-center gap-2 text-gray-700">
                <input type="checkbox" checked={excused} onChange={(e) => setExcused(e.target.checked)} className="w-4 h-4" /> غياب بعذر
            </label>
            <div className="flex gap-2 sm:justify-end">
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">حفظ</button>
                <button type="button" onClick={onCancel} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700">إلغاء</button>
            </div>
            {error && <p role="alert" className="text-red-600 sm:col-span-2">{error}</p>}
        </form>
    );
}

/** The day's absent students: who to call, and what the family said. */
export default function AbsentList({ rows, date, reload }) {
    const { schoolName } = useAuth();
    const [open, setOpen] = useState(null);
    const [waitingOnly, setWaitingOnly] = useState(false);
    const waiting = rows.filter((r) => !r.contact);
    const shown = waitingOnly ? waiting : rows;
    const tab = (on, label) => (
        <button type="button" aria-pressed={waitingOnly === on} onClick={() => setWaitingOnly(on)}
            className={`px-3 py-1.5 rounded-xl text-sm font-medium ${waitingOnly === on ? 'bg-primary-100 text-primary-700' : 'bg-gray-100 text-gray-700'}`}>{label}</button>
    );
    const action = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200';
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6">
            <h2 className="font-bold text-gray-800">الغائبون</h2>
            {rows.length === 0 ? <p className="mt-2 text-sm text-gray-600">لا غائب في الفصول التي سُجّل حضورها.</p> : (
                <>
                    <div className="mt-3 flex flex-wrap gap-2">{tab(false, `الكل (${rows.length})`)}{tab(true, `لم يُتصل بأسرهم (${waiting.length})`)}</div>
                    {shown.length === 0 && <p className="mt-3 text-sm text-gray-600">سُجّل اتصال بأسر كل الغائبين.</p>}
                    <ul className="mt-2 divide-y divide-gray-100 text-sm">
                        {shown.map((r) => {
                            const message = absenceMessageLink(r, date, schoolName);
                            return (
                                <li key={r.id} className="py-3">
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0 text-gray-600">
                                            <Link to={`/dashboard/students/${r.student}`} className="font-bold text-gray-800 hover:text-primary-700">{r.name}</Link>
                                            <p>{r.class_name} · {STATUS_LABELS[r.status]}</p>
                                            <p className={r.in_a_row > 2 ? 'text-red-700' : ''}>
                                                {r.in_a_row > 1 && `متواصل منذ ${days(r.in_a_row)} · `}غيابه هذا العام: {days(r.total)}
                                            </p>
                                            <p>ولي الأمر: {r.parent_name} <bdi>{r.parent_phone}</bdi></p>
                                            <SecondGuardianLine of={r} message={absenceMessageLink({ ...r, parent_phone: r.parent2_phone }, date, schoolName)} />
                                            {(r.contact || r.note) && (
                                                <p className="text-gray-800">{[CONTACTS[r.contact], r.note].filter(Boolean).join(': ')}
                                                    {r.contacted_by && <span className="text-gray-600"> (سجّلها <bdi>{r.contacted_by}</bdi>)</span>}</p>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {r.parent_phone && <a href={`tel:${r.parent_phone}`} aria-label={`اتصال بولي أمر ${r.name}`} className={action}><Phone className="w-4 h-4" aria-hidden /> اتصال</a>}
                                            {message && <a href={message} target="_blank" rel="noopener noreferrer" aria-label={`واتساب لولي أمر ${r.name}`} className={action}><MessageCircle className="w-4 h-4" aria-hidden /> واتساب</a>}
                                            {open !== r.id && <button data-write type="button" onClick={() => setOpen(r.id)} aria-label={`تسجيل نتيجة الاتصال بأسرة ${r.name}`} className={action}>{r.contact ? 'تعديل النتيجة' : 'نتيجة الاتصال'}</button>}
                                        </div>
                                    </div>
                                    {open === r.id && <FollowUp row={r} onCancel={() => setOpen(null)} onDone={async () => { await reload(); setOpen(null); }} />}
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </section>
    );
}
