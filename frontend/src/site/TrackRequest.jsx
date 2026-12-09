import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Circle, Loader2, Search } from 'lucide-react';
import api from '../api';
import SiteLayout, { btnPrimary, PageHero, usePageTitle } from './SiteLayout';
import { Field, fieldClass, readErrors } from './forms';

// The usual path of a request; "closed" ends it early.
const PATH = [
    { value: 'new', label: 'تم الاستلام' },
    { value: 'contacted', label: 'تم التواصل' },
    { value: 'scheduled', label: 'تم تحديد موعد' },
    { value: 'trial', label: 'بدأت التجربة' },
    { value: 'done', label: 'مكتمل' },
];

const formatDateTime = (value) => new Date(value).toLocaleString('ar-SD', {
    day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
});

function Result({ data }) {
    const reached = PATH.findIndex((s) => s.value === data.status);
    const closed = data.status === 'closed';
    return (
        <div className="animate-fadeIn">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="text-sm text-gray-500">{data.kind}{data.school_name && ` · ${data.school_name}`}</p>
                    <p className="text-2xl font-extrabold text-gray-900 mt-1" dir="ltr">{data.code}</p>
                </div>
                <span className={`rounded-full px-4 py-1.5 text-sm font-bold ${closed ? 'bg-gray-100 text-gray-600' : 'bg-primary-100 text-primary-800'}`}>
                    {data.status_display}
                </span>
            </div>

            {!closed && (
                <ol className="mt-8 grid grid-cols-5 gap-1">
                    {PATH.map((step, i) => {
                        const done = i <= reached;
                        return (
                            <li key={step.value} className="text-center">
                                <div className={`h-1.5 rounded-full ${done ? 'gradient-primary' : 'bg-gray-200'}`} />
                                <p className={`mt-2 text-[11px] sm:text-xs ${done ? 'text-primary-800 font-bold' : 'text-gray-400'}`}>{step.label}</p>
                            </li>
                        );
                    })}
                </ol>
            )}

            <h3 className="mt-10 mb-4 font-bold text-gray-900">سجل الطلب</h3>
            <ol className="relative border-r-2 border-gray-100 mr-2 space-y-6">
                {[...data.updates].reverse().map((u, i) => (
                    <li key={i} className="relative pr-6">
                        <span className="absolute -right-[9px] top-0.5 bg-white">
                            {i === 0 ? <CheckCircle2 className="w-4 h-4 text-primary-600" /> : <Circle className="w-4 h-4 text-gray-300" />}
                        </span>
                        <p className="text-sm font-bold text-gray-800">{u.status_display}</p>
                        {u.note && <p className="text-sm text-gray-600 leading-7 mt-0.5">{u.note}</p>}
                        <p className="text-xs text-gray-400 mt-1">{formatDateTime(u.created_at)}</p>
                    </li>
                ))}
            </ol>
        </div>
    );
}

export default function TrackRequest() {
    usePageTitle('تتبع طلبك');
    const [params] = useSearchParams();
    const [code, setCode] = useState(params.get('code') || '');
    const [phone, setPhone] = useState('');
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const submit = async (e) => {
        e.preventDefault();
        setError('');
        if (!code.trim() || !phone.trim()) {
            setError('أدخل رقم الطلب ورقم الهاتف.');
            return;
        }
        setLoading(true);
        try {
            setData(await api.trackPlatformRequest(code.trim(), phone.trim()));
        } catch (err) {
            setData(null);
            setError(readErrors(err).message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <SiteLayout>
            <PageHero eyebrow="تتبع طلبك" title="أين وصل طلبك؟">
                أدخل رقم الطلب الذي وصلك عند الإرسال، ورقم الهاتف الذي سجلته فيه.
            </PageHero>
            <section className="max-w-2xl mx-auto px-4 sm:px-6 pb-20">
                <form onSubmit={submit} className="rounded-2xl bg-white ring-1 ring-gray-200 shadow-xl shadow-gray-900/5 p-6 grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                    <Field label="رقم الطلب">
                        <input className={`${fieldClass} uppercase`} value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" placeholder="SM-XXXXXX" maxLength={12} />
                    </Field>
                    <Field label="رقم الهاتف">
                        <input className={fieldClass} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" dir="ltr" placeholder="0912345678" maxLength={20} />
                    </Field>
                    <button type="submit" disabled={loading} className={`${btnPrimary} py-3`}>
                        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />} تتبع
                    </button>
                </form>

                {error && <p className="mt-5 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}

                {data && (
                    <div className="mt-6 rounded-2xl bg-white ring-1 ring-gray-200 p-6 sm:p-8">
                        <Result data={data} />
                    </div>
                )}

                {!data && (
                    <p className="mt-8 text-center text-sm text-gray-500">
                        لم ترسل طلباً بعد؟ <Link to="/trial" className="text-primary-700 font-bold">احجز تجربتك المجانية</Link>
                    </p>
                )}
            </section>
        </SiteLayout>
    );
}
