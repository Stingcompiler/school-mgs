/** Words and colours of the daily attendance, shared by the register, the lists and the parent portal. */
import { countOf, formatDate, khartoumToday } from './format';
import { whatsappLink } from './schoolThemes';

export const STATUSES = [
    { value: 'present', label: 'حاضر', className: 'bg-green-100 text-green-700' },
    { value: 'absent', label: 'غائب', className: 'bg-red-100 text-red-700' },
    { value: 'excused', label: 'بعذر', className: 'bg-amber-100 text-amber-800' },
    { value: 'late', label: 'متأخر', className: 'bg-blue-100 text-blue-700' },
];
export const STATUS_LABELS = { present: 'حاضر', absent: 'غائب', excused: 'غائب بعذر', late: 'متأخر' };
export const CONTACTS = { reached: 'رد ولي الأمر', no_answer: 'لم يرد', message: 'أُرسلت رسالة' };

export const days = (n) => countOf(n, ['يوم واحد', 'يومان', 'أيام', 'يوماً']);

/** «الأربعاء»: a wrong date is easier to notice with its day. */
export const weekday = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('ar', { weekday: 'long', timeZone: 'UTC' });

/** «غائب 2 · متأخر 1», only what there is of. */
export const countsText = (row) => STATUSES.filter(({ value }) => value !== 'present' && row[value] > 0)
    .map(({ value }) => `${STATUS_LABELS[value]} ${row[value]}`).join(' · ');

/** WhatsApp to the guardian with a neutral message ready to send, or null for a number it cannot use. */
export function absenceMessageLink(student, date, schoolName) {
    const link = whatsappLink(student.parent_phone);
    const day = date === khartoumToday() ? 'اليوم' : 'يوم';
    return link && `${link}?text=${encodeURIComponent(
        `السلام عليكم. نفيدكم بغياب ${student.name} عن المدرسة ${day} ${weekday(date)} ${formatDate(date)}. نرجو إبلاغنا بالسبب. ${schoolName}`)}`;
}
