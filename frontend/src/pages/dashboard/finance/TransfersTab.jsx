import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import BankMatch from './BankMatch';
import { countOf, errorText, formatDate, formatMoney } from '../../../lib/format';

export const TRANSFERS = ['تحويل واحد', 'تحويلان', 'تحويلات', 'تحويلاً'];

/** The rows as transfers: the parts split between brothers and sisters are one, with the sum the bank shows. */
export function asTransfers(rows) {
    const seen = new Map();
    rows.forEach((r) => {
        const key = r.family || r.id;
        if (seen.has(key)) seen.get(key).parts.push(r);
        else seen.set(key, { ...r, amount: r.family_total || r.amount, parts: [r] });
    });
    return [...seen.values()];
}
const namesOf = (t) => t.parts.map((p) => p.student_name).join('، ');

/**
 * Transfers recorded before the money was seen in the school's account, of
 * every year. Confirming one records the payment and issues its receipt.
 */
export default function TransfersTab({ onCount }) {
    const [status, setStatus] = useState('waiting');
    const [rows, setRows] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const [asking, setAsking] = useState(null); // {type: 'confirm' | 'reject', transfer}
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState('');
    const [done, setDone] = useState(null);
    const latest = useRef(0);

    useEffect(() => {
        const request = ++latest.current;
        setRows(null);
        setError('');
        api.getPendingTransfers(status).then((list) => {
            if (request !== latest.current) return;
            const transfers = asTransfers(list);
            setRows(transfers);
            if (status === 'waiting') onCount(transfers.length);
        }).catch((err) => { if (request === latest.current) setError(errorText(err, 'تعذر تحميل التحويلات')); });
    }, [status, attempt]);

    const ask = (type, transfer) => { setActionError(''); setAsking({ type, transfer }); };
    const decide = async (reason) => {
        const { type, transfer } = asking;
        setBusy(true);
        setActionError('');
        try {
            const res = type === 'confirm' ? await api.confirmTransfer(transfer.id) : await api.rejectTransfer(transfer.id, reason);
            setDone({ type, name: namesOf(transfer), receipt: res.receipt, family: res.family });
            setAsking(null);
            setAttempt((n) => n + 1);
        } catch (err) {
            setActionError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
        } finally {
            setBusy(false);
        }
    };

    const total = (rows || []).reduce((sum, t) => sum + Number(t.amount), 0);
    const chip = (key) => `px-3 py-1.5 rounded-xl text-sm font-medium ${status === key ? 'bg-primary-700 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`;
    const t = asking?.transfer;

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="حالة التحويل">
                {[['waiting', 'بانتظار التأكيد'], ['rejected', 'لم تصل']].map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={status === key} className={chip(key)}
                        onClick={() => { setStatus(key); setDone(null); }}>{label}</button>
                ))}
            </div>

            {status === 'waiting' && <BankMatch onConfirmed={() => setAttempt((n) => n + 1)} />}

            {done && (
                <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-800">
                    {done.type === 'confirm' ? done.family ? <>سُجّلت الدفعة وصدر إيصال لكل من {done.name}. <Link to={`/dashboard/receipts/family/${done.family}`} className="font-bold underline">فتح إيصال الإخوة</Link></>
                        : <>سُجّلت الدفعة وصدر إيصال {done.name}. <Link to={`/dashboard/receipts/${done.receipt.id}`} className="font-bold underline">فتح الإيصال رقم <bdi>{done.receipt.number}</bdi></Link></>
                        : `سُجّل أن تحويل ${done.name} لم يصل، ويبقى المبلغ مستحقاً.`}
                </p>
            )}

            {error ? <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} /> : (
                <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-hidden">
                    {!rows ? (
                        <div className="flex items-center justify-center h-48">
                            <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary-500 border-t-transparent" />
                        </div>
                    ) : (
                        <>
                            <div className="p-4 sm:px-6 border-b border-gray-100">
                                <h2 className="font-bold text-gray-800">
                                    {status === 'waiting' ? 'تحويلات بانتظار التأكيد' : 'تحويلات لم تصل'}
                                    {rows.length > 0 && <>: {countOf(rows.length, TRANSFERS)} · {formatMoney(total)} ج.س</>}
                                </h2>
                                <p className="mt-1 text-sm text-gray-600">
                                    {status === 'waiting'
                                        ? 'من كل الأعوام. لا تُحسب ضمن المحصّل ولا تُنقص المتبقي. ابحث عن رقم العملية في حساب المدرسة قبل التأكيد.'
                                        : 'من كل الأعوام، الأحدث أولاً. بقيت مبالغها مستحقة على الطلاب.'}
                                </p>
                            </div>
                            {rows.length === 0 ? (
                                <p className="text-center text-gray-600 py-16 px-4">
                                    {status === 'waiting' ? 'لا توجد تحويلات تنتظر التأكيد.' : 'لا توجد تحويلات سُجّل أنها لم تصل.'}
                                </p>
                            ) : (
                                <ul className="divide-y divide-gray-200">
                                    {rows.map((r) => (
                                        <li key={r.id} className="px-4 py-4 sm:px-6 flex flex-wrap items-start justify-between gap-3">
                                            <div className="min-w-0 text-sm text-gray-600 space-y-0.5">
                                                {r.parts.map((p) => (
                                                    <div key={p.id}>
                                                        <p><Link to={`/dashboard/students/${p.student_id}`} className="font-medium text-base text-gray-800 hover:text-primary-700">{p.student_name}</Link>{r.family && <> · {formatMoney(p.amount)} ج.س</>}</p>
                                                        <p>{p.class_name} · <bdi>{p.academic_year_name}</bdi></p>
                                                    </div>
                                                ))}
                                                {r.family_count > r.parts.length && <p className="text-amber-900">يشمل التحويل إخوة في مرحلة أخرى، فيؤكده من يرى المراحل كلها.</p>}
                                                <p className="text-gray-800">
                                                    <b>{r.family && 'المجموع '}{formatMoney(r.amount)} ج.س</b> · {r.method_display} · رقم العملية <bdi dir="ltr" className="font-bold break-all">{r.reference}</bdi>{r.slip && <> · سند مؤقت <bdi dir="ltr">{r.slip}</bdi></>}
                                                </p>
                                                <p>تاريخ التحويل {formatDate(r.sent_on)}{r.created_by && <> · سجّله <bdi>{r.created_by}</bdi></>}</p>
                                                {r.charge_description && <p>يُسدد عن: {r.charge_description}</p>}
                                                {r.notes && <p>{r.notes}</p>}
                                                {status === 'rejected' && (
                                                    <p className="text-red-700">لم يصل: {r.reject_reason} · {r.decided_by && <><bdi>{r.decided_by}</bdi> · </>}<bdi>{formatDate(r.decided_at)}</bdi></p>
                                                )}
                                                <p><a href={`tel:${r.parent_phone}`} className="text-primary-700 underline">ولي الأمر <bdi dir="ltr">{r.parent_phone}</bdi></a></p>
                                            </div>
                                            {status === 'waiting' && !(r.family_count > r.parts.length) && (
                                                <div className="flex gap-2">
                                                    <button data-write type="button" onClick={() => ask('confirm', r)} className="px-4 py-2 rounded-xl bg-primary-700 text-white text-sm font-medium">وصل المبلغ</button>
                                                    <button data-write type="button" onClick={() => ask('reject', r)} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-sm font-medium">لم يصل</button>
                                                </div>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    )}
                </div>
            )}

            <ConfirmDialog
                isOpen={asking?.type === 'confirm'} onClose={() => setAsking(null)} onConfirm={() => decide()} busy={busy} error={actionError}
                title="وصل المبلغ إلى الحساب" confirmLabel="تسجيل الدفعة وإصدار الإيصال"
                message={t ? `تأكد أن ${formatMoney(t.amount)} ج.س برقم العملية ${t.reference} ظهرت في حساب المدرسة. تُسجّل ${t.family ? 'دفعة لكل من' : 'دفعة للطالب'} ${namesOf(t)} بتاريخ التحويل ${formatDate(t.sent_on)}.` : ''}
            />
            <ConfirmDialog
                isOpen={asking?.type === 'reject'} onClose={() => setAsking(null)} onConfirm={decide} busy={busy} error={actionError} isDestructive
                title="التحويل لم يصل" confirmLabel="تسجيل أنه لم يصل" reasonLabel="السبب"
                message={t ? `تحويل ${namesOf(t)} بمبلغ ${formatMoney(t.amount)} ج.س. يبقى المبلغ مستحقاً، ويُحفظ التحويل في قائمة «لم تصل» مع السبب.` : ''}
            />
        </div>
    );
}
