/** A family's home page, fees and receipts. */
import { useEffect, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowRight, Award, ChevronLeft, FileText, Printer } from 'lucide-react';
import AttendanceSummary from '../components/students/AttendanceSummary';
import FeeSummary from '../components/common/FeeSummary';
import portalApi from './api';
import LoadError from '../components/common/LoadError';
import { formatDate, formatMoney } from '../lib/format';
import { amountInWords } from '../lib/amountWords';
import { useTitle, Spinner, Money, ContactSchool } from './shared';
import { LatestAnnouncements } from './AnnouncementPages';

export function PortalHome() {
    const { school, me, signOut } = useOutletContext();
    useTitle(`الرئيسية · ${school.name}`);
    const studentAccount = me.kind === 'student';
    // Several children: one figure for the family before the per-child details.
    const withFees = me.can_see_fees ? me.students.filter((s) => s.enrollment?.remaining !== undefined) : [];
    const familyRemaining = withFees.reduce((sum, s) => sum + Number(s.enrollment.remaining), 0);
    const familyOverdue = withFees.reduce((sum, s) => sum + Number(s.enrollment.overdue || 0), 0);
    return (
        <div className="space-y-5">
            <h1 className="text-xl font-extrabold text-gray-900">{studentAccount ? 'ملفي الدراسي' : 'متابعة الأبناء'}</h1>
            <LatestAnnouncements data={me.announcements} slug={school.slug} />
            {withFees.length > 1 && (
                <section className="rounded-3xl bg-white p-4 shadow-sm">
                    <p className="text-sm text-gray-700">المتبقي على الأبناء لهذا العام</p>
                    <Money value={familyRemaining} className="text-2xl font-bold text-gray-900" />
                    {familyOverdue > 0 && <p className="mt-1 text-sm text-red-700">منه متأخر السداد: <Money value={familyOverdue} /></p>}
                </section>
            )}
            {me.students.length === 0 ? (
                <p className="py-6 text-gray-600">لا يظهر أي طالب في حسابك. اطلب من المدرسة مراجعة رقم هاتف ولي الأمر في ملف الطالب.</p>
            ) : (
                <div className="divide-y divide-gray-200 border-y border-gray-200">
                    {me.students.map((s) => {
                        const e = s.enrollment;
                        const base = `/portal/${school.slug}/students/${s.id}`;
                        const resultLink = <Link className={studentAccount ? 'inline-block mt-3 rounded-lg bg-primary-700 px-4 py-2.5 font-bold text-white' : 'inline-block py-2 font-bold text-primary-700 underline'} to={`${base}/results`}>
                            {studentAccount ? 'عرض نتائجي' : `نتائج ${s.name}`}
                        </Link>;
                        return (
                            <section key={s.id} className="py-5">
                                <h2 className="text-lg font-bold text-gray-900">{s.name}</h2>
                                <p className="text-sm text-gray-600">{e ? `${e.grade} · ${e.year}` : 'لا يوجد قيد'} · <bdi>{s.student_code}</bdi></p>
                                {(s.certificate?.registered_on || s.certificate?.seat_number) && (
                                    <div className="mt-3 rounded-2xl bg-white p-3 text-sm text-gray-800 shadow-sm">
                                        <p className="font-bold">سجّلته المدرسة لامتحان الشهادة{s.certificate.registered_on && <> في <bdi>{formatDate(s.certificate.registered_on)}</bdi></>}</p>
                                        <p>{s.certificate.seat_number ? <>رقم الجلوس: <bdi className="font-bold">{s.certificate.seat_number}</bdi></> : 'لم يصل رقم الجلوس بعد.'}</p>
                                        {s.certificate.center && <p>مركز الامتحان: {s.certificate.center}</p>}
                                    </div>
                                )}
                                {s.attendance && <div className="mt-3 rounded-2xl bg-white p-3 shadow-sm"><AttendanceSummary data={s.attendance} showToday /></div>}
                                {studentAccount && <div>{resultLink}</div>}
                                {me.can_see_fees && e && (
                                    <dl className="mt-3 text-sm">
                                        <div className="flex flex-wrap items-baseline gap-x-3">
                                            <dt>المتبقي لهذا العام</dt>
                                            <dd><Money value={e.remaining} className="text-xl font-bold text-gray-900" /></dd>
                                        </div>
                                        {Number(e.overdue) > 0 && <div className="flex gap-2 mt-1 text-red-700">
                                            <dt>منه متأخر السداد</dt><dd><Money value={e.overdue} /></dd>
                                        </div>}
                                        {e.next_due && <div className="flex flex-wrap gap-x-2 mt-1 text-gray-800">
                                            <dt>القسط القادم</dt>
                                            <dd><Money value={e.next_due.amount} className="font-bold" />{e.next_due.date && <> قبل <bdi>{formatDate(e.next_due.date)}</bdi></>}
                                                <span className="text-gray-600"> · {e.next_due.description}</span></dd>
                                        </div>}
                                        <div className="flex gap-2 mt-1 text-gray-600"><dt>المدفوع</dt><dd><Money value={e.total_paid} /></dd></div>
                                        {Number(e.remaining) <= 0 && Number(e.total_charges) > 0 && <div className="mt-1 text-green-700"><dt className="sr-only">حالة الرسوم</dt><dd>رسوم هذا العام مسددة بالكامل</dd></div>}
                                    </dl>
                                )}
                                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                                    {me.can_see_fees && e?.latest_receipt_id && <Link to={`/portal/${school.slug}/receipts/${e.latest_receipt_id}`} className="rounded-lg bg-primary-700 px-4 py-2.5 font-bold text-white">عرض آخر إيصال</Link>}
                                    {me.can_see_fees && <Link to={base} className="py-2 font-medium text-primary-700 underline">{e?.latest_receipt_id ? 'تفاصيل الرسوم' : 'الرسوم والإيصالات'}</Link>}
                                    {!studentAccount && resultLink}
                                    {s.timetable && <Link to={`${base}/timetable`} className="py-2 font-medium text-primary-700 underline">جدول الحصص</Link>}
                                </div>
                            </section>
                        );
                    })}
                </div>
            )}
            <ContactSchool school={school} />

            <div className="text-center print:hidden">
                <button onClick={() => signOut(true)} className="text-sm text-gray-600 underline">تسجيل الخروج من كل الأجهزة</button>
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
    const [attempt, setAttempt] = useState(0);
    useTitle(`الرسوم · ${school.name}`);

    useEffect(() => {
        setError('');
        portalApi.fees(studentId, enrollmentId).then(setData).catch((e) => setError(e.message));
    }, [studentId, enrollmentId, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;;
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
                    {e && <p className="text-gray-600">{e.grade} · {e.status_display}</p>}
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
                <p className="bg-white rounded-3xl p-8 text-center text-gray-600">لا يوجد قيد لهذا الطالب بعد.</p>
            ) : (
                <>
                    <FeeSummary totals={e.totals} />
                    <p className="text-sm text-gray-600 -mt-2">العام الدراسي <bdi>{e.year}</bdi></p>

                    {e.pending_transfers?.length > 0 && (
                        <section className="bg-white rounded-3xl shadow-sm px-5 py-4">
                            <h2 className="font-bold text-gray-900">تحويلات بانتظار تأكيد المدرسة</h2>
                            <ul className="mt-2 divide-y divide-gray-100 text-sm text-gray-700">
                                {e.pending_transfers.map((t) => (
                                    <li key={t.id} className="py-2">
                                        <b className="text-gray-900">{formatMoney(t.amount)} ج.س</b> · {t.method_display} <bdi dir="ltr" className="break-all">{t.reference}</bdi> · {formatDate(t.sent_on)}
                                    </li>
                                ))}
                            </ul>
                            <p className="mt-1 text-sm text-gray-600">يصدر الإيصال ويُخصم المبلغ من المتبقي بعد أن تجده المدرسة في حسابها.</p>
                        </section>
                    )}

                    <section className="bg-white rounded-3xl shadow-sm overflow-hidden">
                        <h2 className="px-5 pt-5 pb-3 font-bold text-gray-900">الأقساط والرسوم</h2>
                        {e.charges.length === 0 ? <p className="px-5 pb-5 text-gray-600">لا توجد رسوم مسجلة.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {e.charges.map((c) => {
                                    const st = chargeState(c);
                                    return (
                                        <li key={c.id} className="px-5 py-4">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-gray-800">{c.description}</p>
                                                    <p className="text-xs text-gray-600 mt-0.5">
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
                        {e.receipts.length === 0 ? <p className="px-5 pb-5 text-gray-600">لا توجد إيصالات في هذا العام.</p> : (
                            <ul className="divide-y divide-gray-100">
                                {e.receipts.map((r) => (
                                    <li key={r.id}>
                                        <Link to={`/portal/${school.slug}/receipts/${r.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-gray-50">
                                            <FileText className="w-5 h-5 shrink-0" style={{ color: theme.main }} />
                                            <span className="flex-1 min-w-0">
                                                <span className={`block font-bold ${r.voided ? 'text-gray-600 line-through' : 'text-gray-800'}`}>
                                                    {formatMoney(r.amount)} ج.س
                                                </span>
                                                <span className="block text-xs text-gray-600">إيصال رقم <bdi dir="ltr">{r.number}</bdi> · {formatDate(r.paid_at)} · {r.method_display}</span>
                                            </span>
                                            {r.voided && <span className="text-xs font-bold text-red-600">ملغى</span>}
                                            <ChevronLeft className="w-5 h-5 text-gray-600" />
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
    const [attempt, setAttempt] = useState(0);
    useTitle(`إيصال · ${school.name}`);
    useEffect(() => {
        setError('');
        portalApi.receipt(receiptId).then(setR).catch((e) => setError(e.message));
    }, [receiptId, attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;;
    if (!r) return <Spinner />;
    const Row = ({ label, value }) => (
        <div className="flex justify-between gap-4 py-2 border-b border-gray-100 text-sm">
            <span className="text-gray-600">{label}</span><span className="font-medium text-gray-800 text-left">{value}</span>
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
                    {(r.school.address || r.school.phone) && (
                        <p className="text-sm text-gray-700 print:text-black">
                            {r.school.address}{r.school.address && r.school.phone && ' · '}{r.school.phone && <bdi dir="ltr">{r.school.phone}</bdi>}
                        </p>
                    )}
                    <p className="font-bold mt-1">إيصال استلام مبلغ</p>
                    <p className="text-sm text-gray-600 mt-2 print:text-black">رقم الإيصال: <bdi className="font-bold text-gray-900" dir="ltr">{r.number}</bdi></p>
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
                    <p className="text-sm text-gray-600">مبلغ هذه الدفعة</p>
                    <p className="text-3xl font-extrabold text-gray-900">{formatMoney(r.amount)} ج.س</p>
                    <p className="mt-1 text-sm text-gray-800">{amountInWords(r.amount)}</p>
                </div>
                {r.allocations.length > 0 && (
                    <div className="mb-3">
                        <p className="text-sm font-bold text-gray-700 mb-1">سُدد عن:</p>
                        {r.allocations.map((a, i) => (
                            <div key={i} className="flex justify-between text-sm py-1"><span>{a.description}</span><span>{formatMoney(a.amount)}</span></div>
                        ))}
                    </div>
                )}
                <Row label="المدفوع للعام حتى هذا الإيصال" value={`${formatMoney(r.total_paid)} ج.س`} />
                <Row label="المتبقي للعام بعد هذا الإيصال" value={`${formatMoney(r.remaining_amount)} ج.س`} />
            </div>
        </div>
    );
}
