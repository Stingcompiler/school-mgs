import { useEffect, useId, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { inputClass } from '../../lib/format';
import useDialog from './useDialog';

/**
 * Asks before an action that changes records. The confirm button names the
 * action («إلغاء الإيصال رقم 12»), never a bare «تأكيد».
 *
 * `reasonLabel`: also asks for a reason (required), passed to onConfirm(reason).
 * `children`: extra fields shown under the message (e.g. payment method).
 * `busy`: the action is running; buttons wait.
 */
function ConfirmDialog({
    isOpen, onClose, onConfirm, title, message, confirmLabel = 'تأكيد', isDestructive = false,
    reasonLabel, busy = false, error = '', children,
}) {
    const id = useId();
    const [reason, setReason] = useState('');
    const [missing, setMissing] = useState(false);

    const dialog = useDialog(isOpen, onClose, busy);
    useEffect(() => {
        if (!isOpen) { setReason(''); setMissing(false); }
    }, [isOpen]);

    if (!isOpen) return null;

    const confirm = () => {
        if (reasonLabel && !reason.trim()) { setMissing(true); return; }
        onConfirm(reason.trim());
    };

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4 backdrop-in">
            {/* Never taller than the screen (a phone on its side): it scrolls inside. */}
            <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-message`}
                className="bg-white rounded-2xl w-full max-w-md shadow-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain dialog-in">
                <div className="flex items-center justify-between p-6 border-b border-gray-100">
                    <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isDestructive ? 'bg-red-100 text-red-600' : 'bg-primary-100 text-primary-600'}`}>
                            <AlertTriangle className="w-5 h-5" aria-hidden />
                        </div>
                        <h2 id={`${id}-title`} className="font-bold text-gray-800 text-lg">{title}</h2>
                    </div>
                    <button onClick={onClose} disabled={busy} aria-label="إغلاق" className="p-2 rounded-lg hover:bg-gray-100 transition-colors">
                        <X className="w-5 h-5 text-gray-600" />
                    </button>
                </div>

                <div className="p-6 space-y-4">
                    <p id={`${id}-message`} className="text-gray-700 leading-relaxed">{message}</p>
                    {children}
                    {reasonLabel && (
                        <div>
                            <label htmlFor={`${id}-reason`} className="block text-gray-700 font-medium mb-2">{reasonLabel}</label>
                            <textarea id={`${id}-reason`} rows={2} value={reason} autoFocus
                                onChange={(e) => { setReason(e.target.value); setMissing(false); }}
                                aria-invalid={missing} className={inputClass} />
                            {missing && <p className="mt-1 text-sm text-red-700">اكتب السبب أولاً.</p>}
                        </div>
                    )}
                    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                </div>

                <div className="p-6 bg-gray-50 flex gap-3">
                    <button onClick={confirm} disabled={busy}
                        className={`flex-1 py-2.5 rounded-xl font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50 ${isDestructive ? 'bg-red-700' : 'bg-primary-700'}`}>
                        {busy ? 'جارٍ التنفيذ…' : confirmLabel}
                    </button>
                    <button onClick={onClose} disabled={busy}
                        className="flex-1 py-2.5 rounded-xl border border-gray-300 font-medium text-gray-700 hover:bg-gray-100 transition-colors">
                        تراجع
                    </button>
                </div>
            </div>
        </div>
    );
}

export default ConfirmDialog;
