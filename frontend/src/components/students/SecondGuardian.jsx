/** A student's second guardian: the two fields in the student's form, and the line to call them from a list. */
import { inputClass } from '../../lib/format';

export function SecondGuardianFields({ values, onChange }) {
    return (
        <fieldset className="border-t border-gray-100 pt-5">
            <legend className="sr-only">ولي الأمر الثاني</legend>
            <h2 className="font-bold text-gray-800">ولي الأمر الثاني</h2>
            <p className="text-sm text-gray-600 mb-4">
                اختياري: الأم أو العم مثلاً، للاتصال به إذا لم يرد الأول. يمكنك إعطاؤه حساباً في بوابة أولياء الأمور من صفحة الطالب.
                وإن كان له حساب من قبل ظهر فيه هذا الطالب ورسومه فور الحفظ.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                    <label htmlFor="student-parent2-name" className="block text-gray-700 font-medium mb-2">اسمه وصلته بالطالب</label>
                    <input id="student-parent2-name" type="text" name="parent2_name" value={values.parent2_name} onChange={onChange}
                        required={!!values.parent2_phone.trim()} maxLength={200} className={inputClass} placeholder="مثال: فاطمة علي (الأم)" />
                </div>
                <div>
                    <label htmlFor="student-parent2-phone" className="block text-gray-700 font-medium mb-2">هاتفه</label>
                    <input id="student-parent2-phone" type="tel" inputMode="tel" dir="ltr" autoComplete="off" name="parent2_phone"
                        value={values.parent2_phone} onChange={onChange} required={!!values.parent2_name.trim()} maxLength={20}
                        className={inputClass} placeholder="0912345678" />
                </div>
            </div>
        </fieldset>
    );
}

/** Nothing when the student has none. `message`: a WhatsApp link with its text ready. */
export function SecondGuardianLine({ of, message, className = '' }) {
    if (!of.parent2_phone) return null;
    return (
        <span className={`block ${className}`}>
            ولي الأمر الثاني: {of.parent2_name}{' '}
            <a href={`tel:${of.parent2_phone}`} className="text-primary-700 underline"><bdi dir="ltr">{of.parent2_phone}</bdi></a>
            {message && <> · <a href={message} target="_blank" rel="noopener noreferrer" className="text-primary-700 underline print:hidden">واتساب</a></>}
        </span>
    );
}
