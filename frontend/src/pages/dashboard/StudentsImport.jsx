/** Add many students from an Excel file: download the template, check the filled file, then save it whole. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FileCheck2, Upload } from 'lucide-react';
import api from '../../api';
import ExportButton from '../../components/common/ExportButton';
import { STUDENTS, countOf, errorText, formatDate } from '../../lib/format';

const card = 'bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6';

function Problems({ result }) {
    const hidden = result.error_count - result.errors.length;
    return (
        <section className={card}>
            <h2 className="font-bold text-red-700">أسطر تحتاج إلى تصحيح: {result.error_count}</h2>
            <p className="text-sm text-gray-600 mb-3">لم يُحفظ شيء. صحّح هذه الأسطر في ملفك واحفظه، ثم اختره من جديد.</p>
            <ul className="divide-y divide-gray-100 text-sm">
                {result.errors.map((e) => (
                    <li key={e.row} className="py-2">
                        <span className="font-bold text-gray-800">السطر {e.row}{e.name && ` · ${e.name}`}</span>
                        {e.messages.map((m) => <p key={m} className="text-gray-700">{m}</p>)}
                    </li>
                ))}
            </ul>
            {hidden > 0 && <p className="mt-3 text-sm text-gray-600">وغيرها {hidden}. تظهر بعد تصحيح هذه.</p>}
        </section>
    );
}

/** What the file will add, so a column read wrongly is seen before it is saved. */
function Summary({ result }) {
    const cell = 'px-3 py-2 text-right whitespace-nowrap';
    return (
        <>
            <ul className="space-y-1 text-sm text-gray-700">
                {result.grades.map((g) => <li key={g.name}>{g.name}: <b>{countOf(g.students, STUDENTS)}</b></li>)}
            </ul>
            <div className="mt-3 space-y-1 text-sm text-gray-600">
                {result.new_sections.length > 0 && <p>فصول تُضاف إلى صفوفها: {result.new_sections.join('، ')}.</p>}
                {result.made_codes > 0 && <p>بلا كود في الملف: {countOf(result.made_codes, STUDENTS)}. يعطيهم النظام أرقاماً متسلسلة.</p>}
                {result.unused.length > 0 && <p>أعمدة لا يقرؤها النظام: {result.unused.join('، ')}.</p>}
                {result.without_fees.length > 0 && (
                    <p className="text-amber-900">
                        لا توجد خطة رسوم لهذا العام في: {result.without_fees.join('، ')}. يُضاف طلابها بلا مطالبات مالية.
                        لتُنشأ مع الإضافة، أنشئ الخطة أولاً من الإعدادات ← خطط الرسوم.
                    </p>
                )}
            </div>
            <h3 className="mt-4 text-sm font-bold text-gray-800">أول الأسطر كما قُرئت</h3>
            <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="bg-gray-50 text-gray-600">
                            {['الكود', 'الطالب', 'الصف', 'ولي الأمر', 'هاتف ولي الأمر', 'تاريخ الميلاد'].map((h) => <th key={h} className={`${cell} font-medium`}>{h}</th>)}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-gray-800">
                        {result.preview.map((s) => (
                            <tr key={s.code}>
                                <td className={cell}><bdi>{s.code}</bdi></td>
                                <td className={cell}>{s.name}</td>
                                <td className={cell}>{s.grade}{s.section && ` (${s.section})`}</td>
                                <td className={cell}>{s.parent_name}</td>
                                <td className={cell}><bdi dir="ltr">{s.parent_phone}</bdi></td>
                                <td className={cell}>{s.birth_date ? formatDate(s.birth_date) : '-'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </>
    );
}

export default function StudentsImport() {
    const [file, setFile] = useState(null);
    const [result, setResult] = useState(null);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');

    const send = async (chosen, save) => {
        setBusy(save ? 'save' : 'check');
        setError('');
        try {
            setResult(await api.importStudents(chosen, save));
        } catch (err) {
            // The browser refuses to send a file changed on disk after it was chosen.
            setResult(null);
            setError(errorText(err, 'تعذرت قراءة الملف. اختره من جديد.'));
        } finally {
            setBusy('');
        }
    };
    const choose = (e) => {
        const chosen = e.target.files[0];
        e.target.value = ''; // so the same file, once corrected, can be chosen again
        if (!chosen) return;
        setFile(chosen);
        setResult(null);
        send(chosen, false);
    };

    return (
        <div className="space-y-6">
            <div className="flex items-start gap-3">
                <Link to="/dashboard/students" aria-label="العودة إلى قائمة الطلاب" className="p-2 rounded-lg hover:bg-gray-100">
                    <ArrowRight className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">إضافة طلاب من Excel</h1>
                    <p className="text-gray-600">أضف قائمة المدرسة مرة واحدة بدل إدخال الطلاب واحداً واحداً. يُقيدون في العام الدراسي الحالي.</p>
                </div>
            </div>

            {result?.saved ? (
                <section role="status" className={card}>
                    <h2 className="font-bold text-green-700 flex items-center gap-2"><FileCheck2 className="w-5 h-5" aria-hidden /> أُضيف {countOf(result.students, STUDENTS)} إلى العام <bdi>{result.year}</bdi></h2>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <Link to="/dashboard/students" className="px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium">عرض الطلاب</Link>
                        <Link to="/dashboard/students/missing" className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium">بيانات ناقصة</Link>
                        <button type="button" onClick={() => { setResult(null); setFile(null); }} className="px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium">إضافة ملف آخر</button>
                    </div>
                </section>
            ) : (
                <>
                    <section className={card}>
                        <ol className="space-y-6">
                            <li>
                                <h2 className="font-bold text-gray-800">1. جهّز الملف</h2>
                                <p className="text-sm text-gray-600 mb-3">
                                    نزّل النموذج واكتب كل طالب في سطر. المطلوب: اسم الطالب، والصف، وولي الأمر، وهاتفه. يمكنك أيضاً استعمال قائمتك إن كانت أعمدتها بهذه الأسماء.
                                </p>
                                <ExportButton label="تنزيل النموذج" load={() => api.studentsTemplate()} />
                            </li>
                            <li>
                                <h2 className="font-bold text-gray-800">2. اختر الملف بعد تعبئته</h2>
                                <p className="text-sm text-gray-600 mb-3">يُفحص الملف أولاً ويُعرض ما فيه. لا يُحفظ شيء حتى توافق.</p>
                                <label data-write className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium cursor-pointer focus-within:ring-2 focus-within:ring-primary-500/40">
                                    <Upload className="w-5 h-5" aria-hidden /> {file ? 'اختيار ملف آخر' : 'اختيار الملف'}
                                    <input type="file" accept=".xlsx" onChange={choose} disabled={!!busy} className="sr-only" />
                                </label>
                                {file && <p className="mt-2 text-sm text-gray-600"><bdi>{file.name}</bdi></p>}
                                {busy === 'check' && <p role="status" className="mt-2 text-sm text-gray-600">جارٍ فحص الملف…</p>}
                                {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
                            </li>
                        </ol>
                    </section>

                    {result && (result.error_count > 0 ? <Problems result={result} /> : (
                        <section className={card}>
                            <h2 className="font-bold text-gray-800 mb-2">3. راجع ثم أضف: {countOf(result.students, STUDENTS)}</h2>
                            <Summary result={result} />
                            <button data-write type="button" onClick={() => send(file, true)} disabled={!!busy}
                                className="mt-4 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">
                                {busy === 'save' ? 'جارٍ الإضافة…' : 'إضافة الطلاب'}
                            </button>
                        </section>
                    ))}
                </>
            )}
        </div>
    );
}
