import { Link } from 'react-router-dom';
import { ArrowLeft, Check, MessageCircle, Printer } from 'lucide-react';
import { btnGhost, btnPrimary } from '../SiteLayout';
import { PLATFORM_CONTACT, PLATFORM_NAME, TRIAL_DAYS } from '../../lib/brand';
import { formatMoney } from '../../lib/format';
import { amountInWords } from '../../lib/amountWords';

export const SAMPLE_NOTE = 'مثال توضيحي ببيانات افتراضية';
// The number shown in sample screens: the platform's own, never a stranger's.
export const SAMPLE_PHONE = PLATFORM_CONTACT.phone;

/** The receipt as the school prints or sends it (a drawing of the real one). */
function ReceiptPaper() {
    const row = 'flex items-center justify-between gap-4 py-1.5';
    return (
        <div className="rounded-2xl bg-white ring-1 ring-gray-200 shadow-sm overflow-hidden">
            <div className="px-5 pt-4 pb-3 text-center border-b-2 border-gray-800">
                <p className="font-extrabold text-gray-900">مدرسة النيلين النموذجية</p>
                <p className="text-xs text-gray-600">الخرطوم بحري · <bdi dir="ltr">{SAMPLE_PHONE}</bdi></p>
                <p className="mt-1 font-bold text-gray-900">إيصال استلام مبلغ</p>
                <p className="text-xs text-gray-600">رقم الإيصال: <b className="text-gray-900" dir="ltr">1042</b></p>
            </div>
            <div className="px-5 py-3 text-sm">
                <div className={row}><span className="text-gray-600">اسم الطالب</span><span className="font-bold text-gray-900">أحمد عثمان</span></div>
                <div className={row}><span className="text-gray-600">الصف</span><span className="text-gray-900">السادس الابتدائي</span></div>
                <div className={row}><span className="text-gray-600">طريقة الدفع</span><span className="text-gray-900">بنكك (<bdi dir="ltr">20261208-4471</bdi>)</span></div>
                <div className="my-3 rounded-xl bg-primary-50 px-4 py-3 text-center">
                    <p className="text-xs text-primary-800">مبلغ هذه الدفعة</p>
                    <p className="text-2xl font-extrabold text-primary-800">{formatMoney(45000)} ج.س</p>
                    <p className="mt-0.5 text-xs font-medium text-gray-800">{amountInWords(45000)}</p>
                </div>
                <div className={row}><span className="text-gray-600">المتبقي لهذا العام</span><span className="font-bold text-gray-900">{formatMoney(105000)} ج.س</span></div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-dashed border-gray-300 px-5 py-3 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-bold text-green-800 ring-1 ring-green-300">
                    <MessageCircle className="w-3.5 h-3.5" aria-hidden /> إرسال لولي الأمر
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-primary-700 px-3 py-1.5 font-bold text-white">
                    <Printer className="w-3.5 h-3.5" aria-hidden /> طباعة الإيصال
                </span>
            </div>
        </div>
    );
}

const PROMISES = [
    `تجربة ${TRIAL_DAYS} يوماً دون بطاقة دفع`,
    'نجهّز صفوف مدرستك خلال يوم عمل',
    'بالعربية على الهاتف والحاسوب',
];

export default function Hero() {
    return (
        <section className="border-b border-gray-200">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 pb-14 lg:pt-20 lg:pb-20 grid lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-16 items-center">
                <div>
                    <p className="inline-flex items-center rounded-full bg-primary-50 px-3 py-1 text-sm font-bold text-primary-800">
                        نظام إدارة المدارس السودانية
                    </p>
                    <h1 className="mt-5 text-[2.4rem] leading-[1.25] sm:text-5xl lg:text-[3.25rem] font-extrabold text-gray-900">
                        مدرستك كلها،
                        <br />
                        <span className="text-primary-700">من القيد حتى الشهادة</span>
                    </h1>
                    <p className="mt-6 text-lg sm:text-xl leading-9 text-gray-700 max-w-xl">
                        {PLATFORM_NAME} تسجّل الطلاب، وتحصّل الرسوم نقداً أو ببنكك بإيصالات مرقّمة، وتنشر النتائج لأولياء الأمور، وتصرف الرواتب.
                    </p>
                    <div className="mt-8 flex flex-wrap gap-3">
                        <Link to="/trial" className={btnPrimary}>
                            اطلب تجربة مجانية <ArrowLeft className="w-4 h-4" aria-hidden />
                        </Link>
                        <Link to="/trial?type=demo" className={btnGhost}>اطلب عرضاً توضيحياً</Link>
                    </div>
                    <ul className="mt-6 flex flex-col sm:flex-row sm:flex-wrap gap-x-6 gap-y-2 text-sm text-gray-700">
                        {PROMISES.map((p) => (
                            <li key={p} className="inline-flex items-center gap-2"><Check className="w-4 h-4 text-primary-700" aria-hidden />{p}</li>
                        ))}
                    </ul>
                </div>
                <figure className="mx-auto w-full max-w-sm lg:max-w-none">
                    <ReceiptPaper />
                    <figcaption className="mt-2 text-center text-xs text-gray-600">{SAMPLE_NOTE}</figcaption>
                </figure>
            </div>
        </section>
    );
}
