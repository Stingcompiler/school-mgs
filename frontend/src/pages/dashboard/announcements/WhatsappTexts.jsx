import { useState } from 'react';
import { Modal } from '../../../components/students/EnrollmentModals';
import { useAuth } from '../../../context/AuthContext';
import { shareLink, whatsappText } from '../../../lib/announcements';

/** The announcement ready for each class's WhatsApp group: opened in WhatsApp, or copied. */
export default function WhatsappTexts({ announcement, portalUrl, onClose }) {
    const { schoolName } = useAuth();
    const [done, setDone] = useState({}); // {group: what was done here}, so none is skipped or sent twice
    const [failed, setFailed] = useState(false);
    const text = (group) => whatsappText({ announcement, group, schoolName, portalUrl });
    const groups = [...(announcement.groups.length === 1 ? [] : ['']), ...announcement.groups];
    const mark = (group, label) => setDone((d) => ({ ...d, [group]: label }));
    const copy = async (group) => {
        try {
            await navigator.clipboard.writeText(text(group));
            setFailed(false);
            mark(group, 'نُسخ');
        } catch { setFailed(true); }
    };
    return (
        <Modal title="نص واتساب لكل فصل" subtitle={announcement.title} onClose={onClose}>
            <p className="text-sm text-gray-700">يفتح واتساب والنص جاهز، فتختار مجموعة الفصل وترسله بنفسك.</p>
            {failed && <p role="alert" className="mt-2 text-sm text-red-700">تعذر النسخ. حدّد النص أدناه وانسخه.</p>}
            <ul className="mt-2 divide-y divide-gray-100">
                {groups.map((group) => (
                    <li key={group} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <span className="min-w-0 font-medium text-gray-800">{group || 'نص عام بلا اسم صف'}
                            {done[group] && <span role="status" className="font-normal text-green-700"> · {done[group]}</span>}</span>
                        <span className="flex shrink-0 gap-2">
                            <a href={shareLink(text(group))} target="_blank" rel="noopener noreferrer" onClick={() => mark(group, 'فُتح في واتساب')}
                                aria-label={`فتح واتساب: ${group || 'نص عام'}`} className="rounded-xl bg-white px-3 py-1.5 font-medium text-green-800 ring-1 ring-green-300">واتساب</a>
                            <button type="button" onClick={() => copy(group)} aria-label={`نسخ: ${group || 'نص عام'}`} className="rounded-xl bg-gray-100 px-3 py-1.5 font-medium text-gray-700">نسخ</button>
                        </span>
                    </li>
                ))}
            </ul>
            <details className="mt-3 text-sm">
                <summary className="cursor-pointer py-1 text-primary-700 underline">عرض النص</summary>
                <p className="mt-2 whitespace-pre-line break-words rounded-xl bg-gray-50 p-3 text-gray-800">{text(groups[0])}</p>
            </details>
        </Modal>
    );
}
