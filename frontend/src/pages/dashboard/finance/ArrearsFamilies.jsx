import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Phone } from 'lucide-react';
import FamilyPaymentModal from '../../../components/dashboard/FamilyPaymentModal';
import { SecondGuardianLine } from '../../../components/students/SecondGuardian';
import { formatMoney } from '../../../lib/format';
import { whatsappLink } from '../../../lib/schoolThemes';

/** A polite reminder the accountant can send as is or edit in WhatsApp. */
function reminder(family, schoolName, year) {
    const names = family.students.map((s) => s.student_name).join(' و');
    const overdue = Number(family.overdue) > 0 ? `، منه ${formatMoney(family.overdue)} ج.س متأخر السداد` : '';
    return `السلام عليكم ورحمة الله. نذكّركم بأن المتبقي من رسوم ${names} في ${schoolName} لعام ${year} `
        + `هو ${formatMoney(family.remaining)} ج.س${overdue}. للاستفسار تواصلوا مع المدرسة.`;
}

/**
 * Arrears by family (same parent phone): one call or WhatsApp per father,
 * with every child's balance and the family total.
 */
export default function ArrearsFamilies({ families, schoolName, year, onHeld }) {
    const [paying, setPaying] = useState(null);
    return (
        <>
        {paying && <FamilyPaymentModal studentId={paying} onClose={() => setPaying(null)} onHeld={() => { setPaying(null); onHeld(); }} />}
        <ul className="divide-y divide-gray-200">
            {families.map((f) => {
                const wa = whatsappLink(f.parent_phone);
                return (
                    <li key={`${f.parent_phone}-${f.students[0].student_id}`} className="px-4 py-3 sm:px-6">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                <a href={`tel:${f.parent_phone}`} className="inline-flex items-center gap-1 font-medium text-gray-800 underline">
                                    <Phone className="w-4 h-4" aria-hidden /><bdi dir="ltr">{f.parent_phone}</bdi>
                                </a>
                                {wa && (
                                    <a href={`${wa}?text=${encodeURIComponent(reminder(f, schoolName, year))}`} target="_blank" rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-sm text-green-800 ring-1 ring-green-300">
                                        <MessageCircle className="w-4 h-4" aria-hidden /> تذكير
                                    </a>
                                )}
                                {f.students.length > 1 && <button data-write type="button" onClick={() => setPaying(f.students[0].student_id)} className="rounded-xl bg-gray-100 px-2.5 py-1 text-sm text-gray-700">تسجيل دفعة للإخوة</button>}
                            </div>
                            <p className="text-sm">
                                <b className="text-red-700">{formatMoney(f.remaining)} ج.س</b>
                                {Number(f.overdue) > 0 && <span className="text-red-700"> · متأخر {formatMoney(f.overdue)}</span>}
                                {Number(f.waiting) > 0 && <span className="block text-amber-900">منه بانتظار التأكيد {formatMoney(f.waiting)}</span>}
                            </p>
                        </div>
                        <SecondGuardianLine of={f} className="mt-1 text-sm text-gray-600" />
                        <ul className="mt-1 text-sm text-gray-700">
                            {f.students.map((s) => (
                                <li key={s.student_id} className="flex justify-between gap-3">
                                    <span><Link to={`/dashboard/students/${s.student_id}`} className="text-primary-700 underline">{s.student_name}</Link> · {s.class_name}</span>
                                    <span>{formatMoney(s.remaining)}</span>
                                </li>
                            ))}
                        </ul>
                    </li>
                );
            })}
        </ul>
        </>
    );
}
