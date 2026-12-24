import { useRef, useState } from 'react';
import api from '../../../api';
import { ErrorBox, Modal } from '../../../components/students/EnrollmentModals';
import { errorText, formatMoney, inputClass, parseNumber } from '../../../lib/format';

const SHOWN = 6;

/** Put a student on a route, or change a rider's route, stop or fee. */
export default function RiderForm({ rider, route, routes, onClose, onSaved }) {
    const [student, setStudent] = useState(rider ? { id: rider.student, name: rider.name } : null);
    const [query, setQuery] = useState('');
    const [found, setFound] = useState(null);
    const [form, setForm] = useState({ route: String(route.id), stop: rider?.stop || '', fee: rider?.own_fee ? String(Number(rider.own_fee)) : '' });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const latest = useRef(0);
    const chosen = routes.find((r) => String(r.id) === form.route);
    const now = !rider && student && routes.find((r) => r.riders.some((x) => x.student === student.id));

    const search = async () => {
        if (!query.trim()) return;
        const request = ++latest.current;
        setError('');
        try {
            const res = await api.getStudents({ search: query.trim(), page: 1, limit: SHOWN });
            if (request === latest.current) setFound((res.results || res).slice(0, SHOWN));
        } catch (err) {
            if (request === latest.current) setError(errorText(err, 'تعذر البحث'));
        }
    };
    const send = async (data) => {
        setSaving(true);
        setError('');
        try {
            onSaved(await api.saveRider({ student: student.id, ...data }));
        } catch (err) {
            setError(errorText(err, 'تعذر الحفظ. أعد المحاولة.'));
            setSaving(false);
        }
    };
    const submit = (e) => {
        e.preventDefault();
        const fee = form.fee === '' ? null : parseNumber(form.fee);
        if (Number.isNaN(fee)) { setError('اكتب الرسوم بالأرقام.'); return; }
        send({ route: Number(form.route), stop: form.stop.trim(), monthly_fee: fee });
    };
    return (
        <Modal title={rider ? rider.name : 'إضافة راكب'} subtitle={rider?.class_name} onClose={onClose}>
            {!student ? (
                <div className="space-y-3">
                    <ErrorBox error={error} />
                    <div className="flex gap-2">
                        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} aria-label="بحث عن طالب" placeholder="اسم الطالب أو كوده"
                            onKeyDown={(e) => e.key === 'Enter' && search()} className={`${inputClass} min-w-0 flex-1 placeholder:text-gray-600`} />
                        <button type="button" onClick={search} className="rounded-xl bg-gray-100 px-4 font-medium text-gray-700">بحث</button>
                    </div>
                    {found && (found.length === 0 ? <p className="mt-3 text-sm text-gray-600">لا يوجد طالب بهذا الاسم أو الكود.</p> : (
                        <ul className="mt-2 divide-y divide-gray-100 text-sm">
                            {found.map((s) => <li key={s.id}><button type="button" onClick={() => setStudent(s)} className="w-full py-2.5 text-right text-primary-700 underline">{s.name} · <bdi>{s.student_code}</bdi></button></li>)}
                        </ul>
                    ))}
                </div>
            ) : (
                <form onSubmit={submit} className="space-y-3">
                    {!rider && <p className="font-bold text-gray-800">{student.name}</p>}
                    {now && <p className="text-sm text-amber-900">هذا الطالب في خط {now.name}. الحفظ ينقله إلى الخط المختار.</p>}
                    <label className="block text-sm font-medium text-gray-700">الخط
                        <select value={form.route} onChange={(e) => setForm({ ...form, route: e.target.value })} className={`${inputClass} mt-1`}>
                            {routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                        </select>
                    </label>
                    <label className="block text-sm font-medium text-gray-700">مكان الركوب
                        <input value={form.stop} maxLength={100} onChange={(e) => setForm({ ...form, stop: e.target.value })} className={`${inputClass} mt-1`} />
                    </label>
                    <label className="block text-sm font-medium text-gray-700">رسوم شهرية خاصة به (اختياري)
                        <input value={form.fee} inputMode="decimal" onChange={(e) => setForm({ ...form, fee: e.target.value })} placeholder={`رسوم الخط: ${formatMoney(chosen?.monthly_fee)}`} className={`${inputClass} mt-1 placeholder:text-gray-600`} />
                    </label>
                    <ErrorBox error={error} />
                    <div className="flex gap-2 pt-1">
                        <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-primary-700 py-3 font-bold text-white disabled:opacity-50">{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
                        {rider && <button type="button" disabled={saving} onClick={() => window.confirm(`إخراج ${rider.name} من الخط؟ تبقى مطالبات الأشهر الصادرة.`) && send({ remove: true })} className="rounded-xl bg-red-50 px-4 font-medium text-red-700">إخراج</button>}
                    </div>
                </form>
            )}
        </Modal>
    );
}
