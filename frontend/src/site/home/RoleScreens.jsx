import { useState } from 'react';
import {
    Banknote, BookOpenCheck, ClipboardCheck, GraduationCap, Layers, LayoutDashboard, UserPlus, Users,
} from 'lucide-react';
import { formatMoney } from '../../lib/format';
import { SAMPLE_NOTE, SAMPLE_PHONE } from './Hero';

/*
 * Each role opens on its own work. These are drawings of the real screens
 * (same labels), filled with made-up data and marked as such.
 */

const money = (v) => `${formatMoney(v)} ج.س`;

function Frame({ title, subtitle, children }) {
    return (
        <div className="rounded-2xl bg-white ring-1 ring-gray-200 shadow-sm overflow-hidden">
            <div className="flex items-baseline justify-between gap-3 border-b border-gray-200 px-5 py-3">
                <p className="font-bold text-gray-900">{title}</p>
                <p className="text-xs text-gray-600">{subtitle}</p>
            </div>
            <div className="px-5 py-4 text-sm">{children}</div>
        </div>
    );
}

const Line = ({ label, value, strong, tone = 'text-gray-900' }) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-gray-100 py-2 last:border-0">
        <span className="text-gray-700">{label}</span>
        <span className={`${strong ? 'font-bold' : ''} ${tone}`}>{value}</span>
    </div>
);

function Accountant() {
    return (
        <Frame title="إيصالات اليوم" subtitle="المالية">
            <Line label="نقداً (3 إيصالات)" value={money(450000)} />
            <Line label="بنكك (4 إيصالات)" value={money(1050000)} />
            <Line label="تحويل بنكي (إيصالان)" value={money(225000)} />
            <Line label="المجموع (9 إيصالات)" value={money(1725000)} strong tone="text-primary-700" />
            <p className="mt-4 font-bold text-gray-900">أعلى المتأخرات · حسب الأسرة</p>
            <Line label="أحمد عثمان وآمنة حسن" value={money(705000)} strong tone="text-red-700" />
            <Line label="مصعب علي" value={money(600000)} strong tone="text-red-700" />
        </Frame>
    );
}

function Teacher() {
    const rows = [['آمنة حسن', '86'], ['مصعب علي', '73'], ['هبة الفاتح', 'غ'], ['يوسف إبراهيم', '']];
    return (
        <Frame title="الامتحان الشهري الأول" subtitle="الصف الأول الثانوي · الرياضيات">
            <div className="divide-y divide-gray-100">
                {rows.map(([name, mark]) => (
                    <div key={name} className="flex items-center justify-between py-2">
                        <span className="text-gray-900">{name}</span>
                        <span className={`w-16 rounded-lg border px-2 py-1 text-center ${mark ? 'border-gray-300 text-gray-900' : 'border-primary-500 ring-2 ring-primary-500/20 text-gray-600'}`}>
                            {mark || '…'}
                        </span>
                    </div>
                ))}
            </div>
            <p className="mt-3 text-xs text-gray-600">اكتب الدرجة، أو «غ» للغائب. يحفظ الكشف ما تكتبه على الجهاز حتى ترسله.</p>
            <span className="mt-3 inline-flex rounded-xl bg-primary-700 px-4 py-2 text-sm font-bold text-white">حفظ (3)</span>
        </Frame>
    );
}

function Parent() {
    return (
        <Frame title="متابعة الأبناء" subtitle="بوابة أولياء الأمور">
            <div className="rounded-xl bg-gray-50 px-4 py-3">
                <p className="text-xs text-gray-700">المتبقي على الأبناء لهذا العام</p>
                <p className="text-xl font-extrabold text-gray-900">{money(705000)}</p>
            </div>
            <p className="mt-3 font-bold text-gray-900">أحمد عثمان · السادس الابتدائي</p>
            <Line label="القسط القادم" value={`${money(150000)} قبل 1/1/2027`} />
            <p className="mt-3 font-bold text-gray-900">آمنة حسن · الأول الثانوي</p>
            <Line label="القسط القادم" value={`${money(150000)} قبل 1/1/2027`} />
            <div className="mt-3 flex gap-2 text-xs font-bold">
                <span className="rounded-xl bg-primary-700 px-3 py-1.5 text-white">عرض آخر إيصال</span>
                <span className="rounded-xl px-3 py-1.5 text-primary-800 ring-1 ring-primary-200">النتائج</span>
            </div>
        </Frame>
    );
}

