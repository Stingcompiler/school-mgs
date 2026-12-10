/** A family's home page, fees and receipts. */
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Award, CheckCircle2, ChevronLeft, FileText, Printer, Wallet } from 'lucide-react';
import portalApi from './api';
import { formatDate, formatMoney } from '../lib/format';
import { useTitle, Spinner, Money, ContactSchool, NotifyCard } from './shared';

export function PortalHome() {
    const { school, theme, me, signOut } = useOutletContext();
    useTitle(`الرئيسية · ${school.name}`);
    return (
        <div className="space-y-5">
            <h1 className="text-xl font-extrabold text-gray-900">مرحباً{me.name ? ` ${me.name}` : ''}</h1>
            {me.students.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-500">
                    لا يوجد طلاب مرتبطون بهذا الحساب. تأكد مع المدرسة من رقم الهاتف المسجّل في ملف الطالب.
                </div>
            ) : me.students.map((s) => {
                const e = s.enrollment;
                const fees = me.can_see_fees && e;
                const overdue = fees && Number(e.overdue) > 0;
                const base = `/portal/${school.slug}/students/${s.id}`;
                return (
                    <div key={s.id} className="bg-white rounded-3xl shadow-sm p-5">
                        <div className="flex items-start gap-3">
                            <span className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-bold shrink-0" style={{ background: theme.main }}>
                                {s.name.trim()[0]}
                            </span>
                            <span className="flex-1 min-w-0">
                                <span className="block font-bold text-gray-900">{s.name}</span>
                                <span className="block text-sm text-gray-500">
                                    {e ? `${e.grade} · ${e.year}` : 'لا يوجد قيد'} · <span dir="ltr">{s.student_code}</span>
                                </span>
                            </span>
                        </div>
                        {fees && (
                            <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                                <div className="rounded-2xl bg-gray-50 p-3">
                                    <p className="text-gray-500">المدفوع</p>
                                    <Money value={e.total_paid} className="font-bold text-gray-800" />
                                </div>
                                <div className="rounded-2xl bg-gray-50 p-3">
                                    <p className="text-gray-500">المتبقي</p>
                                    <Money value={e.remaining} className={`font-bold ${Number(e.remaining) > 0 ? 'text-gray-800' : 'text-green-700'}`} />
                                </div>
                            </div>
                        )}
                        {overdue && (
                            <p className="mt-3 flex items-center gap-2 text-sm font-bold text-red-700 bg-red-50 rounded-2xl px-3 py-2">
                                <AlertTriangle className="w-4 h-4 shrink-0" /> متأخر السداد: <Money value={e.overdue} />
                            </p>
                        )}
                        {fees && Number(e.remaining) <= 0 && Number(e.total_charges) > 0 && (
                            <p className="mt-3 flex items-center gap-2 text-sm font-bold text-green-700">
                                <CheckCircle2 className="w-4 h-4" /> رسوم هذا العام مسددة بالكامل
                            </p>
                        )}
                        <div className={`mt-4 grid gap-2 ${me.can_see_fees ? 'grid-cols-2' : 'grid-cols-1'}`}>
                            {me.can_see_fees && (
                                <Link to={base} className="inline-flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-sm text-white" style={{ background: theme.main }}>
                                    <Wallet className="w-4 h-4" /> الرسوم والإيصالات
                                </Link>
                            )}
                            <Link to={`${base}/results`} className="inline-flex items-center justify-center gap-2 py-3 rounded-2xl font-bold text-sm ring-1 ring-gray-200 text-gray-800">
                                <Award className="w-4 h-4" style={{ color: theme.main }} /> النتائج
                            </Link>
                        </div>
                    </div>
                );
            })}

            <NotifyCard theme={theme} />
            <ContactSchool school={school} />

            <div className="text-center print:hidden">
                <button onClick={() => signOut(true)} className="text-sm text-gray-500 underline">تسجيل الخروج من كل الأجهزة</button>
            </div>
        </div>
    );
}

const chargeState = (c) => {
    if (Number(c.remaining) <= 0) return { label: 'مسدد', cls: 'bg-green-50 text-green-700' };
    if (c.overdue) return { label: 'متأخر', cls: 'bg-red-50 text-red-700' };
    if (Number(c.paid) > 0) return { label: 'مسدد جزئياً', cls: 'bg-amber-50 text-amber-700' };
    return { label: 'مستحق', cls: 'bg-gray-100 text-gray-600' };
};

