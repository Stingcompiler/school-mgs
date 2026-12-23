/** The student's basic and identity data, on screen and on the printed file. */
import { Link } from 'react-router-dom';
import { Phone, User } from 'lucide-react';
import { formatDate } from '../../lib/format';
import { whatsappLink } from '../../lib/schoolThemes';

function Item({ label, children, className = '' }) {
    return (
        <div className={className}>
            <dt className="text-sm text-gray-600">{label}</dt>
            <dd className="font-medium text-gray-800">{children || '-'}</dd>
        </div>
    );
}

function PhoneLink({ number }) {
    return (
        <a href={whatsappLink(number) || `tel:${number}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-primary-600 transition-colors">
            <Phone className="w-4 h-4 text-gray-600 print:hidden" aria-hidden />
            <bdi dir="ltr">{number}</bdi>
        </a>
    );
}

function DeliveryBox({ title, status }) {
    return (
        <div className="flex-1 p-2 border border-gray-300 rounded text-center">
            <p className="text-sm font-bold mb-1">{title}</p>
            <p className="text-lg font-bold">{status?.is_delivered ? 'تم التسليم' : 'لم يُسلّم بعد'}</p>
        </div>
    );
}

export default function PersonalInfoCard({ student, canEdit }) {
    // The server leaves the number out for accounts that do not need it.
    const seesNumber = student.id_number !== undefined;
    const missing = [
        seesNumber && !student.id_number && 'رقم الوثيقة',
        !student.birth_date && 'تاريخ الميلاد',
        !student.gender && 'النوع',
    ].filter(Boolean);

    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 print:shadow-none print:border print:border-gray-300 print:p-4">
            <h2 className="font-bold text-gray-800 mb-4 flex items-center gap-2 print:text-lg">
                <User className="w-5 h-5 text-primary-600 print:hidden" aria-hidden />
                البيانات الأساسية
            </h2>
            <div className="hidden print:flex gap-4 mb-4 pb-4 border-b border-gray-200">
                <DeliveryBox title="حالة الزي" status={student.uniform_status} />
                <DeliveryBox title="حالة الكتب" status={student.book_status} />
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Item label="ولي الأمر">{student.parent_name}</Item>
                <Item label="هاتف ولي الأمر"><PhoneLink number={student.parent_phone} /></Item>
                {student.parent2_phone && <Item label="ولي الأمر الثاني">{student.parent2_name}</Item>}
                {student.parent2_phone && <Item label="هاتف ولي الأمر الثاني"><PhoneLink number={student.parent2_phone} /></Item>}
                <Item label="العنوان">{student.address}</Item>
                <Item label="هاتف الطالب" className="print:hidden">{student.phone && <PhoneLink number={student.phone} />}</Item>
                {seesNumber && (
                    <Item label={student.id_document_display}>{student.id_number && <bdi>{student.id_number}</bdi>}</Item>
                )}
                <Item label="تاريخ الميلاد">{student.birth_date && formatDate(student.birth_date)}</Item>
                <Item label="النوع">{student.gender_display}</Item>
                <Item label="المدرسة السابقة">{student.previous_school}</Item>
            </dl>
            {canEdit && missing.length > 0 && (
                <p className="mt-4 text-sm text-amber-900 print:hidden">
                    ينقصه لامتحانات الشهادة: {missing.join('، ')}.{' '}
                    <Link data-write to={`/dashboard/students/${student.id}/edit`} className="font-bold underline">إكمال البيانات</Link>
                </p>
            )}
        </div>
    );
}
