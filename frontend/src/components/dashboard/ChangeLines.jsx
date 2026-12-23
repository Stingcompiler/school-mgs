import { formatDate, formatMoney } from '../../lib/format';

function Value({ item, side }) {
    const value = item[side];
    if (item.type === 'money') return <bdi>{formatMoney(value || 0)} ج.س</bdi>;
    return <bdi>{item.type === 'date' ? formatDate(value) : value}</bdi>;
}

/** What one operation changed, a line for each thing: before, then after. */
export default function ChangeLines({ items }) {
    return (
        <ul className="space-y-0.5 text-sm text-gray-700">
            {items.map((i, n) => {
                const what = <>{i.label}{i.of && <> ({i.of})</>}</>;
                // Things that appear or go away, not values that change.
                if (['charge', 'item', 'enrollment', 'student', 'slip'].includes(i.field)) {
                    return <li key={n} className="break-words">{i.new ? 'أُضيف: ' : 'حُذف: '}{what} <b className="font-bold text-gray-900"><Value item={i} side={i.new ? 'new' : 'old'} /></b></li>;
                }
                return (
                    <li key={n} className="break-words">{what}: {
                        !i.old && i.type !== 'money' ? <>كان فارغاً، وأصبح <b className="text-gray-900"><Value item={i} side="new" /></b></>
                            : !i.new && i.type !== 'money' ? <>حُذف، وكان <Value item={i} side="old" /></>
                                : <>من <Value item={i} side="old" /> إلى <b className="text-gray-900"><Value item={i} side="new" /></b></>
                    }</li>
                );
            })}
        </ul>
    );
}
