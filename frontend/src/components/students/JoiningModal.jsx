import { useEffect, useRef, useState } from 'react';
import api from '../../api';
import { errorText, formatDate, formatMoney, inputClass, khartoumToday, parseNumber } from '../../lib/format';
import { ErrorBox, Modal } from './EnrollmentModals';

/** Record or correct when a student joined; shows what each charge becomes before anything is saved. */
export default function JoiningModal({ enrollment, onClose, onDone }) {
    const [late, setLate] = useState(Boolean(enrollment.joined_on));
    const [date, setDate] = useState(enrollment.joined_on || khartoumToday());
    const [months, setMonths] = useState(enrollment.joined_on ? String(enrollment.fee_months || '') : ''); // '' = as the preview counts
    const [whole, setWhole] = useState(Boolean(enrollment.joined_on && !enrollment.fee_months));
    const [shown, setShown] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const latest = useRef(0);

    const payload = () => ({
        joined_on: late ? date : null,
        ...(late && (whole ? { months: null } : months && { months: parseNumber(months) })),
    });

    useEffect(() => {
        const request = ++latest.current;
        setShown(null);
        setError('');
        if (late && !date) return undefined;
        // Wait for the typing to stop; a late reply never replaces a newer one.
        const timer = setTimeout(() => {
            api.setJoining(enrollment.id, { ...payload(), preview: true })
                .then((r) => request === latest.current && setShown(r))
                .catch((err) => request === latest.current && setError(errorText(err, 'تعذر حساب الرسوم')));
        }, 300);
        return () => clearTimeout(timer);
    }, [late, date, months, whole]);

    const save = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await api.setJoining(enrollment.id, payload());
            onDone(late ? 'حُفظ تاريخ الالتحاق وحُسبت الرسوم' : 'أُزيل تاريخ الالتحاق وعادت الرسوم كاملة');
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ'));
            setBusy(false);
        }
    };

    const changed = (shown?.charges || []).filter((c) => Number(c.before.net) !== Number(c.after.net) || c.before.due_date !== c.after.due_date);
    return (
        <Modal title="تاريخ الالتحاق" subtitle={`${enrollment.academic_year_name} — ${enrollment.grade_level_name}`} onClose={onClose}>
            <form onSubmit={save} className="space-y-4">
                <label className="flex items-center gap-2 text-gray-700 font-medium">
                    <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} /> التحق بعد بداية العام
                </label>
                {late && (
                    <>
                        <label className="block text-gray-700 font-medium">تاريخ الالتحاق
                            <input type="date" required value={date} onChange={(e) => { setDate(e.target.value); setMonths(''); }} className={`${inputClass} mt-2`} />
                        </label>
                        <fieldset>
                            <legend className="text-gray-700 font-medium">الرسوم الدراسية</legend>
                            <label className="mt-2 flex items-center gap-2 text-gray-700"><input type="radio" name="terms" checked={whole} onChange={() => setWhole(true)} /> للعام كاملاً</label>
                            <label className="mt-2 flex items-center gap-2 text-gray-700"><input type="radio" name="terms" checked={!whole} onChange={() => setWhole(false)} /> عن جزء من العام</label>
                        </fieldset>
                        {!whole && (
                            <label className="block text-gray-700 font-medium">عدد الأشهر{shown && ` من ${shown.year_months}`}
                                <input inputMode="numeric" dir="ltr" value={months} placeholder={shown ? String(shown.months) : ''} onChange={(e) => setMonths(e.target.value)} className={`${inputClass} mt-2 placeholder:text-gray-600`} />
                                <span className="mt-1 block text-sm font-normal text-gray-600">يُحسب من التاريخ، ومعه شهر الالتحاق. اكتب غيره إن اتفقت مع الأسرة على عدد آخر.</span>
                            </label>
                        )}
                    </>
                )}
                {shown && (
                    <div className="text-sm text-gray-700" aria-live="polite">
                        {changed.length === 0 ? <p className="pb-2">لا يتغير شيء في الرسوم.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {changed.map((c) => (
                                    <li key={c.id} className="py-2">
                                        <span className="font-medium text-gray-800">{c.description}</span>
                                        {Number(c.before.net) !== Number(c.after.net) && <span className="block">كان {formatMoney(c.before.net)}، ويصبح <b>{formatMoney(c.after.net)}</b> ج.س</span>}
                                        {c.before.due_date !== c.after.due_date && <span className="block">يستحق في <bdi>{formatDate(c.after.due_date)}</bdi> بدل <bdi>{formatDate(c.before.due_date)}</bdi></span>}
                                    </li>
                                ))}
                            </ul>
                        )}
                        <p className="pt-2 border-t border-gray-200 font-bold text-gray-800">مجموع رسوم العام: {formatMoney(shown.after)} ج.س{Number(shown.before) !== Number(shown.after) && <span className="font-normal text-gray-600"> بدل {formatMoney(shown.before)}</span>}</p>
                    </div>
                )}
                <ErrorBox error={error} />
                <button type="submit" disabled={busy || !shown} className="w-full py-3 rounded-xl bg-primary-700 text-white font-bold disabled:opacity-50">{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
            </form>
        </Modal>
    );
}