export function PortalFees() {
    const { school, theme } = useOutletContext();
    const { studentId } = useParams();
    const [enrollmentId, setEnrollmentId] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    useTitle(`الرسوم · ${school.name}`);

    useEffect(() => {
        setError('');
        portalApi.fees(studentId, enrollmentId).then(setData).catch((e) => setError(e.message));
    }, [studentId, enrollmentId]);

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!data) return <Spinner />;
    const e = data.enrollment;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرئيسية
            </Link>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-xl font-extrabold text-gray-900">{data.student.name}</h1>
                    {e && <p className="text-gray-500">{e.grade} · {e.status_display}</p>}
                </div>
                <Link to={`/portal/${school.slug}/students/${studentId}/results`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                    <Award className="w-4 h-4" style={{ color: theme.main }} /> النتائج
                </Link>
                {data.enrollments.length > 1 && (
                    <select value={e?.id || ''} onChange={(ev) => setEnrollmentId(ev.target.value)} aria-label="العام الدراسي"
                        className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white">
                        {data.enrollments.map((x) => <option key={x.id} value={x.id}>{x.year}{x.is_current ? ' (الحالي)' : ''}</option>)}
                    </select>
                )}
            </div>

            {!e ? (
                <p className="bg-white rounded-3xl p-8 text-center text-gray-500">لا يوجد قيد دراسي لهذا الطالب بعد.</p>
            ) : (
                <>
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        {[['المطلوب', e.totals.total_charges, 'text-gray-800'], ['المدفوع', e.totals.total_paid, 'text-green-700'],
                            ['المتبقي', e.totals.remaining, Number(e.totals.remaining) > 0 ? 'text-red-700' : 'text-green-700']].map(([label, value, cls]) => (
                            <div key={label} className="bg-white rounded-2xl shadow-sm p-3 sm:p-4">
                                <p className="text-xs sm:text-sm text-gray-500">{label}</p>
                                <p className={`mt-1 font-extrabold text-sm sm:text-lg ${cls}`}>{formatMoney(value)}</p>
                            </div>
                        ))}
                    </div>
                    <p className="text-xs text-gray-500 -mt-2">المبالغ بالجنيه السوداني، العام الدراسي {e.year}.</p>

                    <section className="bg-white rounded-3xl shadow-sm overflow-hidden">
                        <h2 className="px-5 pt-5 pb-3 font-bold text-gray-900">الأقساط والرسوم</h2>
                        {e.charges.length === 0 ? <p className="px-5 pb-5 text-gray-500">لا توجد رسوم مسجلة.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {e.charges.map((c) => {
                                    const st = chargeState(c);
                                    return (
                                        <li key={c.id} className="px-5 py-4">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-gray-800">{c.description}</p>
                                                    <p className="text-xs text-gray-500 mt-0.5">
                                                        {c.due_date ? `يستحق في ${formatDate(c.due_date)}` : 'بلا موعد محدد'}
                                                        {Number(c.discount) > 0 && ` · خصم ${formatMoney(c.discount)}`}
                                                    </p>
                                                </div>
                                                <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${st.cls}`}>{st.label}</span>
                                            </div>
                                            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600">
                                                <span>المبلغ: <b className="text-gray-800">{formatMoney(c.net)}</b></span>
                                                <span>المدفوع: <b className="text-gray-800">{formatMoney(c.paid)}</b></span>
                                                {Number(c.remaining) > 0 && <span>المتبقي: <b className={c.overdue ? 'text-red-700' : 'text-gray-800'}>{formatMoney(c.remaining)}</b></span>}
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>

                    <section className="bg-white rounded-3xl shadow-sm overflow-hidden">
                        <h2 className="px-5 pt-5 pb-3 font-bold text-gray-900">الإيصالات</h2>
                        {e.receipts.length === 0 ? <p className="px-5 pb-5 text-gray-500">لا توجد إيصالات في هذا العام.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {e.receipts.map((r) => (
                                    <li key={r.id}>
                                        <Link to={`/portal/${school.slug}/receipts/${r.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-gray-50">
                                            <FileText className="w-5 h-5 shrink-0" style={{ color: theme.main }} />
                                            <span className="flex-1 min-w-0">
                                                <span className={`block font-bold ${r.voided ? 'text-gray-400 line-through' : 'text-gray-800'}`}>
                                                    {formatMoney(r.amount)} ج.س
                                                </span>
                                                <span className="block text-xs text-gray-500">{formatDate(r.paid_at)} · {r.method_display}</span>
                                            </span>
                                            {r.voided && <span className="text-xs font-bold text-red-600">ملغى</span>}
                                            <ChevronLeft className="w-5 h-5 text-gray-400" />
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                    <ContactSchool school={school} />
                </>
            )}
        </div>
    );
}

export function PortalReceipt() {
    const { school } = useOutletContext();
    const { receiptId } = useParams();
    const [r, setR] = useState(null);
    const [error, setError] = useState('');
    useTitle(`إيصال · ${school.name}`);
    useEffect(() => { portalApi.receipt(receiptId).then(setR).catch((e) => setError(e.message)); }, [receiptId]);

    if (error) return <p className="bg-white rounded-3xl p-8 text-center text-red-600">{error}</p>;
    if (!r) return <Spinner />;
    const Row = ({ label, value }) => (
        <div className="flex justify-between gap-4 py-2 border-b border-gray-100 text-sm">
            <span className="text-gray-500">{label}</span><span className="font-medium text-gray-800 text-left">{value}</span>
        </div>
    );
    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between print:hidden">
                <button onClick={() => window.history.back()} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                    <ArrowRight className="w-4 h-4" /> رجوع
                </button>
                <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white shadow-sm text-sm font-bold text-gray-700">
                    <Printer className="w-4 h-4" /> طباعة
                </button>
            </div>
            <div className="relative overflow-hidden bg-white rounded-3xl shadow-sm p-6 sm:p-8 print:shadow-none print:border print:border-gray-800">
                {r.voided && (
                    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="-rotate-12 border-4 border-red-500/60 text-red-500/60 text-5xl font-extrabold px-6 py-2 rounded-2xl">ملغى</span>
                    </div>
                )}
                <div className="text-center border-b-2 border-gray-800 pb-4 mb-4">
                    <p className="text-lg font-bold">{r.school.name}</p>
                    <p className="font-bold mt-1">إيصال استلام مبلغ</p>
                    <p className="font-mono text-[11px] text-gray-500 mt-2 break-all">رقم الإيصال: {r.receipt_number}</p>
                </div>
                {r.voided && (
                    <p className="mb-3 text-sm font-bold text-red-700 bg-red-50 rounded-xl px-3 py-2">
                        هذا الإيصال ملغى بتاريخ {formatDate(r.voided_at)}، ولا يُحتسب مبلغه. للاستفسار تواصل مع المدرسة.
                    </p>
                )}
                <Row label="اسم الطالب" value={r.student_name} />
                <Row label="العام / الصف" value={`${r.year} — ${r.grade}`} />
                <Row label="تاريخ الدفع" value={formatDate(r.paid_at)} />
                <Row label="طريقة الدفع" value={r.method_display + (r.reference ? ` (${r.reference})` : '')} />
                <div className="my-4 p-4 rounded-2xl bg-gray-50 text-center">
                    <p className="text-sm text-gray-500">مبلغ هذه الدفعة</p>
                    <p className="text-3xl font-extrabold text-gray-900">{formatMoney(r.amount)} ج.س</p>
                </div>
                {r.allocations.length > 0 && (
                    <div className="mb-3">
                        <p className="text-sm font-bold text-gray-700 mb-1">سُدد عن:</p>
                        {r.allocations.map((a, i) => (
                            <div key={i} className="flex justify-between text-sm py-1"><span>{a.description}</span><span>{formatMoney(a.amount)}</span></div>
                        ))}
                    </div>
                )}
                <Row label="إجمالي المدفوع للعام عند الإصدار" value={`${formatMoney(r.total_paid)} ج.س`} />
                <Row label="المتبقي للعام عند الإصدار" value={`${formatMoney(r.remaining_amount)} ج.س`} />
            </div>
        </div>
    );
}
