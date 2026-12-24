import { useState } from 'react';
import api from '../../../api';
import { ErrorBox, Modal } from '../../../components/students/EnrollmentModals';
import { errorText, inputClass, parseNumber } from '../../../lib/format';

/** Add a bus route or change it; one without riders can be deleted. */
export default function RouteForm({ route, onClose, onSaved }) {
    const [form, setForm] = useState({
        name: route?.name || '', monthly_fee: route ? String(Number(route.monthly_fee)) : '', seats: route?.seats ?? '',
        vehicle: route?.vehicle || '', driver_name: route?.driver_name || '', driver_phone: route?.driver_phone || '',
    });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const send = async (data) => {
        setSaving(true);
        setError('');
        try {
            onSaved(await api.saveTransportRoute({ ...(route && { id: route.id }), ...data }));
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
            setSaving(false);
        }
    };
    const submit = (e) => {
        e.preventDefault();
        const fee = form.monthly_fee === '' ? 0 : parseNumber(form.monthly_fee);
        const seats = form.seats === '' ? null : parseNumber(String(form.seats));
        if (Number.isNaN(fee) || Number.isNaN(seats)) { setError('اكتب الرسوم وعدد المقاعد بالأرقام.'); return; }
        send({ ...form, monthly_fee: fee, seats });
    };
    const field = (key, label, props = {}) => (
        <label className="block text-sm font-medium text-gray-700">{label}
            <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={`${inputClass} mt-1`} {...props} />
        </label>
    );
    return (
        <Modal title={route ? `خط ${route.name}` : 'خط جديد'} onClose={onClose}>
            <form onSubmit={submit} className="space-y-3">
                {field('name', 'اسم الخط', { required: true, maxLength: 100, placeholder: 'مثلاً: بحري، شمبات' })}
                <div className="grid grid-cols-2 gap-3">
                    {field('monthly_fee', 'رسوم الشهر (ج.س)', { inputMode: 'decimal' })}
                    {field('seats', 'عدد المقاعد', { inputMode: 'numeric' })}
                    {field('driver_name', 'السائق', { maxLength: 100 })}
                    {field('driver_phone', 'هاتف السائق', { inputMode: 'tel', dir: 'ltr', maxLength: 20 })}
                </div>
                {field('vehicle', 'الحافلة ورقم اللوحة', { maxLength: 60 })}
                {route && <p className="text-sm text-gray-600">تغيير الرسوم يسري على الأشهر التي لم تُصدر بعد.</p>}
                <ErrorBox error={error} />
                <div className="flex gap-2 pt-1">
                    <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-primary-700 py-3 font-bold text-white disabled:opacity-50">{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
                    {route && route.taken === 0 && <button type="button" disabled={saving} onClick={() => window.confirm(`حذف خط ${route.name}؟`) && send({ remove: true })} className="rounded-xl bg-red-50 px-4 font-medium text-red-700">حذف</button>}
                </div>
            </form>
        </Modal>
    );
}
