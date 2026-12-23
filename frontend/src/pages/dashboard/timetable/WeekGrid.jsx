import { DAY_NAMES } from '../../../lib/timetable';

/**
 * A week: days down, periods across. `second` is the line under the subject (the teacher in a class's
 * week, the class in a teacher's). With `onPick`, each box is a button.
 */
export default function WeekGrid({ week, lessons, second, onPick }) {
    const boxes = {};
    lessons.forEach((l) => { (boxes[`${l.day}-${l.period}`] ||= []).push(l); });
    const periods = Array.from({ length: week.periods }, (_, i) => i + 1);
    const text = (items) => items.map((l) => (
        <span key={l.id} className="block">
            <span className="block font-bold text-gray-800">{l.subject_name}</span>
            <span className={`block text-xs ${second(l) ? 'text-gray-600' : 'text-red-700'}`}>{second(l) || 'بلا معلم'}</span>
        </span>
    ));
    return (
        <div className="overflow-x-auto">
            <table className="w-full border-collapse text-center text-sm">
                <thead>
                    <tr className="bg-gray-50 text-gray-600">
                        <th scope="col" className="sticky right-0 z-10 border border-gray-200 bg-gray-50 p-2 font-medium print:static">اليوم</th>
                        {periods.map((p) => <th key={p} scope="col" className="min-w-[104px] border border-gray-200 p-2 font-medium print:min-w-0">الحصة {p}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {week.days.map((day) => (
                        <tr key={day}>
                            <th scope="row" className="sticky right-0 z-10 border border-gray-200 bg-white p-2 font-bold text-gray-800 print:static">{DAY_NAMES[day]}</th>
                            {periods.map((p) => {
                                const items = boxes[`${day}-${p}`] || [];
                                return (
                                    <td key={p} className="h-14 border border-gray-200 p-0">
                                        {onPick ? (
                                            <button data-write type="button" onClick={() => onPick(day, p, items[0])}
                                                aria-label={`${DAY_NAMES[day]}، الحصة ${p}: ${items[0] ? `${items[0].subject_name}، ${second(items[0]) || 'بلا معلم'}` : 'فارغة'}`}
                                                className="h-full min-h-14 w-full p-1.5 hover:bg-gray-50">
                                                {items.length ? text(items) : <span className="text-gray-500 print:hidden">+</span>}
                                            </button>
                                        ) : <div className="p-1.5">{text(items)}</div>}
                                    </td>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
