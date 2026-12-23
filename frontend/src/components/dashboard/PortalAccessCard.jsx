import { useEffect, useState } from 'react';
import { Copy, KeyRound, MessageCircle, Printer } from 'lucide-react';
import api from '../../api';
import { countOf, errorText, formatDate } from '../../lib/format';
import { whatsappLink } from '../../lib/schoolThemes';

const KINDS = [
    { key: 'guardian', label: 'ولي الأمر' },
    { key: 'second', label: 'ولي الأمر الثاني' },
    { key: 'student', label: 'الطالب' },
];
const LABELS = Object.fromEntries(KINDS.map(({ key, label }) => [key, label]));

function accountState(a) {
    if (!a) return { text: 'لا يوجد حساب', cls: 'text-gray-600' };
    if (!a.is_active) return { text: 'موقوف', cls: 'text-red-600' };
    if (a.locked) return { text: 'مقفل مؤقتاً بعد محاولات خاطئة', cls: 'text-amber-600' };
    if (a.activated) return { text: a.last_login_at ? `مفعّل · آخر دخول ${formatDate(a.last_login_at)}` : 'مفعّل', cls: 'text-green-700' };
    if (a.code_pending) return { text: `بانتظار التفعيل · الرمز صالح حتى ${formatDate(a.code_expires_at)}`, cls: 'text-blue-700' };
    return { text: 'لم يُفعَّل', cls: 'text-gray-600' };
}

/**
 * Portal access for a student's guardian and for the student: issue a
 * one-time code (sent by WhatsApp or printed), stop or restore the account.
 */
