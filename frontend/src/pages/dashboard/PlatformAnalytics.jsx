import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Laptop, Smartphone, Tablet } from 'lucide-react';
import api from '../../api';
import LoadError from '../../components/common/LoadError';
import { useAuth } from '../../context/AuthContext';
import { LOCALE, errorText, formatMoney } from '../../lib/format';

const PERIODS = [
    { days: 1, label: 'اليوم' },
    { days: 7, label: '7 أيام' },
    { days: 30, label: '30 يوماً' },
    { days: 90, label: '90 يوماً' },
    { days: 365, label: 'سنة' },
];

const SECTIONS = [
    { value: '', label: 'الكل' },
    { value: 'public', label: 'الموقع العام' },
    { value: 'dashboard', label: 'لوحة الإدارة' },
];

const DEVICES = {
    mobile: { label: 'هاتف', icon: Smartphone },
    tablet: { label: 'جهاز لوحي', icon: Tablet },
    desktop: { label: 'حاسوب', icon: Laptop },
};

const SECTION_LABELS = { public: 'الموقع العام', dashboard: 'لوحة الإدارة' };

let regionNames = null;
function countryName(code) {
    try {
        regionNames = regionNames || new Intl.DisplayNames(['ar'], { type: 'region' });
        return regionNames.of(code);
    } catch {
        return code;
    }
}

function flag(code) {
    return code.toUpperCase().replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
}

function change(current, previous) {
    if (!previous) return null;
    const pct = Math.round(((current - previous) / previous) * 100);
    return pct;
}

