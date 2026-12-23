/**
 * Browser titles of the dashboard pages that are not menu entries (those use
 * the menu's label). No student or family names: a title stays in the history
 * of a shared computer, and is the suggested name of a page saved as PDF.
 */
const TITLES = [
    ['students/new', 'إضافة طالب'],
    ['students/import', 'إضافة طلاب من Excel'],
    ['students/missing', 'بيانات ناقصة'],
    ['students/:id', 'ملف طالب'],
    ['students/:id/edit', 'تعديل بيانات طالب'],
    ['students/:id/report-card', 'كشف درجات طالب'],
    ['students/:id/letters', 'شهادات طالب وخطاباته'],
    ['letters', 'شهادات النقل والقيد'],
    ['letters/:id', 'شهادة أو خطاب'],
    ['attendance/class', 'حضور فصل'],
    ['statistics', 'إحصاء المدرسة'],
    ['certificates', 'مرشحو الشهادات'],
    ['sections', 'الفصول'],
    ['receipts/:id', 'إيصال'],
    ['receipts/family/:key', 'إيصال أسرة'],
    ['payroll/:id', 'كشف رواتب'],
    ['exams/:id', 'كشف امتحان'],
    ['offline-payments', 'الدفع دون اتصال'],
    ['offline-payments/:slip', 'سند مؤقت'],
    ['family-messages/:id', 'محادثة مع ولي أمر'],
    ['security', 'أمان الحساب'],
].map(([path, title]) => [new RegExp(`^/dashboard/${path.replace(/:\w+/g, '[^/]+')}/?$`), title]);

export const pageTitle = (pathname, menu) =>
    TITLES.find(([path]) => path.test(pathname))?.[1]
    || menu.find((item) => item.path === pathname.replace(/\/$/, ''))?.label;
