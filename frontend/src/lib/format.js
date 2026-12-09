/** Shared display helpers. */

export const ROLES = {
    admin: 'admin',
    registrar: 'registrar',
    finance: 'finance',
    academic: 'academic',
};

export const ROLE_LABELS = {
    admin: 'الإدارة',
    registrar: 'التسجيل',
    finance: 'المالية',
    academic: 'الشؤون الأكاديمية',
};

export const SPEC_LABELS = { Gen: 'عام', Sci: 'علمي', Lit: 'أدبي' };

export const PAYMENT_METHODS = [
    { value: 'cash', label: 'نقداً' },
    { value: 'bankak', label: 'بنكك' },
    { value: 'bank_transfer', label: 'تحويل بنكي' },
    { value: 'other', label: 'أخرى' },
];

export const FEE_KINDS = [
    { value: 'tuition', label: 'رسوم دراسية' },
    { value: 'registration', label: 'رسوم تسجيل' },
    { value: 'books', label: 'كتب' },
    { value: 'uniform', label: 'زي مدرسي' },
    { value: 'transport', label: 'ترحيل' },
    { value: 'other', label: 'أخرى' },
];

export const CLOSE_DECISIONS = [
    { value: 'promoted', label: 'نقل للصف التالي', needsYear: true },
    { value: 'repeated', label: 'إعادة نفس الصف', needsYear: true },
    { value: 'graduated', label: 'تخرج', needsYear: false },
    { value: 'transferred', label: 'تحويل لمدرسة أخرى', needsYear: false },
    { value: 'withdrawn', label: 'انسحاب', needsYear: false },
];

/** 125000.5 -> "125,000.50" (Latin digits, as on the existing screens). */
export function formatMoney(value) {
    const n = Number(value || 0);
    return n.toLocaleString('en-US', {
        minimumFractionDigits: n % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
    });
}

export function formatDate(value) {
    if (!value) return '-';
    return new Date(value).toLocaleDateString('ar-SD');
}

/** Error text from an api call, or the fallback for generic failures. */
export function errorText(error, fallback) {
    const message = error?.message;
    return message && message !== 'An error occurred' ? message : fallback;
}

export const inputClass =
    'w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all';
export const smallInputClass =
    'w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all text-sm';
