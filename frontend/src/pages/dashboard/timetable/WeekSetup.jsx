import { useState } from 'react';
import api from '../../../api';
import { errorText, smallInputClass } from '../../../lib/format';
import { WEEK_DAYS } from '../../../lib/timetable';

/** The school's days and the number of lessons in a day. */
export default function WeekSetup({ week, onSaved }) {
    const [days, setDays] = useState(week.days);
    const [periods, setPeriods] = useState(week.periods);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const save = async (e) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            await api.saveSchoolWeek(days, Number(periods));
            onSaved();
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
        } finally {
            setSaving(false);
        }
    };
    return (
        <details className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:px-6 print:hidden">
            <summary className="cursor-pointer font-bold text-gray-800">أيام الدراسة وعدد الحصص</summary>
            <form onSubmit={save} className="mt-3 flex flex-wrap items-end gap-4 text-sm">
                <fieldset className="flex flex-wrap gap-3">
                    <legend className="mb-1 text-gray-600">أيام الدراسة</legend>
                    {WEEK_DAYS.map(([day, name]) => (
                        <label key={day} className="flex items-center gap-1.5 text-gray-800">
                            <input type="checkbox" checked={days.includes(day)} onChange={(e) => setDays(e.target.checked ? [...days, day] : days.filter((d) => d !== day))} /> {name}
                        </label>
                    ))}
                </fieldset>
                <label className="text-gray-600">حصص اليوم
                    <select value={periods} onChange={(e) => setPeriods(e.target.value)} className={smallInputClass}>
                        {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                    </select>
                </label>
                <button data-write type="submit" disabled={saving} className="rounded-xl bg-gray-100 px-4 py-2 font-medium text-gray-700 disabled:opacity-50">حفظ</button>
                {error && <p role="alert" className="w-full text-red-700">{error}</p>}
            </form>
        </details>
    );
}
