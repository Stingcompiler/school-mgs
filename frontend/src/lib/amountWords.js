/**
 * An amount in Sudanese pounds written out, as on paper receipts:
 * 150000 -> «فقط مئة وخمسون ألف جنيه سوداني لا غير».
 * The noun follows Arabic counting (ألف / ألفان / آلاف, جنيه / جنيهات / جنيهاً).
 */

const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'];
const TEENS = ['', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'];
// [one, two, three to ten]
const SCALES = [
    [1e9, ['مليار', 'ملياران', 'مليارات']],
    [1e6, ['مليون', 'مليونان', 'ملايين']],
    [1e3, ['ألف', 'ألفان', 'آلاف']],
];

function below100(n) {
    if (n <= 10) return ONES[n];
    if (n < 20) return TEENS[n - 10];
    const unit = n % 10;
    return unit ? `${ONES[unit]} و${TENS[Math.floor(n / 10)]}` : TENS[n / 10];
}

function below1000(n) {
    const hundreds = Math.floor(n / 100);
    const rest = n % 100;
    return [hundreds && HUNDREDS[hundreds], rest && below100(rest)].filter(Boolean).join(' و');
}

/** 1-999 of a scale: «ألف», «ألفان», «ثلاثة آلاف», «مئة وخمسون ألف», «مئتا ألف». */
function scaled(n, [one, two, few]) {
    const tail = (m) => {
        if (m === 1) return one;
        if (m === 2) return two;
        if (m <= 10) return `${ONES[m]} ${few}`;
        return `${below100(m)} ${one}`;
    };
    if (n < 100) return tail(n);
    const hundreds = Math.floor(n / 100);
    const rest = n % 100;
    if (!rest) return `${hundreds === 2 ? 'مئتا' : HUNDREDS[hundreds]} ${one}`;
    return `${HUNDREDS[hundreds]} و${tail(rest)}`;
}

/** A whole number in words (0 < n < 10^12). */
export function numberInWords(value) {
    let n = Math.floor(Math.abs(value));
    if (!n) return 'صفر';
    const parts = [];
    for (const [size, forms] of SCALES) {
        const count = Math.floor(n / size);
        if (count) parts.push(scaled(count, forms));
        n %= size;
    }
    if (n) parts.push(below1000(n));
    return parts.join(' و');
}

function pounds(n) {
    if (n === 1) return 'جنيه سوداني واحد';
    if (n === 2) return 'جنيهان سودانيان';
    // A dual right before the noun drops its ن: «ألفا جنيه», «مليونا جنيه», «مئتا جنيه».
    const words = numberInWords(n).replace(/(ألفان|مليونان|ملياران|مئتان)$/, (m) => m.slice(0, -1));
    const last = n % 100;
    if (last >= 3 && last <= 10) return `${words} جنيهات سودانية`;
    if (last >= 11) return `${words} جنيهاً سودانياً`;
    return `${words} جنيه سوداني`;
}

function piasters(n) {
    if (n === 1) return 'قرش واحد';
    if (n === 2) return 'قرشان';
    return n <= 10 ? `${ONES[n]} قروش` : `${below100(n)} قرشاً`;
}

/** «فقط … جنيه سوداني لا غير», with piasters when there are any. */
export function amountInWords(value) {
    const amount = Math.round(Number(value || 0) * 100);
    const whole = Math.floor(amount / 100);
    const cents = amount % 100;
    const parts = [whole && pounds(whole), cents && piasters(cents)].filter(Boolean);
    return parts.length ? `فقط ${parts.join(' و')} لا غير` : '';
}
