/** Whether a transfer was seen in the school's account: asked every time, never assumed. */
export default function ArrivedChoice({ value: arrived, onChange, receipts = 'إيصالها' }) {
    return (
        <fieldset>
            <legend className="block text-gray-700 font-medium mb-2">هل وصل المبلغ إلى حساب المدرسة؟ <span className="text-red-500">*</span></legend>
            <div className="space-y-2">
                {[[true, 'نعم، رأيناه في الحساب', `تُسجّل الدفعة ويصدر ${receipts} الآن.`],
                    [false, 'لم نتأكد بعد', 'يُحفظ بانتظار التأكيد بلا إيصال، ولا يُنقص المتبقي حتى تؤكده من المالية.']].map(([value, label, note]) => (
                    <label key={label} className={`flex items-start gap-3 rounded-xl p-3 text-sm ring-1 cursor-pointer ${arrived === value ? 'bg-primary-50 ring-primary-300' : 'ring-gray-200'}`}>
                        <input type="radio" name="pay-arrived" checked={arrived === value} onChange={() => onChange(value)} className="mt-1" />
                        <span><b className="block text-gray-800">{label}</b><span className="text-gray-600">{note}</span></span>
                    </label>
                ))}
            </div>
            <p className="mt-2 text-sm text-gray-600">صورة الإشعار وحدها لا تثبت وصول المبلغ.</p>
        </fieldset>
    );
}