function Owner() {
    return (
        <Frame title="متابعة المدرسة" subtitle="العام الدراسي 2026-2027">
            <Line label="الطلاب المقيدون" value="412" strong />
            <Line label="المحصّل هذا العام" value={money(48650000)} strong />
            <Line label="الرصيد المتبقي لهذا العام" value={money(21300000)} strong tone="text-red-700" />
            <Line label="امتحانات بانتظار الاعتماد" value="2" strong />
            <Line label="رسائل غير مقروءة" value="5" strong />
        </Frame>
    );
}

function StageManager() {
    return (
        <Frame title="متابعة المرحلة" subtitle="المرحلة الثانوية · 2026-2027">
            <Line label="الطلاب المقيدون" value="138" strong />
            <Line label="المحصّل هذا العام" value={money(16200000)} strong />
            <Line label="الرصيد المتبقي لهذا العام" value={money(7400000)} strong tone="text-red-700" />
            <Line label="امتحانات بانتظار الاعتماد" value="1" strong />
            <p className="mt-3 text-xs text-gray-600">لا تظهر هنا أرقام المرحلتين الابتدائية والمتوسطة.</p>
        </Frame>
    );
}

function Registrar() {
    const rows = [['آمنة حسن', 'الأول الثانوي'], ['أحمد عثمان', 'السادس الابتدائي'], ['هبة الفاتح', 'الأول الثانوي']];
    return (
        <Frame title="الطلاب" subtitle="التسجيل">
            <div className="flex items-center justify-between gap-3">
                <span className="text-gray-700">العام 2026-2027 · 412 طالباً</span>
                <span className="inline-flex items-center gap-1 rounded-xl bg-primary-700 px-3 py-1.5 text-xs font-bold text-white">
                    <UserPlus className="w-3.5 h-3.5" aria-hidden /> إضافة طالب
                </span>
            </div>
            <div className="mt-3 divide-y divide-gray-100">
                {rows.map(([name, grade]) => (
                    <div key={name} className="flex items-baseline justify-between gap-3 py-2">
                        <span>
                            <span className="block text-gray-900">{name}</span>
                            <span className="text-xs text-gray-600">ولي الأمر <bdi dir="ltr">{SAMPLE_PHONE}</bdi></span>
                        </span>
                        <span className="text-gray-700">{grade} · مقيد</span>
                    </div>
                ))}
            </div>
        </Frame>
    );
}

function Academic() {
    const exams = [
        ['الامتحان الشهري الأول · الأول الثانوي', 'قيد المراجعة', 'text-blue-700'],
        ['الامتحان الشهري الأول · السادس الابتدائي', 'معتمد', 'text-green-700'],
        ['اختبار نصف العام · الثالث المتوسط', 'رصد الدرجات', 'text-gray-700'],
    ];
    return (
        <Frame title="الامتحانات والنتائج" subtitle="رصد ← مراجعة ← اعتماد ← نشر">
            {exams.map(([name, status, tone]) => <Line key={name} label={name} value={status} strong tone={tone} />)}
            <p className="mt-3 text-xs text-gray-600">الدرجات الناقصة في «الأول الثانوي»: 4 · الرياضيات</p>
            <span className="mt-3 inline-flex rounded-xl bg-primary-700 px-3 py-1.5 text-xs font-bold text-white">إرسال للمراجعة</span>
        </Frame>
    );
}

function Student() {
    const marks = [['اللغة العربية', '88', '100'], ['الرياضيات', '86', '100'], ['الفيزياء', '79', '100']];
    return (
        <Frame title="الامتحان الشهري الأول" subtitle="نتائج آمنة حسن · الأول الثانوي">
            <div className="grid grid-cols-2 gap-4 border-b border-gray-200 pb-3">
                <div>
                    <p className="text-xs text-gray-600">النسبة</p>
                    <p className="text-xl font-extrabold text-primary-700">84.3%</p>
                </div>
                <div>
                    <p className="text-xs text-gray-600">الترتيب</p>
                    <p className="text-lg font-extrabold text-gray-800">3 من 41</p>
                </div>
            </div>
            {marks.map(([subject, mark, max]) => <Line key={subject} label={subject} value={`${mark} من ${max}`} />)}
            <p className="mt-3 text-sm font-extrabold text-green-700">ناجح</p>
        </Frame>
    );
}

