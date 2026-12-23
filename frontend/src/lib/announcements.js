import { formatDate } from './format';

export const FAMILIES = ['أسرة واحدة', 'أسرتان', 'أسر', 'أسرة'];
export const TO_FAMILIES = ['أسرة واحدة', 'أسرتين', 'أسر', 'أسرة']; // after a verb: «يخص أسرتين»
export const ACCOUNTS = ['حساب واحد', 'حسابان', 'حسابات', 'حساباً'];

/** The announcement as a WhatsApp message for one class's group. `group`: '' when it is for everyone. */
export function whatsappText({ announcement: a, group, schoolName, portalUrl }) {
    return [
        `*${schoolName}*`,
        ...(group ? [`إلى أولياء أمور: ${group}`] : []),
        '',
        `*${a.title}*`,
        a.body,
        '',
        `بتاريخ ${formatDate(a.published_at)}`,
        ...(portalUrl ? [`تجدونه أيضاً في بوابة أولياء الأمور: ${portalUrl}`] : []),
    ].join('\n');
}

/** Opens WhatsApp with the text; the person then picks the group and sends it. */
export const shareLink = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
