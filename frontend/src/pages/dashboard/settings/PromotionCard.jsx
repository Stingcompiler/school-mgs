/** Year-end move of all students, after a look at who failed the final exam. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import { STUDENTS, countOf, errorText, smallInputClass } from '../../../lib/format';
import { Card, Button } from './ui';

export default function PromotionCard({ years, notify }) {
    const [promote, setPromote] = useState({ from: '', to: '' });
    const [review, setReview] = useState(null);
    const [failed, setFailed] = useState('');
    const [decisions, setDecisions] = useState({});
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const current = years.find((y) => y.is_current);
        const later = years.filter((y) => current && y.start_date > current.start_date);
        setPromote({
            from: current ? String(current.id) : '',
            to: later.length ? String(later[later.length - 1].id) : '',
        });
        setReview(null);
    }, [years]);

    const choose = (key) => (e) => {
        setPromote({ ...promote, [key]: e.target.value });
        setReview(null);
        setFailed('');
    };

    const loadReview = async () => {
        setBusy(true);
        setFailed('');
        try {
            setReview(await api.getPromotionReview(promote.from));
            setDecisions({});
        } catch (err) {
            setFailed(errorText(err, 'تعذر تحميل نتائج الطلاب'));
        } finally {
            setBusy(false);
        }
    };

    const run = async () => {
        const from = years.find((y) => y.id === Number(promote.from));
        const to = years.find((y) => y.id === Number(promote.to));
        if (!from || !to) return;
        if (!window.confirm(
            `نقل الطلاب المقيدين في ${from.name} (ممن لم يُتخذ لهم قرار) إلى الصف التالي في ${to.name}؟\n` +
            'طلاب الصف الأعلى يُسجلون متخرجين. من كان في فصل ينتقل إلى الفصل ذي الاسم نفسه إن وُجد في صفه الجديد. تبقى رسوم العام السابق ومدفوعاته كما هي.' +
            (undecided ? `\nالراسبون بلا قرار (${undecided}) يبقون في مكانهم.` : '')
        )) return;
        setBusy(true);
        try {
            const r = await api.promoteAll(from.id, to.id, decisions);
            notify('success', `تم: ${r.promoted} منقول، ${r.graduated} متخرج، ${r.repeated} معيد، ${r.skipped} مقيد مسبقاً`
                + (r.held ? `، و${r.held} راسب ينتظر قراراً` : ''));
            setReview(null);
        } catch (err) {
            notify('error', errorText(err, 'تعذر النقل'));
        } finally {
            setBusy(false);
        }
    };

    const decide = (id, value) => setDecisions((d) => {
        const next = { ...d };
        if (value) next[id] = value;
        else delete next[id];
        return next;
    });
    const undecided = review ? review.failed.filter((s) => !decisions[s.enrollment]).length : 0;
    const ready = promote.from && promote.to && promote.from !== promote.to;

    return (
        <Card title="نقل الطلاب إلى العام الجديد">
            <p className="text-sm text-gray-600 mb-4">
                راجع أولاً الراسبين في امتحان نهاية العام وقرّر من يعيد. أما الانسحاب والتحويل فسجّلهما من صفحة الطالب.
                تُنشأ رسوم العام الجديد من خطط الرسوم، فأعدّها قبل النقل.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <label className="text-sm text-gray-600">من العام
                    <select value={promote.from} onChange={choose('from')} className={smallInputClass}>
                        {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                    </select>
                </label>
                <label className="text-sm text-gray-600">إلى العام
                    <select value={promote.to} onChange={choose('to')} className={smallInputClass}>
                        <option value="">اختر</option>
                        {years.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}
                    </select>
                </label>
                {!review && <Button onClick={loadReview} disabled={busy || !ready}>{busy ? 'جارٍ التحميل…' : 'مراجعة قبل النقل'}</Button>}
            </div>

            {failed && <div className="mt-4"><LoadError message={failed} onRetry={loadReview} /></div>}
            {review && (
                <div className="mt-5 border-t border-gray-100 pt-4 space-y-4">
                    <p className="text-sm text-gray-700">
                        بلا قرار حتى الآن: <b>{countOf(review.waiting, STUDENTS)}</b>.
                        {' '}الراسبون في امتحان نهاية العام: <b>{review.failed.length}</b>.
                        {review.without_track > 0 && (
                            <span className="block mt-1 text-amber-900">
                                الصف التالي فيه علمي وأدبي ولم يُحدد التخصص: {countOf(review.without_track, STUDENTS)}. بعد أن يصبح العام الجديد هو الحالي، حدّد التخصص من الطلاب ثم «بيانات ناقصة»، وإلا فلن تظهر لهم مواد التخصص في الامتحانات.
                            </span>
                        )}
                        {review.without_result > 0 && (
                            <span className="block mt-1 text-amber-900">
                                بلا نتيجة نهائية معتمدة: {countOf(review.without_result, STUDENTS)}. سيُنقلون مع الناجحين، فاعتمد نتائجهم أولاً إن وُجدت.
                            </span>
                        )}
                    </p>
                    {review.failed.length > 0 && (
                        <ul className="divide-y divide-gray-100">
                            {review.failed.map((s) => (
                                <li key={s.enrollment} className="py-3 flex flex-wrap items-center justify-between gap-3">
                                    <div className="min-w-0 text-sm">
                                        <Link to={`/dashboard/students/${s.student}`} className="font-bold text-gray-800 hover:text-primary-700">{s.student_name}</Link>
                                        <p className="text-gray-600">{s.grade} · {s.exam} · لم ينجح في: {s.failed_subjects.join('، ')}</p>
                                    </div>
                                    <select value={decisions[s.enrollment] || ''} onChange={(e) => decide(s.enrollment, e.target.value)}
                                        aria-label={`قرار ${s.student_name}`} className={`${smallInputClass} sm:w-44`}>
                                        <option value="">بلا قرار الآن</option>
                                        <option value="repeated">يعيد الصف</option>
                                        <option value="promoted">ينتقل رغم الرسوب</option>
                                    </select>
                                </li>
                            ))}
                        </ul>
                    )}
                    {undecided > 0 && (
                        <p className="text-sm text-gray-600">من يبقى بلا قرار لا يُنقل، ويمكنك إعادة هذه الخطوة له لاحقاً.</p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        <Button onClick={run} disabled={busy || !review.waiting}>{busy ? 'جارٍ النقل…' : 'تنفيذ النقل'}</Button>
                        <Button variant="light" onClick={() => setReview(null)} disabled={busy}>إلغاء</Button>
                    </div>
                </div>
            )}
        </Card>
    );
}
