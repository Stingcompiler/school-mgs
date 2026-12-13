import { useState } from 'react';
import api from '../../api';
import ConfirmDialog from '../common/ConfirmDialog';
import { errorText, inputClass, parseNumber } from '../../lib/format';

/**
 * A percentage off every tuition instalment of a year at once (sibling or
 * staff-child discount, grant), instead of one dialog per instalment.
 */
export default function TuitionDiscount({ enrollment, onClose, onDone }) {
    const [percent, setPercent] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const apply = async (reason) => {
        const value = parseNumber(percent);
        if (Number.isNaN(value) || value <= 0 || value > 100) {
            setError('اكتب النسبة بالأرقام، من 1 إلى 100.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const res = await api.discountEnrollment(enrollment.id, { percent: value, reason });
            const limited = res.limited ? ` (${res.limited === 1 ? 'قسط واحد' : `${res.limited} أقساط`} حُدّ خصمه بما دُفع منه)` : '';
            onDone(`طُبّق خصم ${value}% على أقساط ${enrollment.academic_year_name}${limited}`);
        } catch (err) {
            setError(errorText(err, 'تعذر تطبيق الخصم'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            onConfirm={apply}
            busy={busy}
            error={error}
            title="خصم بنسبة على الأقساط"
            message={`على كل الأقساط الدراسية لـ ${enrollment.academic_year_name} — ${enrollment.grade_level_name}. يحلّ محل أي خصم سابق عليها، ولا يقل صافي القسط عمّا دُفع منه.`}
            reasonLabel="السبب (يظهر في كشف الرسوم)"
            confirmLabel={percent ? `تطبيق خصم ${percent}%` : 'تطبيق الخصم'}
        >
            <label className="block">
                <span className="block text-gray-700 font-medium mb-2">النسبة %</span>
                <input type="text" inputMode="decimal" dir="ltr" value={percent} onChange={(e) => setPercent(e.target.value)}
                    placeholder="10" className={inputClass} />
            </label>
        </ConfirmDialog>
    );
}
