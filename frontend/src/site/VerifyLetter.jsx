import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Loader2, Search } from 'lucide-react';
import api from '../api';
import SiteLayout, { btnPrimary, PageHero, usePageTitle } from './SiteLayout';
import { Field, fieldClass, readErrors } from './forms';
import { formatDate } from '../lib/format';

const Row = ({ label, children }) => (children ? (
    <div className="flex justify-between gap-4 py-2.5"><dt className="text-gray-600">{label}</dt><dd className="font-bold text-gray-900 text-left">{children}</dd></div>
) : null);

function Result({ letter: l }) {
    const issued = l.kind === 'transfer' ? 'شهادة صادرة من المدرسة' : 'خطاب صادر من المدرسة';
    return (
        <div className="mt-6 rounded-2xl bg-white ring-1 ring-gray-200 shadow-sm p-6 sm:p-8" role="status">
            <p className={`rounded-xl px-4 py-3 font-bold ${l.voided_at ? 'bg-red-50 text-red-800' : 'bg-green-50 text-green-800'}`}>
                {l.voided_at ? <>ملغاة: ألغتها المدرسة في <bdi>{formatDate(l.voided_at)}</bdi>، فلا يُعتد بالنسخة المطبوعة.</> : `${issued} وغير ملغاة`}
            </p>
            <dl className="mt-4 divide-y divide-gray-200 text-sm">
                <Row label="المدرسة">{l.school}</Row>
                <Row label="الورقة">{l.kind_display} رقم <bdi>{l.number}</bdi></Row>
                <Row label="اسم الطالب">{l.student}</Row>
                <Row label="الصف والعام">{l.class_name}، <bdi>{l.year}</bdi></Row>
                <Row label="آخر يوم في المدرسة">{l.left_on && <bdi>{formatDate(l.left_on)}</bdi>}</Row>
                <Row label={l.kind === 'transfer' ? 'المنقول إليها' : 'موجّه إلى'}>{l.addressed_to}</Row>
                <Row label="تاريخ الإصدار"><bdi>{formatDate(l.issued_at)}</bdi></Row>
            </dl>
            <p className="mt-4 text-sm leading-7 text-gray-600">قارن هذه البيانات بالورقة التي معك. إن اختلف شيء فالورقة معدّلة. تثبت هذه الصفحة أن المدرسة أصدرت الورقة، ولا تعني اعتماد إدارة التعليم.</p>
        </div>
    );
}

export default function VerifyLetter() {
    usePageTitle('التحقق من شهادة');
    // The scanned code comes after #: it stays on the visitor's device and out of page statistics.
    const { hash } = useLocation();
    const [code, setCode] = useState('');
    const [letter, setLetter] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);

    const check = async (value) => {
        setError('');
        setLetter(null);
        if (!value.trim()) { setError('اكتب الرمز المطبوع أسفل الورقة.'); return; }
        setLoading(true);
        try {
            setLetter(await api.verifyLetter(value.trim()));
        } catch (err) {
            setError(readErrors(err).message);
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        const scanned = decodeURIComponent(hash.slice(1));
        if (scanned) { setCode(scanned); check(scanned); }
    }, [hash]);

    return (
        <SiteLayout>
            <PageHero eyebrow="للمدارس والجهات" title="التحقق من شهادة نقل أو خطاب قيد">
                اكتب الرمز المطبوع أسفل الورقة، أو امسح المربع بكاميرا الهاتف، لترى ما سجّلته المدرسة عند إصدارها.
            </PageHero>
            <section className="max-w-2xl mx-auto px-4 sm:px-6 pb-20">
                <form onSubmit={(e) => { e.preventDefault(); check(code); }} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6 grid sm:grid-cols-[1fr_auto] gap-3 items-end">
                    <Field label="رمز التحقق">
                        <input className={`${fieldClass} uppercase`} value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" autoComplete="off" placeholder="XXXXX-XXXXX" maxLength={20} />
                    </Field>
                    <button type="submit" disabled={loading} className={`${btnPrimary} py-3`}>
                        {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />} تحقق
                    </button>
                </form>
                {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">{error}</p>}
                {letter && <Result letter={letter} />}
            </section>
        </SiteLayout>
    );
}