const ROLES = [
    { key: 'owner', label: 'المالك', icon: LayoutDashboard, Screen: Owner,
        text: 'يرى التحصيل والمتبقي والامتحانات المنتظرة في صفحة واحدة، ويحدد لكل موظف ما يراه ويعدّله.' },
    { key: 'stage', label: 'مدير المرحلة', icon: Layers, Screen: StageManager,
        text: 'يعمل كالمالك داخل مرحلته وحدها: طلابها ورسومها وامتحاناتها، وينشئ حسابات المعلمين.' },
    { key: 'registrar', label: 'التسجيل', icon: UserPlus, Screen: Registrar,
        text: 'يضيف الطالب ويقيده في صفه، ويسجّل قرار آخر العام لكل طالب: منقول أو معيد أو متخرج، ويحفظ رقم ولي الأمر الذي يدخل به البوابة.' },
    { key: 'accountant', label: 'المحاسب', icon: Banknote, Screen: Accountant,
        text: 'يسجّل الدفعة ويطبع الإيصال أو يرسله لولي الأمر، ويغلق اليوم بمجموع كل طريقة دفع، ويتابع المتأخرات أسرةً أسرة.' },
    { key: 'academic', label: 'الشؤون الأكاديمية', icon: ClipboardCheck, Screen: Academic,
        text: 'ينشئ الامتحانات ومواد كل صف، ويتابع الدرجات الناقصة حتى يكتمل الكشف، ثم يرسله للمالك ليعتمده وينشره للأسر.' },
    { key: 'teacher', label: 'المعلم', icon: BookOpenCheck, Screen: Teacher,
        text: 'يرى صفوفه ومواده فقط، ويرصد الدرجات من هاتفه، حتى عند انقطاع الإنترنت، ثم تراجعها الإدارة وتعتمدها.' },
    { key: 'parent', label: 'ولي الأمر', icon: Users, Screen: Parent,
        text: 'يرى ما على أبنائه جميعاً، والقسط القادم وموعده، وإيصالاته ونتائجهم، ويراسل المدرسة من هاتفه.' },
    { key: 'student', label: 'الطالب', icon: GraduationCap, Screen: Student,
        text: 'يدخل بكود الطالب ويرى نتائجه حين تنشرها المدرسة: درجة كل مادة ونسبته، وترتيبه إن أظهرته المدرسة.' },
];

export default function RoleScreens() {
    const [active, setActive] = useState(ROLES[0].key);
    const role = ROLES.find((r) => r.key === active);
    const { Screen } = role;
    return (
        <section id="features" className="scroll-mt-20 border-b border-gray-200 bg-white">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 lg:py-20">
                <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900">شاشة لكل دور</h2>
                <p className="mt-3 max-w-2xl text-lg leading-8 text-gray-700">
                    يدخل كل موظف على شاشة عمله.
                </p>
                <div role="tablist" aria-label="الأدوار" className="mt-8 flex flex-wrap gap-2">
                    {ROLES.map(({ key, label, icon: Icon }) => (
                        <button key={key} type="button" role="tab" id={`role-${key}`} aria-selected={active === key} aria-controls="role-panel"
                            onClick={() => setActive(key)}
                            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors ${active === key
                                ? 'bg-primary-700 text-white' : 'bg-gray-100 text-gray-800 hover:bg-gray-200'}`}>
                            <Icon className="w-4 h-4" aria-hidden /> {label}
                        </button>
                    ))}
                </div>
                <div id="role-panel" role="tabpanel" aria-labelledby={`role-${active}`}
                    className="mt-8 grid lg:grid-cols-[0.9fr_1.1fr] gap-8 lg:gap-14 items-start">
                    <div key={active} className="page-in">
                        <h3 className="text-2xl font-bold text-gray-900">{role.label}</h3>
                        <p className="mt-3 text-lg leading-9 text-gray-700">{role.text}</p>
                    </div>
                    <figure key={`${active}-screen`} className="page-in mx-auto w-full max-w-md lg:max-w-none">
                        <Screen />
                        <figcaption className="mt-2 text-center text-xs text-gray-600">{SAMPLE_NOTE}</figcaption>
                    </figure>
                </div>
            </div>
        </section>
    );
}
