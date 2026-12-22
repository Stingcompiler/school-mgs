/**
 * The identity data certificate exams ask for: document and its number,
 * birth date, gender. Shared by the student form and the missing-data page.
 */
import { inputClass, khartoumToday, smallInputClass } from '../../lib/format';

export const ID_DOCUMENTS = [
    ['national', 'الرقم الوطني'],
    ['passport', 'جواز سفر'],
    ['nationality', 'وثيقة جنسية'],
    ['refugee', 'بطاقة لاجئ'],
];

export const emptyIdentity = { id_document: 'national', id_number: '', birth_date: '', gender: '' };

export const identityOf = (student) => ({
    id_document: student.id_document || 'national',
    id_number: student.id_number || '',
    birth_date: student.birth_date || '',
    gender: student.gender || '',
});

/** An empty date is sent as null: the server reads '' as a wrong date. */
export const identityPayload = (values) => ({ ...values, birth_date: values.birth_date || null });

export default function IdentityFields({ idPrefix, values, onChange, small = false }) {
    const field = small ? smallInputClass : inputClass;
    const label = small ? 'block text-sm text-gray-700 mb-1' : 'block text-gray-700 font-medium mb-2';
    const national = values.id_document === 'national';
    const input = (name) => ({ id: `${idPrefix}-${name}`, name, value: values[name], onChange, className: field });
    return (
        <>
            <div>
                <label htmlFor={`${idPrefix}-id_document`} className={label}>وثيقة الهوية</label>
                <select {...input('id_document')}>
                    {ID_DOCUMENTS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select>
            </div>
            <div>
                <label htmlFor={`${idPrefix}-id_number`} className={label}>{national ? 'الرقم الوطني' : 'رقم الوثيقة'}</label>
                <input {...input('id_number')} type="text" inputMode={national ? 'numeric' : 'text'} dir="ltr"
                    autoComplete="off" maxLength={40} />
            </div>
            <div>
                <label htmlFor={`${idPrefix}-birth_date`} className={label}>تاريخ الميلاد</label>
                <input {...input('birth_date')} type="date" max={khartoumToday()} />
            </div>
            <div>
                <label htmlFor={`${idPrefix}-gender`} className={label}>النوع</label>
                <select {...input('gender')}>
                    <option value="">غير محدد</option>
                    <option value="m">ذكر</option>
                    <option value="f">أنثى</option>
                </select>
            </div>
        </>
    );
}
