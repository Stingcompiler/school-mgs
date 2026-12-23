/** One transfer certificate or enrolment letter, laid out for printing, signing and stamping. */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Ban, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import api from '../../api';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { OUTCOME_LABELS, errorText, formatDate, formatMark, formatMoney } from '../../lib/format';

const GENDERS = { m: 'ذكر', f: 'أنثى' };
// Schools name grades both «الصف الأول» and «الأول الابتدائي».
const inGrade = (name) => (name.startsWith('الصف') ? name : `الصف ${name}`);

const Line = ({ label, children }) => (children ? (
    <div className="py-1.5 grid grid-cols-[9rem_1fr] gap-3 border-b border-gray-200">
        <dt className="text-gray-600 print:text-black">{label}</dt><dd className="font-bold text-gray-900">{children}</dd>
    </div>
) : null);

function Identity({ data: { student: s, joined_on: joinedOn } }) {
    return (
        <>
            <Line label="الاسم">{s.name}</Line>
            <Line label="كود الطالب"><bdi>{s.code}</bdi></Line>
            <Line label="النوع">{GENDERS[s.gender]}</Line>
            <Line label="تاريخ الميلاد">{s.birth_date && <bdi>{formatDate(s.birth_date)}</bdi>}</Line>
            <Line label={s.id_document}>{s.id_number && <bdi>{s.id_number}</bdi>}</Line>
            <Line label="ولي الأمر">{s.parent_name}</Line>
            <Line label="تاريخ الالتحاق">{joinedOn && <bdi>{formatDate(joinedOn)}</bdi>}</Line>
        </>
    );
}

