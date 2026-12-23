/** Shared display helpers. */

export const ROLES = {
    admin: 'admin',
    registrar: 'registrar',
    finance: 'finance',
    academic: 'academic',
    teacher: 'teacher',
};

export const ROLE_LABELS = {
    admin: 'المالك (المدير العام)',
    stage_manager: 'مدير المرحلة',
    registrar: 'التسجيل',
    finance: 'المالية',
    academic: 'الشؤون الأكاديمية',
    teacher: 'معلم',
};

export const EXAM_KINDS = [
    { value: 'monthly', label: 'اختبار شهري' },
    { value: 'midterm', label: 'امتحان نصف العام' },
    { value: 'final', label: 'امتحان نهاية العام' },
    { value: 'other', label: 'أخرى' },
];

export const EXAM_STATUS_STYLES = {
    draft: 'bg-amber-100 text-amber-700',
    submitted: 'bg-blue-100 text-blue-700',
    approved: 'bg-purple-100 text-purple-700',
    published: 'bg-green-100 text-green-700',
};

export const OUTCOME_LABELS = {
    passed: { label: 'ناجح', className: 'text-green-700' },
    failed: { label: 'راسب', className: 'text-red-600' },
    incomplete: { label: 'غير مكتمل', className: 'text-gray-400' },
};

/** "85.00" -> "85", "7.50" -> "7.5". */
export function formatMark(value) {
    if (value === null || value === undefined || value === '') return '';
    return String(Number(value));
}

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
    { value: 'exam', label: 'رسوم امتحان الشهادة' },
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

export const SUBSCRIPTION_STATUS_STYLES = {
    trial: 'bg-blue-100 text-blue-700',
    active: 'bg-green-100 text-green-700',
    grace: 'bg-amber-100 text-amber-700',
    expired: 'bg-red-100 text-red-700',
    complimentary: 'bg-purple-100 text-purple-700',
};

export const PLATFORM_EVENT_LABELS = {
    school_created: 'إنشاء مدرسة',
    school_renamed: 'تغيير اسم',
    school_suspended: 'إيقاف مدرسة',
    school_activated: 'تفعيل مدرسة',
    trial_started: 'بداية فترة تجريبية',
    payment_recorded: 'تسجيل دفعة',
    payment_voided: 'إلغاء دفعة',
    extended: 'تمديد',
    plan_changed: 'تغيير الباقة',
    plan_created: 'باقة جديدة',
    plan_updated: 'تعديل باقة',
    complimentary_on: 'جعلها مجانية',
    admin_reset_link: 'رابط كلمة مرور لمدير',
    admin_created: 'إنشاء حساب المدير',
    owner_linked: 'ربط مالك بالمدرسة',
    owner_unlinked: 'إلغاء ربط مالك',
    complimentary_off: 'إلغاء المجانية',
    request_received: 'طلب جديد من الموقع',
    request_status: 'متابعة طلب',
    page_addon_on: 'تفعيل الصفحة التعريفية',
    page_addon_off: 'إلغاء الصفحة التعريفية',
    portal_addon_on: 'تفعيل بوابة أولياء الأمور',
    portal_addon_off: 'إلغاء بوابة أولياء الأمور',
};

// Arabic words with Latin digits everywhere (12/12/2026, 1,575,000), so dates,
// amounts, codes and phone numbers read the same on every screen.
export const LOCALE = 'ar-SD-u-nu-latn';

export function formatDate(value) {
    if (!value) return '-';
    return new Date(value).toLocaleDateString(LOCALE);
}

/** Date and time; `options` as for toLocaleString (default: medium date, short time). */
export function formatDateTime(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
    if (!value) return '-';
    return new Date(value).toLocaleString(LOCALE, options);
}

export const formatNumber = (n) => Number(n || 0).toLocaleString(LOCALE);

/** Arabic counted noun: [one, two, 3-10, 11+]. */
export function countWord(n, [one, two, few, many]) {
    if (n === 1) return one;
    if (n === 2) return two;
    return n <= 10 ? few : many;
}

export const STUDENTS = ['طالب واحد', 'طالبان', 'طلاب', 'طالباً'];

/** «طالب واحد»، «طالبان»، «4 طلاب»، «12 طالباً». */
export function countOf(n, forms) {
    return n === 1 || n === 2 ? countWord(n, forms) : `${formatNumber(n)} ${countWord(n, forms)}`;
}

/** Error text from an api call, or the fallback for generic failures. */
export function errorText(error, fallback) {
    const message = error?.message;
    if (message === 'Session expired') return 'انتهت جلستك. سجّل الدخول مرة أخرى.';
    return message && message !== 'An error occurred' ? message : fallback;
}

export const inputClass =
    'w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all';
export const smallInputClass =
    'w-full px-3 py-2 rounded-lg border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all text-sm';

export const MONTHS = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

/** "2025-09" or (2025, 9) -> "سبتمبر 2025". */
export function monthLabel(yearOrKey, month) {
    if (month === undefined) {
        const [y, m] = String(yearOrKey).split('-').map(Number);
        return `${MONTHS[m - 1]} ${y}`;
    }
    return `${MONTHS[month - 1]} ${yearOrKey}`;
}

export const PAYROLL_STATUS_STYLES = {
    draft: 'bg-amber-100 text-amber-700',
    approved: 'bg-purple-100 text-purple-700',
    paid: 'bg-green-100 text-green-700',
};

// ------------------------------------------------------------ Arabic input

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';

/** «٠٩١٢» or «۰۹۱۲» -> "0912"; the Arabic decimal mark «٫» -> ".". */
export function toLatinDigits(text) {
    return String(text ?? '').replace(/[٠-٩۰-۹٫]/g, (ch) => {
        if (ch === '٫') return '.';
        const i = ARABIC_INDIC.indexOf(ch);
        return String(i >= 0 ? i : PERSIAN.indexOf(ch));
    });
}

/** A search key: hamza/ة/ى variants, diacritics and spaces ignored (same rules as backend arabic.py). */
export function normalizeArabic(text) {
    return toLatinDigits(text)
        .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
        .toLowerCase()
        .replace(/\s+/g, '');
}

/** A typed amount or mark ("١٥٠٬٠٠٠", "150,000") as a number; NaN when it cannot be read. */
/** Today's date in Khartoum as YYYY-MM-DD. toISOString() gives the UTC date, which is yesterday until 02:00. */
export const khartoumToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Khartoum' }).format(new Date());

export function parseNumber(text) {
    const clean = toLatinDigits(text).replace(/[,،٬\s]/g, '');
    return clean === '' ? NaN : Number(clean);
}

/**
 * Number, code and phone fields (inputMode numeric/decimal/tel, or type tel)
 * turn Arabic-Indic digits into Latin ones as they are typed, so every
 * screen and the server see 0912… whatever the phone's keyboard sends.
 * The native setter is used so React still sees the change.
 */
export function watchDigits() {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    document.addEventListener('input', (e) => {
        const el = e.target;
        if (!(el instanceof HTMLInputElement)) return;
        if (!['numeric', 'decimal', 'tel'].includes(el.inputMode) && el.type !== 'tel') return;
        const latin = toLatinDigits(el.value);
        if (latin === el.value) return;
        const caret = el.selectionStart;
        setValue.call(el, latin);
        try { el.setSelectionRange(caret, caret); } catch { /* not a text field */ }
    }, true);
}
