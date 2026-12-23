import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudOff, RefreshCw } from 'lucide-react';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import useOffline from '../common/useOffline';
import { discard, flush, retry } from '../../lib/offline';
import { isMoney } from '../../lib/slips';
import { LOCALE } from '../../lib/format';

const timeOf = (at) => new Date(at).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

/** «امتحان نهاية العام» as a link to its sheet, when the entry says which. */
function Where({ item }) {
    if (!item.label) return 'الكشف';
    return item.link ? <Link to={item.link} className="font-bold underline">{item.label}</Link> : <b>{item.label}</b>;
}

const nounOf = (item) => (isMoney(item) ? 'دفعة' : item.endpoint.startsWith('/attendance/') ? 'حضور' : 'درجات');

/** Says when the screen shows a saved copy, and what is waiting to be sent. */
export default function OfflineBanner() {
    const { hasRole, isPlatformAdmin } = useAuth();
    const takesFees = !isPlatformAdmin && hasRole('admin', 'finance');
    const state = useOffline();
    const [sending, setSending] = useState(false);

    const waiting = state.pending.filter((i) => !i.error);
    const faulted = waiting.find((i) => i.failed);
    // Money is not dropped from a banner: it has its own page.
    const refused = state.pending.filter((i) => i.error && !isMoney(i));
    const refusedMoney = state.slips.filter((s) => s.error).length;
    if (state.online && state.savedAt === null && !state.pending.length) return null;

    const sendNow = async () => {
        setSending(true);
        await flush(api);
        setSending(false);
    };

    return (
        <div role="status" className="mx-4 sm:mx-6 mt-4 rounded-2xl bg-amber-50 ring-1 ring-amber-200 p-4 text-sm text-amber-900 space-y-2 print:hidden">
            {(!state.online || state.savedAt !== null) && (
                <p className="flex items-start gap-2">
                    <CloudOff className="w-5 h-5 shrink-0" aria-hidden />
                    <span>
                        {state.online ? 'تعذّر الوصول إلى الخادم.' : 'لا يوجد اتصال بالإنترنت.'}
                        {state.savedAt !== null && ` تُعرض آخر بيانات حُفظت على هذا الجهاز (${timeOf(state.savedAt)}).`}
                        {' '}يمكنك التصفّح ورصد الدرجات والحضور{takesFees && <> و<Link to="/dashboard/offline-payments" className="font-bold underline">تسجيل الدفعات بسند مؤقت</Link></>}. القيد وبقية الإجراءات تحتاج اتصالاً.
                    </span>
                </p>
            )}
            {waiting.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                        {waiting.length === 1 ? 'إدخال واحد' : `${waiting.length} إدخالات`} محفوظة على هذا الجهاز بانتظار الإرسال.
                        {faulted && <> تعذّر إرسال {nounOf(faulted)} <Where item={faulted} /> بسبب خطأ في الخادم ({timeOf(faulted.failed)})؛ تُعاد المحاولة كل دقيقة.</>}
                    </span>
                    {state.online && (
                        <button type="button" onClick={sendNow} disabled={sending}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 font-bold ring-1 ring-amber-300 disabled:opacity-60">
                            <RefreshCw className={`w-4 h-4 ${sending ? 'animate-spin' : ''}`} aria-hidden /> أرسل الآن
                        </button>
                    )}
                </div>
            )}
            {refusedMoney > 0 && (
                <p className="rounded-xl bg-white p-3 ring-1 ring-red-200 text-red-800">
                    استُلمت دفعات بسند مؤقت ولم يقبلها الخادم ({refusedMoney}). <Link to="/dashboard/offline-payments" className="font-bold underline">راجعها وسجّلها</Link>
                </p>
            )}
            {refused.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 ring-1 ring-red-200 text-red-800">
                    <span>{item.partly ? '' : 'لم يقبل الخادم '}{nounOf(item)} <Where item={item} /> بتاريخ الإدخال {timeOf(item.at)}: {item.error}</span>
                    <span className="flex gap-2">
                        {!item.partly && <button type="button" onClick={() => retry(api, item.id)} className="rounded-xl px-3 py-1.5 font-bold ring-1 ring-red-200">أعد المحاولة</button>}
                        <button type="button" onClick={() => discard(item.id)} className="rounded-xl px-3 py-1.5 font-bold ring-1 ring-red-200">{item.partly ? 'فهمت' : 'تجاهل'}</button>
                    </span>
                </div>
            ))}
        </div>
    );
}
