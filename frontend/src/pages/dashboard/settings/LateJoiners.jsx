import { useEffect, useState } from 'react';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { errorText } from '../../../lib/format';

const CHOICES = [
    [false, 'يدفع رسوم العام كاملة'],
    [true, 'يدفع الرسوم الدراسية عن الأشهر الباقية، ومنها شهر الالتحاق'],
];

/** The school's rule for the fees of a student who joins after the year began. */
export default function LateJoiners({ notify }) {
    const { stageLimited } = useAuth();
    const [byMonth, setByMonth] = useState(null);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);

    const load = () => { setFailed(false); api.getLateJoiners().then((r) => setByMonth(r.by_month)).catch(() => setFailed(true)); };
    useEffect(load, []);

    const choose = async (value) => {
        setBusy(true);
        setByMonth(value);
        try {
            await api.saveLateJoiners(value);
            notify('success', 'حُفظ الاختيار');
        } catch (err) {
            setByMonth(!value);
            notify('error', errorText(err, 'تعذر الحفظ'));
        } finally {
            setBusy(false);
        }
    };

    if (failed) return <p className="mb-5 text-sm text-red-600">تعذر تحميل اختيار الالتحاق المتأخر. <button type="button" onClick={load} className="font-bold underline">إعادة المحاولة</button></p>;
    if (byMonth === null) return null;
    return (
        <fieldset data-write disabled={busy || stageLimited} className="mb-5 pb-4 border-b border-gray-100">
            <legend className="font-medium text-gray-800">من يلتحق بعد بداية العام</legend>
            {CHOICES.map(([value, label]) => (
                <label key={label} className="mt-2 flex items-start gap-2 text-sm text-gray-700">
                    <input type="radio" name="late-joiners" className="mt-1" checked={byMonth === value} onChange={() => choose(value)} /> {label}
                </label>
            ))}
            <p className="mt-2 text-sm text-gray-600">يُطبَّق عند قيد الطالب بتاريخ التحاق، ولا يغيّر من قُيّد قبله. الكتب والزي والترحيل وبقية البنود لا تُقسَّم. ويمكنك تغيير حساب طالب واحد من صفحته.{stageLimited && ' يغيّره مالك المدرسة.'}</p>
        </fieldset>
    );
}
