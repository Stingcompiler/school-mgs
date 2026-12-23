/** Certificate exam fees: what families paid, what was handed on to the authority, and what the school still holds. */
import { useEffect, useRef, useState } from 'react';
import api from '../../../api';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ExportButton from '../../../components/common/ExportButton';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { STUDENTS, countOf, errorText, formatDate, formatMoney } from '../../../lib/format';
import { CARD } from './card';
import ExamFeeIssue from './ExamFeeIssue';
import ExamFeeRemit from './ExamFeeRemit';
import ExamFeeStudents from './ExamFeeStudents';

function Figure({ label, value, strong }) {
    return (
        <div className="flex justify-between gap-3 py-1 sm:block">
            <dt className="text-gray-600">{label}</dt>
            <dd className={strong ? 'font-bold text-gray-800' : 'text-gray-800'}>{formatMoney(value)}</dd>
        </div>
    );
}

export default function ExamFeesTab({ yearId, grades }) {
    const { hasRole } = useAuth();
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [open, setOpen] = useState(null); // the grade whose students are shown
    const [dialog, setDialog] = useState(null); // {type: 'void' | 'withdraw', ...}
    const [dialogError, setDialogError] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const latest = useRef(0);

    const load = async () => {
        const request = ++latest.current;
        const next = await api.getExamFees(yearId);
        if (request === latest.current) setData(next);
    };
    const start = () => {
        setData(null);
        setFailed('');
        setMessage('');
        setOpen(null);
        load().catch((err) => setFailed(errorText(err, 'تعذر تحميل رسوم الامتحان')));
    };
    useEffect(start, [yearId]);

    if (failed) return <LoadError message={failed} onRetry={start} />;
    if (!data) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;

    const done = async (text) => { setMessage(text); await load(); };
    const confirm = async (reason) => {
        setBusy(true);
        setDialogError('');
        try {
            if (dialog.type === 'void') {
                await api.voidExamRemittance(dialog.record.id, reason);
                await done('أُلغي التوريد.');
            } else {
                const { withdrawn } = await api.withdrawExamFees({ grade: dialog.row.grade, year: yearId });
                await done(withdrawn ? `سُحبت الرسوم عن ${countOf(withdrawn, STUDENTS)}. يمكنك إصدارها بالمبلغ الصحيح.` : 'لا توجد رسوم يمكن سحبها.');
                setOpen(null);
            }
            setDialog(null);
        } catch (err) {
            setDialogError(errorText(err, 'تعذر التنفيذ'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="space-y-6">
            <ConfirmDialog isOpen={!!dialog} onClose={() => setDialog(null)} onConfirm={confirm} busy={busy} error={dialogError} isDestructive
                reasonLabel={dialog?.type === 'void' ? 'سبب الإلغاء' : undefined}
                title={dialog?.type === 'void' ? 'إلغاء هذا التوريد؟' : `سحب رسوم ${dialog?.row?.name}؟`}
                confirmLabel={dialog?.type === 'void' ? 'إلغاء التوريد' : 'سحب الرسوم'}
                message={dialog?.type === 'void' ? 'يبقى في السجل ملغى مع السبب، ويعود المبلغ إلى ما لدى المدرسة.' : 'تُحذف رسوم الامتحان عن الطلاب الذين لم يدفعوا منها شيئاً وليس لهم فيها خصم. من دفع يبقى رسمه كما هو.'} />

            <section className={CARD}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-64">
                        <h2 className="font-bold text-gray-800">رسوم امتحان الشهادة</h2>
                        <p className="mt-1 text-sm text-gray-600">تجمعها المدرسة وتورّدها للجهة المنظمة للامتحان، فلا تُحسب من دخل المدرسة ولا يُحسب توريدها مصروفاً.</p>
                    </div>
                    <ExportButton load={() => api.download('/exam-fees/', { year: yearId })} disabled={data.grades.length === 0} />
                </div>
                <p role="status" className="mt-2 text-sm text-green-700">{message}</p>
                {data.grades.length === 0 ? <p className="mt-3 text-gray-600">لم تصدر رسوم امتحان في هذا العام. أصدرها لطلاب الصف من النموذج أدناه.</p> : (
                    <ul className="mt-2 divide-y divide-gray-100">
                        {data.grades.map((g) => (
                            <li key={g.grade} className="py-3">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                    <h3 className="font-bold text-gray-800">{g.name}</h3>
                                    <p className="text-sm text-gray-600">سدّد {g.settled} من {countOf(g.students, STUDENTS)}</p>
                                </div>
                                <dl className="mt-1 text-sm sm:grid sm:grid-cols-4 sm:gap-3">
                                    <Figure label="المطلوب" value={g.billed} />
                                    <Figure label="المحصّل" value={g.collected} />
                                    <Figure label="المورَّد" value={g.remitted} />
                                    <Figure strong label={Number(g.held) < 0 ? 'دفعته المدرسة من مالها' : 'الباقي لدى المدرسة'} value={Math.abs(Number(g.held))} />
                                </dl>
                                <div className="mt-2 flex flex-wrap gap-4 text-sm">
                                    <button type="button" aria-expanded={open === g.grade} onClick={() => setOpen(open === g.grade ? null : g.grade)} className="py-1 text-primary-700 underline">{open === g.grade ? 'إخفاء الطلاب' : `طلاب ${g.name}`}</button>
                                    {hasRole('admin') && g.settled < g.students && <button data-write type="button" onClick={() => { setDialogError(''); setDialog({ type: 'withdraw', row: g }); }} className="py-1 text-red-700 underline">سحب ما لم يُدفع</button>}
                                </div>
                                {open === g.grade && <ExamFeeStudents key={message} grade={g.grade} yearId={yearId} />}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <div data-write className="grid gap-6 lg:grid-cols-2 items-start">
                <ExamFeeIssue yearId={yearId} grades={grades} onDone={done} />
                <ExamFeeRemit yearId={yearId} grades={grades} figures={data.grades} onDone={done} />
            </div>

            {data.remittances.length > 0 && (
                <section className={CARD}>
                    <h2 className="font-bold text-gray-800">ما ورّدته المدرسة</h2>
                    <ul className="mt-2 divide-y divide-gray-100 text-sm">
                        {data.remittances.map((r) => (
                            <li key={r.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
                                <span className={`min-w-0 text-gray-600 ${r.voided_at ? 'line-through' : ''}`}>
                                    <b className="text-gray-800">{formatMoney(r.amount)} ج.س · {r.grade_name}</b>
                                    <span className="block"><bdi>{r.paid_to}</bdi> · <bdi>{formatDate(r.paid_on)}</bdi> · {r.method_display}{r.reference && <> <bdi>{r.reference}</bdi></>}</span>
                                    <span className="block">{r.receipt_number ? <>إيصال الجهة <bdi>{r.receipt_number}</bdi></> : 'بلا رقم إيصال من الجهة'} · سجّله <bdi>{r.created_by}</bdi>{r.note && ` · ${r.note}`}</span>
                                </span>
                                {r.voided_at ? <span className="text-red-700">أُلغي: {r.void_reason}</span>
                                    : hasRole('admin') && <button data-write type="button" onClick={() => { setDialogError(''); setDialog({ type: 'void', record: r }); }} aria-label={`إلغاء توريد ${formatMoney(r.amount)} عن ${r.grade_name}`} className="py-1 text-red-700 underline">إلغاء</button>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