/** Visitors to the website and dashboards: how many, from where, on what devices. */
function PlatformAnalytics() {
    const { isPlatformAdmin } = useAuth();
    const [days, setDays] = useState(30);
    const [section, setSection] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!isPlatformAdmin) return;
        setError(null);
        api.getPlatformAnalytics(days, section).then(setData)
            .catch((err) => setError(errorText(err, 'تعذر تحميل الإحصائيات')));
    }, [days, section, isPlatformAdmin, attempt]);

    if (!isPlatformAdmin) return <Navigate to="/dashboard" replace />;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">إحصائيات المنصة</h1>
                    <p className="text-gray-600 text-sm">زوار الموقع ولوحات المدارس، من أين جاؤوا وبأي أجهزة.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <div className="flex bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-1">
                        {SECTIONS.map((s) => (
                            <button key={s.value} onClick={() => setSection(s.value)}
                                className={`px-3 py-1.5 rounded-lg text-sm ${section === s.value ? 'bg-primary-600 text-white' : 'text-gray-600'}`}>
                                {s.label}
                            </button>
                        ))}
                    </div>
                    <div className="flex bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-1">
                        {PERIODS.map((p) => (
                            <button key={p.days} onClick={() => setDays(p.days)}
                                className={`px-3 py-1.5 rounded-lg text-sm ${days === p.days ? 'bg-primary-600 text-white' : 'text-gray-600'}`}>
                                {p.label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* A failed load must not leave the previous period's figures looking current. */}
            {error ? <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />
                : data ? <Report data={data} /> : <p className="text-gray-600">جاري التحميل...</p>}
        </div>
    );
}

function Kpi({ label, value, delta, hint }) {
    return (
        <div className="py-1">
            <p className="text-xs text-gray-600">{label}</p>
            <p className="text-xl font-bold text-gray-800">{formatMoney(value)}</p>
            {delta !== null && delta !== undefined && (
                <p className={`text-xs ${delta >= 0 ? 'text-green-600' : 'text-red-600'}`} dir="ltr">
                    {delta >= 0 ? '+' : ''}{delta}% <span className="text-gray-600">عن الفترة السابقة</span>
                </p>
            )}
            {hint && <p className="text-xs text-gray-600">{hint}</p>}
        </div>
    );
}

function Report({ data }) {
    const { totals, previous } = data;
    if (!totals.views && !data.today.views && !data.live) {
        return <p className="border-y border-gray-200 py-6 text-gray-600">لم تُسجّل زيارات في الفترة المختارة.</p>;
    }
    const countryTotal = data.countries.reduce((sum, c) => sum + c.visitors, 0) + data.unknown_country_visitors;
    const deviceTotal = data.devices.reduce((sum, d) => sum + d.visitors, 0) || 1;
    return (
        <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-x-4 gap-y-2 border-y border-gray-200 py-3">
                <Kpi label="الزوار" value={totals.visitors} delta={change(totals.visitors, previous.visitors)} />
                <Kpi label="الزيارات (الجلسات)" value={totals.sessions} delta={change(totals.sessions, previous.sessions)} />
                <Kpi label="مشاهدات الصفحات" value={totals.views} delta={change(totals.views, previous.views)} />
                <Kpi label="زوار اليوم" value={data.today.visitors} hint={`${data.today.views} مشاهدة`} />
                <Kpi label="الآن" value={data.live} hint="خلال آخر 5 دقائق" />
            </div>

            {data.days > 1 && <DailyChart daily={data.daily} />}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card title="الدول">
                    {data.countries.length === 0 && data.unknown_country_visitors === 0 && <Empty />}
                    <Bars
                        rows={[
                            ...data.countries.map((c) => ({
                                key: c.key, label: <span><span className="ml-2">{flag(c.key)}</span>{countryName(c.key)}</span>,
                                value: c.visitors,
                            })),
                            ...(data.unknown_country_visitors ? [{ key: '?', label: 'غير معروفة', value: data.unknown_country_visitors }] : []),
                        ]}
                        total={countryTotal}
                    />
                </Card>

                <Card title="نوع الجهاز">
                    {data.devices.length === 0 ? <Empty /> : (
                        <div className="grid grid-cols-3 gap-3 mb-5">
                            {['mobile', 'desktop', 'tablet'].map((key) => {
                                const row = data.devices.find((d) => d.key === key);
                                const { icon: Icon, label } = DEVICES[key];
                                const pct = Math.round(((row?.visitors || 0) / deviceTotal) * 100);
                                return (
                                    <div key={key} className="rounded-xl bg-gray-50 p-3 text-center">
                                        <Icon className="w-6 h-6 mx-auto text-primary-600" />
                                        <p className="text-sm text-gray-600 mt-1">{label}</p>
                                        <p className="text-lg font-bold text-gray-800">{pct}%</p>
                                        <p className="text-xs text-gray-600">{row?.visitors || 0} زائر</p>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    <SubList title="نظام التشغيل" rows={data.os} />
                </Card>

                <Card title="ماركات الهواتف والأجهزة اللوحية">
                    {data.brands.length === 0 ? <Empty /> : <Bars rows={data.brands.map((b) => ({ key: b.key, label: b.key, value: b.visitors }))} />}
                    {data.models.length > 0 && <SubList title="أكثر الطرازات" rows={data.models} mono />}
                    <p className="text-xs text-gray-600 mt-3">
                        يظهر طراز هواتف أندرويد عند التصفح من Chrome أو Edge الحديث؛ متصفح Safari لا يكشف طراز الآيفون.
                    </p>
                </Card>

                <Card title="المتصفحات">
                    {data.browsers.length === 0 ? <Empty /> : <Bars rows={data.browsers.map((b) => ({ key: b.key, label: b.key, value: b.visitors }))} />}
                </Card>

                <Card title="أكثر الصفحات زيارة">
                    {data.pages.length === 0 ? <Empty /> : (
                        <Bars rows={data.pages.map((p) => ({ key: p.key, label: <span className="font-mono text-xs" dir="ltr">{p.key}</span>, value: p.views }))} unit="مشاهدة" />
                    )}
                </Card>

                <Card title="مصادر الزيارات">
                    {data.referrers.length === 0 ? <p className="text-sm text-gray-600">كل الزيارات مباشرة (بلا موقع محيل).</p> : (
                        <Bars rows={data.referrers.map((r) => ({ key: r.key, label: <span dir="ltr">{r.key}</span>, value: r.visitors }))} />
                    )}
                    {data.sections.length > 0 && (
                        <SubList title="القسم" rows={data.sections.map((s) => ({ ...s, key: SECTION_LABELS[s.key] || s.key }))} />
                    )}
                </Card>
            </div>

            <p className="text-xs text-gray-600">
                لا يُحفظ عنوان IP ولا أي بيانات شخصية: الزائر رقم عشوائي في متصفحه، والدولة تُستنتج من المنطقة الزمنية للجهاز
                (أو من Cloudflare إن كان الموقع خلفه). المتصفحات المفعّل فيها «عدم التتبع» لا تُحتسب.
            </p>
        </div>
    );
}

function Card({ title, children }) {
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            <h2 className="font-bold text-gray-800 mb-4">{title}</h2>
            {children}
        </div>
    );
}

function Empty() {
    return <p className="text-sm text-gray-600">لا توجد بيانات في هذه الفترة.</p>;
}

function Bars({ rows, total, unit = 'زائر' }) {
    const sum = total || rows.reduce((s, r) => s + r.value, 0) || 1;
    const max = Math.max(1, ...rows.map((r) => r.value));
    return (
        <div className="space-y-2">
            {rows.map((row) => (
                <div key={row.key}>
                    <div className="flex justify-between text-sm">
                        <span className="text-gray-700">{row.label}</span>
                        <span className="text-gray-600">{row.value} {unit} · {Math.round((row.value / sum) * 100)}%</span>
                    </div>
                    <div className="h-2 bg-gray-100 rounded-full mt-1">
                        <div className="h-2 rounded-full bg-primary-500" style={{ width: `${(row.value / max) * 100}%` }} />
                    </div>
                </div>
            ))}
        </div>
    );
}

function SubList({ title, rows, mono }) {
    if (!rows.length) return null;
    return (
        <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs text-gray-600 mb-2">{title}</p>
            <div className="flex flex-wrap gap-2">
                {rows.map((r) => (
                    <span key={r.key} className="px-2 py-1 rounded-lg bg-gray-50 text-xs text-gray-700">
                        <span className={mono ? 'font-mono' : ''} dir={mono ? 'ltr' : undefined}>{r.key}</span>
                        <span className="text-gray-600"> · {r.visitors}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}

function DailyChart({ daily }) {
    const max = Math.max(1, ...daily.map((d) => d.visitors));
    const step = Math.ceil(daily.length / 10);
    return (
        <Card title="الزوار يومياً">
            <div className="flex items-end gap-[2px] h-40" dir="ltr">
                {daily.map((d) => (
                    <div key={d.date} className="flex-1 h-full flex flex-col justify-end group relative">
                        <div className="w-full rounded-t bg-primary-500 group-hover:bg-primary-700"
                            style={{ height: `${(d.visitors / max) * 100}%`, minHeight: d.visitors ? 3 : 1 }} />
                        <div className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 hidden group-hover:block whitespace-nowrap bg-gray-800 text-white text-xs rounded px-2 py-1 z-10" dir="rtl">
                            {new Date(d.date).toLocaleDateString(LOCALE)}: {d.visitors} زائر، {d.views} مشاهدة
                        </div>
                    </div>
                ))}
            </div>
            <div className="flex gap-[2px] mt-1" dir="ltr">
                {daily.map((d, i) => (
                    <span key={d.date} className="flex-1 text-[10px] text-gray-600 text-center">
                        {i % step === 0 ? d.date.slice(5) : ''}
                    </span>
                ))}
            </div>
        </Card>
    );
}

export default PlatformAnalytics;
