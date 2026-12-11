import { useState } from 'react';
import { smallInputClass } from '../../../lib/format';

/**
 * Extend a subscription by days: days and reason in one form, sent only by
 * its button, so cancelling at any point sends nothing.
 */
export default function ExtendForm({ busy, onExtend }) {
    const [open, setOpen] = useState(false);
    const [days, setDays] = useState('7');
    const [reason, setReason] = useState('');

    if (!open) {
        return (
            <button type="button" disabled={busy} onClick={() => setOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-700 text-sm">تمديد بالأيام</button>
        );
    }

    const close = () => { setOpen(false); setDays('7'); setReason(''); };
    const submit = async (e) => {
        e.preventDefault();
        if (await onExtend(Number(days), reason.trim())) close();
    };

    return (
        <form onSubmit={submit} className="w-full space-y-2 rounded-xl bg-gray-50 p-3 ring-1 ring-gray-200">
            <label className="block text-sm text-gray-700">
                عدد الأيام (1 إلى 365)
                <input type="number" min="1" max="365" required value={days} onChange={(e) => setDays(e.target.value)}
                    className={`${smallInputClass} mt-1`} />
            </label>
            <label className="block text-sm text-gray-700">
                السبب (اختياري، يُحفظ في السجل)
                <input value={reason} onChange={(e) => setReason(e.target.value)}
                    placeholder="مثلاً: فترة تجريبية أطول" className={`${smallInputClass} mt-1`} />
            </label>
            <div className="flex gap-2">
                <button type="submit" disabled={busy}
                    className="px-4 py-1.5 rounded-xl bg-primary-600 text-white text-sm font-bold disabled:opacity-50">تمديد</button>
                <button type="button" onClick={close} className="px-4 py-1.5 rounded-xl bg-white text-gray-700 text-sm ring-1 ring-gray-200">إلغاء</button>
            </div>
        </form>
    );
}
