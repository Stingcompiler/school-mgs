/** Correct a year's name and dates: the first year of a new school comes with dates the system guessed. */
import { useState } from 'react';
import api from '../../../api';
import { errorText, smallInputClass } from '../../../lib/format';
import { Button } from './ui';

export default function YearDates({ year, notify, onSaved, onCancel }) {
    const [form, setForm] = useState({ name: year.name, start_date: year.start_date, end_date: year.end_date });
    const [busy, setBusy] = useState(false);
    const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

    const save = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
            await api.updateAcademicYear(year.id, form);
            notify('success', 'حُفظت تواريخ العام الدراسي');
            onSaved();
        } catch (err) {
            notify('error', errorText(err, 'تعذر حفظ التواريخ'));
            setBusy(false);
        }
    };

    return (
        <form onSubmit={save} aria-label={`تعديل العام ${year.name}`} className="w-full grid grid-cols-1 sm:grid-cols-3 gap-3 items-end rounded-xl bg-gray-50 p-4">
            <label className="text-sm text-gray-600">البداية
                <input type="date" required value={form.start_date} onChange={set('start_date')} className={smallInputClass} />
            </label>
            <label className="text-sm text-gray-600">النهاية
                <input type="date" required min={form.start_date} value={form.end_date} onChange={set('end_date')} className={smallInputClass} />
            </label>
            <label className="text-sm text-gray-600">الاسم
                <input required maxLength={20} value={form.name} onChange={set('name')} className={smallInputClass} />
            </label>
            <div className="flex gap-2 sm:col-span-3">
                <Button type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</Button>
                <Button type="button" variant="light" onClick={onCancel}>إلغاء</Button>
            </div>
        </form>
    );
}
