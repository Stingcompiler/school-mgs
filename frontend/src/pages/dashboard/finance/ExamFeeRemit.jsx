import { useRef, useState } from 'react';
import api from '../../../api';
import { newKey } from '../../../lib/attempt';
import { PAYMENT_METHODS, errorText, formatMoney, khartoumToday, parseNumber, smallInputClass } from '../../../lib/format';
import { CARD } from './card';

const EMPTY = { amount: '', receipt_number: '', reference: '', note: '' };

/** Record exam fees handed on to the authority. */
export default function ExamFeeRemit({ yearId, grades, figures, onDone }) {
    const [form, setForm] = useState({ ...EMPTY, grade_level: '', paid_to: '', method: 'cash', paid_on: khartoumToday() });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const attempt = useRef(newKey());
    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const held = Number(figures.find((g) => String(g.grade) === form.grade_level)?.held || 0);
    const amount = parseNumber(form.amount);
    const own = amount > 0 ? amount - Math.max(held, 0) : 0;

    const submit = async (e) => {
        e.preventDefault();
        if (!(amount > 0)) { setError('اكتب المبلغ بالأرقام.'); return; }
        setBusy(true);
        setError('');
        try {
            await api.remitExamFees({ ...form, year: yearId, amount, attempt: attempt.current });
            attempt.current = newKey();
            setForm((f) => ({ ...f, ...EMPTY }));
            await onDone(`سُجّل توريد ${formatMoney(amount)} ج.س.`);
        } catch (err) {
            // Refused, so nothing was recorded; after a lost reply the key stays for the retry.
            if (err.status >= 400 && err.status < 500) attempt.current = newKey();
            setError(errorText(err, 'تعذر تسجيل التوريد'));
        } finally {
            setBusy(false);
        }
    };

    const field = (key, label, props = {}) => (
        <label className="text-sm text-gray-600">{label}
            <input value={form[key]} onChange={set(key)} className={`${smallInputClass} placeholder:text-gray-600`} {...props} />
        </label>
    );
    return (
        <section className={CARD}>
            <h2 className="font-bold text-gray-800">تسجيل توريد للجهة المنظمة</h2>
            <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-gray-600">عن طلاب
                    <select required value={form.grade_level} onChange={set('grade_level')} className={smallInputClass}>
                        <option value="">اختر الصف</option>
                        {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                </label>
                {field('amount', 'المبلغ (ج.س)', { required: true, inputMode: 'decimal', dir: 'ltr' })}
                {form.grade_level && (
                    <p className="text-sm text-gray-600 sm:col-span-2">
                        لدى المدرسة من رسوم هذا الصف {formatMoney(Math.max(held, 0))} ج.س.
                        {own > 0 && <span className="text-amber-900"> المبلغ أكبر منه بـ {formatMoney(own)}، فيُسجَّل الفرق مدفوعاً من مال المدرسة حتى يسدد بقية الطلاب.</span>}
                    </p>
                )}
                {field('paid_to', 'الجهة التي استلمت', { required: true, maxLength: 150, placeholder: 'مثلاً: إدارة الامتحانات بالمحلية' })}
                {field('receipt_number', 'رقم إيصال الجهة', { maxLength: 60, dir: 'ltr' })}
                <label className="text-sm text-gray-600">طريقة الدفع
                    <select value={form.method} onChange={set('method')} className={smallInputClass}>
                        {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                </label>
                {form.method !== 'cash' && field('reference', 'رقم العملية', { required: true, maxLength: 100, dir: 'ltr' })}
                {field('paid_on', 'تاريخ التوريد', { type: 'date', required: true, max: khartoumToday() })}
                {field('note', 'ملاحظة', { maxLength: 300 })}
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                    <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">{busy ? 'جارٍ الحفظ…' : 'تسجيل التوريد'}</button>
                    {error && <span role="alert" className="text-sm text-red-600">{error}</span>}
                </div>
            </form>
        </section>
    );
}
