import { useEffect, useState } from 'react';
import api from '../../../api';
import { errorText, formatMoney, khartoumToday, monthLabel, smallInputClass } from '../../../lib/format';

const names = (list) => `${list.slice(0, 5).join('، ')}${list.length > 5 ? ` وغيرهم ${list.length - 5}` : ''}`;

/** Every month between two dates, as «2026-10». */
function monthsOf(start, end) {
    const months = [];
    for (let [y, m] = start.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= end.slice(0, 7);) {
        months.push(`${y}-${String(m).padStart(2, '0')}`);
        if (m === 12) { y += 1; m = 1; } else m += 1;
    }
    return months;
}

/** Issue one month's transport charge for every rider who has none yet. */
export default function MonthCharge({ year, version }) {
    const months = monthsOf(year.start, year.end);
    const [month, setMonth] = useState(months.includes(khartoumToday().slice(0, 7)) ? khartoumToday().slice(0, 7) : months[0]);
    const [due, setDue] = useState('');
    const [plan, setPlan] = useState(null);
    const [done, setDone] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let stale = false;
        setPlan(null);
        api.getTransportMonth(month).then((p) => { if (!stale) setPlan(p); }).catch((err) => !stale && setError(errorText(err, 'تعذر حساب رسوم الشهر')));
        return () => { stale = true; };
    }, [month, version, attempt]);
    const label = monthLabel(...month.split('-').map(Number));

    const issue = async () => {
        setBusy(true);
        setError('');
        try {
            setDone({ ...(await api.chargeTransportMonth(month, due || null, plan.total)), label });
        } catch (err) {
            setError(errorText(err, 'تعذر الإصدار. أعد المحاولة.'));
        } finally {
            setBusy(false);
            setAttempt((n) => n + 1);
        }
    };
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
            <h2 className="font-bold text-gray-800">رسوم الشهر</h2>
            <p className="mt-1 text-sm text-gray-600">تُضاف مطالبة ترحيل لكل راكب مرة واحدة في الشهر، وتظهر مع رسومه في المالية وفي بوابة ولي الأمر.</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
                <label className="text-sm text-gray-600">الشهر
                    <select value={month} onChange={(e) => { setMonth(e.target.value); setDone(null); setError(''); }} className={smallInputClass}>
                        {months.map((m) => <option key={m} value={m}>{monthLabel(...m.split('-').map(Number))}</option>)}
                    </select>
                </label>
                <label className="text-sm text-gray-600">تستحق في
                    <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={smallInputClass} />
                </label>
                <button data-write type="button" onClick={issue} disabled={busy || !plan?.riders} className="rounded-xl bg-primary-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                    {busy ? 'جارٍ الإصدار…' : 'إصدار المطالبات'}
                </button>
            </div>
            <div className="mt-3 space-y-1 text-sm text-gray-700">
                {!due && <p className="text-gray-600">بلا تاريخ، تستحق آخر يوم في الشهر.</p>}
                {done && <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-green-800">صدرت مطالبات {done.label} لعدد {done.riders} من الركاب بمجموع {formatMoney(done.total)} ج.س.</p>}
                {error && <p role="alert" className="text-red-700">{error}</p>}
                {plan && <p>{plan.riders ? <>ينتظر المطالبة: <b>{plan.riders}</b>، بمجموع <b>{formatMoney(plan.total)} ج.س</b>.</> : `لا أحد ينتظر مطالبة ${label}.`}{plan.done > 0 && ` صدرت من قبل: ${plan.done}.`}</p>}
                {plan?.free.length > 0 && <p className="text-amber-900">بلا رسوم شهرية، فلا تصدر لهم مطالبة: {names(plan.free)}.</p>}
                {plan?.also.length > 0 && <p className="text-amber-900">عليهم رسوم ترحيل أخرى من خطة الصف أو مضافة يدوياً، فتأكد ألا تتكرر: {names(plan.also)}.</p>}
            </div>
        </section>
    );
}
