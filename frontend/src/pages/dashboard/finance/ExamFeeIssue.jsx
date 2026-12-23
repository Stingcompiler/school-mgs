import { useEffect, useState } from 'react';
import api from '../../../api';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { useAuth } from '../../../context/AuthContext';
import { STUDENTS, countOf, errorText, formatMoney, parseNumber, smallInputClass } from '../../../lib/format';
import { CARD } from './card';

/** Issue the fee to a whole grade once the authority announces it, whatever charges the students already have. */
export default function ExamFeeIssue({ yearId, grades, onDone }) {
    const { hasRole } = useAuth();
    const [grade, setGrade] = useState('');
    const [amount, setAmount] = useState('');
    const [due, setDue] = useState('');
    const [found, setFound] = useState(null); // {without, lookalikes} of the chosen grade
    const [asking, setAsking] = useState(null); // 'issue' or a description to convert
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [round, setRound] = useState(0);
    const name = grades.find((g) => String(g.id) === grade)?.name;

    useEffect(() => {
        setFound(null);
        setError('');
        if (!grade) return undefined;
        let current = true;
        api.getExamFeeStudents(grade, yearId)
            .then((r) => current && setFound({ without: r.students.filter((s) => s.fee === null).length, lookalikes: r.lookalikes }))
            .catch((err) => current && setError(errorText(err, 'تعذر تحميل طلاب الصف')));
        return () => { current = false; };
    }, [grade, yearId, round]);

    const submit = (e) => {
        e.preventDefault();
        if (!(parseNumber(amount) > 0)) { setError('اكتب المبلغ بالأرقام.'); return; }
        setError('');
        setAsking('issue');
    };
    const run = async () => {
        setBusy(true);
        setError('');
        try {
            if (asking === 'issue') {
                const { issued } = await api.issueExamFees({ grade, year: yearId, amount: parseNumber(amount), due_date: due || null });
                setAmount('');
                await onDone(issued ? `صدر رسم الامتحان إلى ${countOf(issued, STUDENTS)}.` : 'لكل طلاب الصف رسم امتحان من قبل، فلم يصدر جديد.');
            } else {
                await api.convertExamFees({ grade, year: yearId, description: asking });
                await onDone(`نُقل «${asking}» إلى رسوم الامتحان، ومعه ما دُفع منه.`);
            }
            setAsking(null);
            setRound((n) => n + 1);
        } catch (err) {
            setError(errorText(err, 'تعذر التنفيذ'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className={CARD}>
            <ConfirmDialog isOpen={!!asking} onClose={() => setAsking(null)} onConfirm={run} busy={busy} error={error}
                title={asking === 'issue' ? `إصدار رسم الامتحان لطلاب ${name}؟` : `نقل «${asking}» إلى رسوم الامتحان؟`}
                confirmLabel={asking === 'issue' ? 'إصدار الرسم' : 'نقل البند'}
                message={asking === 'issue' ? `يُضاف ${formatMoney(parseNumber(amount))} ج.س إلى حساب ${countOf(found?.without || 0, STUDENTS)}، ويظهر لولي الأمر في البوابة.`
                    : 'يخرج هذا البند وما دُفع منه من دخل المدرسة في كل التقارير. افعل هذا إن كان رسماً تورّده للجهة المنظمة، لا رسم امتحانات تأخذه المدرسة لنفسها.'} />
            <h2 className="font-bold text-gray-800">إصدار الرسم لطلاب صف</h2>
            <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-sm text-gray-600 sm:col-span-2">الصف
                    <select required value={grade} onChange={(e) => setGrade(e.target.value)} className={smallInputClass}>
                        <option value="">اختر الصف</option>
                        {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                    </select>
                </label>
                {found?.lookalikes.map((l) => (
                    <p key={l.description} className="text-sm text-amber-900 sm:col-span-2">
                        «{l.description}» مسجل من قبل على {countOf(l.students, STUDENTS)} تحت نوع آخر.{' '}
                        {hasRole('admin') ? <>إن كان هو رسم الشهادة فانقله أولاً حتى لا يُطالَب الطالب مرتين. <button type="button" onClick={() => { setError(''); setAsking(l.description); }} className="font-bold underline">نقله إلى رسوم الامتحان</button></>
                            : 'إن كان هو رسم الشهادة فاطلب من المالك نقله قبل الإصدار، حتى لا يُطالَب الطالب مرتين.'}
                    </p>
                ))}
                <label className="text-sm text-gray-600">الرسم للطالب (ج.س)
                    <input required inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} className={smallInputClass} />
                </label>
                <label className="text-sm text-gray-600">آخر موعد للدفع
                    <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={smallInputClass} />
                </label>
                <p className="text-sm text-gray-600 sm:col-span-2">اكتب الرسم المقرر فقط. ما تأخذه المدرسة زيادة عليه من دخلها، فسجّله بنداً آخر.</p>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                    <button type="submit" disabled={busy || !found || found.without === 0} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium disabled:opacity-50">إصدار الرسم</button>
                    {found && <span className="text-sm text-gray-600">{found.without === 0 ? 'لا يوجد في هذا الصف طالب بلا رسم امتحان.' : `بلا رسم امتحان: ${countOf(found.without, STUDENTS)}`}</span>}
                    {error && !asking && <span role="alert" className="text-sm text-red-600">{error}</span>}
                </div>
            </form>
        </section>
    );
}