export default function PortalAccessCard({ studentId, studentName }) {
    const [data, setData] = useState(null);
    const [issued, setIssued] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        api.getStudentPortal(studentId).then(setData).catch(() => setData(null));
    }, [studentId]);

    const act = async (kind, action) => {
        if (action === 'code' && data[kind]?.activated &&
            !window.confirm('الحساب مفعّل. إصدار رمز جديد يتيح تعيين كلمة مرور جديدة، ويُخرج الجلسات القديمة بعد استخدامه. متابعة؟')) return;
        if (action === 'disable' && !window.confirm('إيقاف الحساب يخرجه من البوابة فوراً. متابعة؟')) return;
        setBusy(true);
        setError('');
        try {
            const res = await api.studentPortalAction(studentId, kind, action);
            setData(res);
            setIssued(res.code ? { kind, code: res.code, identifier: res.identifier, expires: res[kind]?.code_expires_at } : null);
        } catch (err) {
            setError(errorText(err, 'تعذر تنفيذ الإجراء'));
        } finally {
            setBusy(false);
        }
    };

    if (!data) return null;
    const portalUrl = `${window.location.origin}/portal/${data.school_slug}/activate`;
    const message = issued && [
        `مرحباً، هذا رمز دخول بوابة أولياء الأمور الخاص بـ ${studentName}:`,
        `الرمز: ${issued.code}`,
        issued.kind === 'student' ? `كود الطالب: ${issued.identifier}` : `رقم الهاتف: ${issued.identifier}`,
        `فعّل حسابك من الرابط واختر كلمة مرور: ${portalUrl}`,
        `الرمز صالح ${countOf(issued.valid_days || 7, ['يوماً واحداً', 'يومين', 'أيام', 'يوماً'])} ولمرة واحدة.`,
    ].join('\n');
    const wa = issued && issued.kind !== 'student' && whatsappLink(issued.identifier);

    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 print:hidden">
            <h2 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
                <KeyRound className="w-5 h-5" /> بوابة أولياء الأمور
            </h2>
            {!data.enabled ? (
                <p className="text-sm text-gray-600 mt-2">البوابة غير مفعّلة في باقة مدرستك. تواصل مع إدارة المنصة لتفعيلها.</p>
            ) : (
                <>
                    <p className="text-xs text-gray-600 mb-4">يرى ولي الأمر رسوم أبنائه وإيصالاتهم بعد تفعيل حسابه برمز منكم.</p>
                    <div className="space-y-3">
                        {KINDS.filter(({ key }) => key !== 'second' || data.parent2_phone).map(({ key, label }) => {
                            const a = data[key];
                            const st = accountState(a);
                            const noPhone = key === 'guardian' && !data.parent_phone_valid;
                            return (
                                <div key={key} className="p-3 rounded-xl bg-gray-50 text-sm">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-bold text-gray-700">{label}{key === 'second' && <span className="font-normal">: {data.parent2_name}</span>}</span>
                                        <span className={`text-xs ${st.cls}`}>{st.text}</span>
                                    </div>
                                    {noPhone ? (
                                        <p className="mt-2 text-xs text-amber-700">رقم هاتف ولي الأمر غير صالح. صحّحه من «تعديل» أولاً.</p>
                                    ) : (
                                        <div className="mt-2 flex flex-wrap gap-2">
                                            {/* A stopped account is switched back on only by «إعادة تفعيل», never by a new code. */}
                                            {(!a || a.is_active) && (
                                                <button data-write disabled={busy} onClick={() => act(key, 'code')}
                                                    className="px-3 py-1.5 rounded-lg bg-primary-50 text-primary-700 font-medium disabled:opacity-50">
                                                    {a?.activated ? 'رمز لإعادة التعيين' : 'إصدار رمز دخول'}
                                                </button>
                                            )}
                                            {a && (
                                                <button data-write disabled={busy} onClick={() => act(key, a.is_active ? 'disable' : 'enable')}
                                                    className={`px-3 py-1.5 rounded-lg font-medium disabled:opacity-50 ${a.is_active ? 'bg-red-50 text-red-600' : 'bg-gray-200 text-gray-700'}`}>
                                                    {a.is_active ? 'إيقاف' : 'إعادة تفعيل'}
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

                    {issued && (
                        <div className="mt-4 p-4 rounded-xl border-2 border-dashed border-primary-200 bg-primary-50/50">
                            <p className="text-xs text-gray-600">رمز {LABELS[issued.kind]} (يظهر مرة واحدة فقط):</p>
                            <p className="text-3xl font-extrabold tracking-[0.3em] text-center text-gray-900 my-2" dir="ltr">{issued.code}</p>
                            <p className="text-xs text-gray-600 text-center">صالح حتى {formatDate(issued.expires)} · لمرة واحدة</p>
                            <div className="mt-3 flex flex-wrap gap-2 justify-center">
                                {wa && (
                                    <a href={`${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-green-700 text-white text-sm font-medium">
                                        <MessageCircle className="w-4 h-4" /> إرسال عبر واتساب
                                    </a>
                                )}
                                <button onClick={() => navigator.clipboard?.writeText(message).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-gray-700 text-sm font-medium ring-1 ring-gray-200">
                                    <Copy className="w-4 h-4" /> {copied ? 'نُسخ' : 'نسخ الرسالة'}
                                </button>
                                <button onClick={() => printSlip(message)}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-gray-700 text-sm font-medium ring-1 ring-gray-200">
                                    <Printer className="w-4 h-4" /> طباعة
                                </button>
                            </div>
                        </div>
                    )}

                    {data.events.length > 0 && (
                        <details className="mt-4 text-xs text-gray-600">
                            <summary className="cursor-pointer font-medium text-gray-600">سجل البوابة</summary>
                            <ul className="mt-2 space-y-1">
                                {data.events.map((e, i) => (
                                    <li key={i}>
                                        {formatDate(e.created_at)} · {LABELS[e.kind]}: {e.action_display}
                                        {e.staff && ` (${e.staff})`}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </>
            )}
        </div>
    );
}

/** A small slip to hand to the parent, in its own window so the page itself is not printed. */
function printSlip(message) {
    const w = window.open('', '_blank', 'width=420,height=560');
    if (!w) return;
    const doc = w.document;
    doc.title = 'رمز دخول البوابة';
    doc.documentElement.dir = 'rtl';
    doc.body.style.cssText = 'font-family: system-ui, sans-serif; padding: 24px; line-height: 2; white-space: pre-line;';
    doc.body.textContent = message;
    w.focus();
    w.print();
}
