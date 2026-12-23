/** Words shared by the timetable screens. Days are numbered as the server does: 0 is Monday. */
export const WEEK_DAYS = [[5, 'السبت'], [6, 'الأحد'], [0, 'الاثنين'], [1, 'الثلاثاء'], [2, 'الأربعاء'], [3, 'الخميس'], [4, 'الجمعة']];
export const DAY_NAMES = Object.fromEntries(WEEK_DAYS);
export const LESSONS = ['حصة واحدة', 'حصتان', 'حصص', 'حصة'];
export const classQuery = ({ grade, section }) => ({ grade, ...(section && { section }) });