function Transfer({ letter, data }) {
    const female = data.student.gender === 'f';
    const cell = 'border border-gray-400 px-2 py-1.5 text-right';
    return (
        <>
            <p>
                تشهد إدارة {data.school.name} بأن {female ? 'الطالبة الموضحة بياناتها' : 'الطالب الموضحة بياناته'} أدناه {female ? 'كانت مقيدة' : 'كان مقيداً'} بالمدرسة
                في {inGrade(data.class_name)}{data.track && ` (${data.track})`} للعام الدراسي <bdi>{data.year}</bdi>، وأن آخر يوم {female ? 'لها' : 'له'} فيها <bdi>{formatDate(letter.left_on)}</bdi>.
            </p>
            <dl>
                <Identity data={data} />
                <Line label="المدرسة السابقة">{data.student.previous_school}</Line>
                <Line label="المنقول إليها">{letter.addressed_to}</Line>
                <Line label="سبب النقل">{letter.note}</Line>
                {data.certificate?.registered_on && (
                    <Line label="امتحان الشهادة">
                        سُجّل من هذه المدرسة في <bdi>{formatDate(data.certificate.registered_on)}</bdi>{data.certificate.seat_number && <>، رقم الجلوس <bdi>{data.certificate.seat_number}</bdi></>}
                    </Line>
                )}
                {data.remaining !== undefined && (
                    <Line label="الموقف المالي">{Number(data.remaining) > 0 ? <>المتبقي من الرسوم <bdi>{formatMoney(data.remaining)}</bdi> ج.س</> : 'لا رسوم متبقية حتى تاريخ الشهادة'}</Line>
                )}
            </dl>
            <div className="break-inside-avoid">
                <h3 className="mb-2 font-bold">الأعوام الدراسية في المدرسة</h3>
                <table className="w-full text-sm border-collapse">
                    <thead><tr>{['العام', 'الصف', 'الحالة', 'النتيجة'].map((h) => <th key={h} className={cell}>{h}</th>)}</tr></thead>
                    <tbody>
                        {data.years.map((y) => (
                            <tr key={y.year}>
                                <td className={`${cell} whitespace-nowrap`}><bdi>{y.year}</bdi></td>
                                <td className={cell}>{y.class_name}{y.track && ` (${y.track})`}</td>
                                <td className={cell}>{y.status}</td>
                                <td className={cell}>{y.result ? <>{y.result.exam}: {OUTCOME_LABELS[y.result.outcome].label}{y.result.outcome !== 'incomplete' && y.result.percentage && <> <bdi dir="ltr">{formatMark(y.result.percentage)}%</bdi></>}</> : 'لا نتيجة منشورة'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </>
    );
}

function Enrolment({ letter, data }) {
    const female = data.student.gender === 'f';
    return (
        <>
            <p className="font-bold">إلى: {letter.addressed_to || 'من يهمه الأمر'}</p>
            <p>السلام عليكم ورحمة الله وبركاته،</p>
            <p>
                نفيدكم بأن {female ? 'الطالبة الموضحة بياناتها أدناه مقيدة' : 'الطالب الموضحة بياناته أدناه مقيد'} لدينا في {inGrade(data.class_name)}{data.track && ` (${data.track})`} للعام
                الدراسي <bdi>{data.year}</bdi> حتى تاريخ هذا الخطاب.
            </p>
            <dl><Identity data={data} /></dl>
            <p>صدر هذا الخطاب بناءً على الطلب{letter.note && `، لغرض: ${letter.note}`}.</p>
        </>
    );
}

/** Lets whoever receives the paper see what the school recorded (site/VerifyLetter). */
function CheckCode({ code }) {
    const [image, setImage] = useState('');
    const page = `${window.location.host}/verify`;
    const shown = `${code.slice(0, 5)}-${code.slice(5)}`;
    useEffect(() => {
        QRCode.toDataURL(`${window.location.origin}/verify#${shown}`, { margin: 1, width: 192 }).then(setImage).catch(() => {}); // the typed code still works
    }, [shown]);
    return (
        <div className="flex items-center gap-3 border-t border-gray-300 pt-3 text-sm break-inside-avoid">
            {image && <img src={image} alt="" className="h-20 w-20" />}
            <p>للتحقق من صدور هذه الورقة امسح المربع، أو افتح <bdi dir="ltr" className="font-bold">{page}</bdi> واكتب الرمز <bdi dir="ltr" className="font-bold tracking-wider">{shown}</bdi></p>
        </div>
    );
}

export default function LetterView() {
    const { hasRole } = useAuth();
    const { id } = useParams();
    const [letter, setLetter] = useState(null);
    const [failed, setFailed] = useState('');
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const load = () => {
        setFailed('');
        api.getLetter(id).then(setLetter).catch((err) => setFailed(errorText(err, 'تعذر تحميل الورقة')));
    };
    useEffect(() => { setLetter(null); load(); }, [id]);

    const voidIt = async (reason) => {
        setBusy(true);
        setError('');
        try {
            setLetter(await api.voidLetter(id, reason));
            setAsking(false);
        } catch (err) {
            setError(errorText(err, 'تعذر الإلغاء'));
        } finally {
            setBusy(false);
        }
    };

    if (failed) return <LoadError message={failed} onRetry={load} />;
    if (!letter) return <p role="status" className="text-gray-600">جارٍ التحميل…</p>;

    const { data } = letter;
    const isTransfer = letter.kind === 'transfer';
    return (
        <div className="max-w-3xl mx-auto space-y-4">
            <ConfirmDialog isOpen={asking} onClose={() => setAsking(false)} onConfirm={voidIt} busy={busy} error={error} isDestructive
                title={`إلغاء ${letter.kind_display} رقم ${letter.number}`} reasonLabel="سبب الإلغاء" confirmLabel={isTransfer ? 'إلغاء الشهادة' : 'إلغاء الخطاب'}
                message={`تبقى الورقة برقمها في السجل مختومة «ملغاة».${letter.closed_enrollment ? ' ويعود الطالب مقيداً في صفه.' : ''} إن سُلّمت النسخة المطبوعة فاستردّها.`} />

            <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <Link to={`/dashboard/students/${letter.student}/letters`} className="inline-flex items-center gap-2 text-gray-600 hover:text-gray-800">
                    <ArrowRight className="w-5 h-5" aria-hidden /> أوراق الطالب
                </Link>
                <div className="flex flex-wrap gap-2">
                    {!letter.voided_at && hasRole('admin') && (
                        <button data-write onClick={() => { setError(''); setAsking(true); }} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white text-red-700 font-medium ring-1 ring-red-200">
                            <Ban className="w-4 h-4" aria-hidden /> إلغاء
                        </button>
                    )}
                    <button onClick={() => window.print()} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium">
                        <Printer className="w-4 h-4" aria-hidden /> طباعة
                    </button>
                </div>
            </div>
            {letter.voided_at && (
                <p className="p-4 rounded-xl bg-red-50 text-red-800 text-sm">ألغاها <bdi>{letter.voided_by}</bdi> في <bdi>{formatDate(letter.voided_at)}</bdi>. السبب: {letter.void_reason}</p>
            )}

            <article className="relative overflow-hidden bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 sm:p-8 print:shadow-none print:ring-0 print:rounded-none print:px-1 print:py-0 space-y-5 leading-relaxed text-gray-900">
                {letter.voided_at && (
                    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="-rotate-12 border-4 border-red-500/60 text-red-500/60 text-6xl font-extrabold px-8 py-2 rounded-2xl">ملغاة</span>
                    </div>
                )}
                <header className="text-center border-b-2 border-gray-800 pb-4">
                    {letter.logo && <img src={letter.logo} alt="" className="mx-auto mb-2 h-16 w-auto object-contain" />}
                    <h1 className="text-xl font-bold">{data.school.name}</h1>
                    <p className="text-sm text-gray-700 print:text-black">{data.school.address}{data.school.address && data.school.phone && ' · '}{data.school.phone && <bdi dir="ltr">{data.school.phone}</bdi>}</p>
                </header>
                <div className="flex justify-between text-sm"><span>الرقم: <bdi className="font-bold">{letter.number}</bdi></span><span>التاريخ: <bdi className="font-bold">{formatDate(letter.issued_at)}</bdi></span></div>
                <h2 className="text-center text-lg font-bold">{letter.kind_display}</h2>
                {isTransfer ? <Transfer letter={letter} data={data} /> : <Enrolment letter={letter} data={data} />}
                <footer className="pt-6 grid grid-cols-2 gap-x-8 gap-y-14 text-sm break-inside-avoid">
                    <p>مدير المدرسة: ..............................</p>
                    <p>ختم المدرسة:</p>
                    {isTransfer && <p className="col-span-2">اعتماد إدارة التعليم (إن طُلب): ..............................</p>}
                </footer>
                {letter.code && <CheckCode code={letter.code} />}
            </article>
            <p className="text-sm text-gray-600 print:hidden">الصياغة من المدرسة وليست استمارة رسمية. إن كانت إدارة التعليم تطلب استمارتها، فانقل البيانات من هنا إليها.</p>
        </div>
    );
}
