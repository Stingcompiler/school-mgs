import { formatMoney } from '../../lib/format';

export default function FeeSummary({ totals }) {
    const amounts = [
        ['المطلوب', totals.total_charges],
        ['المدفوع', totals.total_paid],
        ['المتبقي', totals.remaining],
    ];

    return (
        <dl className="flex flex-wrap justify-between gap-4 border-y border-gray-200 py-3">
            {amounts.map(([label, amount]) => (
                <div key={label}>
                    <dt className="text-sm text-gray-600">{label}</dt>
                    <dd className="mt-1 font-bold text-gray-900">
                        <bdi>{formatMoney(amount)}</bdi> <span className="text-xs font-normal">ج.س</span>
                    </dd>
                </div>
            ))}
        </dl>
    );
}
