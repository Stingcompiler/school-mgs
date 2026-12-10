import { AlertTriangle, RotateCw } from 'lucide-react';

/** A page whose data did not arrive: say so, and offer to try again (never show empty figures instead). */
export default function LoadError({ message, onRetry }) {
    return (
        <div role="alert" className="max-w-md mx-auto my-16 bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 text-center">
            <AlertTriangle className="w-8 h-8 mx-auto text-amber-600" aria-hidden />
            <p className="mt-3 font-bold text-gray-900">{message}</p>
            <p className="mt-1 text-sm text-gray-600">تحقق من الاتصال ثم أعد المحاولة. إن تكرر الخطأ فتواصل مع الدعم.</p>
            {onRetry && (
                <button type="button" onClick={onRetry}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary-600 text-white text-sm font-bold hover:bg-primary-700">
                    <RotateCw className="w-4 h-4" aria-hidden /> إعادة المحاولة
                </button>
            )}
        </div>
    );
}
