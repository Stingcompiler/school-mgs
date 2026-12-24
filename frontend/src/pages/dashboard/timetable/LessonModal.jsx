import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import { ErrorBox, Modal } from '../../../components/students/EnrollmentModals';
import { errorText, inputClass } from '../../../lib/format';
import { DAY_NAMES, classQuery } from '../../../lib/timetable';

/** One box of a class's week: its subject and teacher. */
export default function LessonModal({ data, box, of, className, onClose, onSaved }) {
    const [subject, setSubject] = useState(box.lesson ? String(box.lesson.subject) : '');
    const [teacher, setTeacher] = useState(box.lesson?.teacher ? String(box.lesson.teacher) : '');
    const [joined, setJoined] = useState(false);
    const [busyElsewhere, setBusyElsewhere] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const assigned = data.subjects.find((s) => String(s.id) === subject)?.teachers || [];
    const first = data.teachers.filter((t) => assigned.includes(t.id));
    const others = data.teachers.filter((t) => !assigned.includes(t.id));
    const clear = () => { setBusyElsewhere(false); setJoined(false); setError(''); };
    const pickSubject = (value) => {
        setSubject(value);
        clear();
        const own = data.subjects.find((s) => String(s.id) === value)?.teachers || [];
        setTeacher(own.length === 1 ? String(own[0]) : '');
    };
    const save = async (empty) => {
        setSaving(true);
        setError('');
        try {
            await api.saveLesson({
                ...classQuery(of), day: box.day, period: box.period,
                subject: empty ? null : Number(subject), teacher: empty || !teacher ? null : Number(teacher), joined,
            });
            onSaved();
        } catch (err) {
            setBusyElsewhere(!!err.data?.busy);
            setError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
            setSaving(false);
        }
    };
    return (
        <Modal title={`${DAY_NAMES[box.day]}، الحصة ${box.period}`} subtitle={className} onClose={onClose}>
            <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-4">
                {data.subjects.length === 0 ? (
                    <p className="text-sm text-gray-700">لا توجد مواد لهذا الصف. <Link to="/dashboard/exams?tab=curriculum" className="font-bold text-primary-700 underline">أضف مواده</Link> أولاً.</p>
                ) : (
                    <>
                        <label className="block font-medium text-gray-700">المادة
                            <select required value={subject} onChange={(e) => pickSubject(e.target.value)} className={`${inputClass} mt-1`}>
                                <option value="">اختر المادة</option>
                                {data.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </label>
                        <label className="block font-medium text-gray-700">المعلم
                            <select value={teacher} onChange={(e) => { setTeacher(e.target.value); clear(); }} className={`${inputClass} mt-1`}>
                                <option value="">بلا معلم بعد</option>
                                {first.length > 0 && <optgroup label="المكلّفون بالمادة">{first.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
                                {others.length > 0 && <optgroup label="بقية المعلمين">{others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
                            </select>
                        </label>
                        <ErrorBox error={error} />
                        {busyElsewhere && (
                            <label className="flex items-start gap-2 text-sm text-gray-700">
                                <input type="checkbox" className="mt-1" checked={joined} onChange={(e) => setJoined(e.target.checked)} />
                                الفصلان يدرسان معاً في هذه الحصة
                            </label>
                        )}
                        <div className="flex gap-2">
                            <button type="submit" disabled={saving || !subject} className="flex-1 rounded-xl bg-primary-700 py-3 font-bold text-white disabled:opacity-50">{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
                            {box.lesson && <button type="button" disabled={saving} onClick={() => save(true)} className="rounded-xl bg-gray-100 px-4 py-3 font-medium text-gray-700">إفراغ</button>}
                        </div>
                    </>
                )}
            </form>
        </Modal>
    );
}
