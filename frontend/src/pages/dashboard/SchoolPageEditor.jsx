import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Globe, ImagePlus, Loader2, Lock, Plus, X } from 'lucide-react';
import api from '../../api';
import { errorText, inputClass } from '../../lib/format';
import LoadError from '../../components/common/LoadError';
import RestoredNote from '../../components/common/RestoredNote';
import useFormDraft from '../../components/common/useFormDraft';
import { PLATFORM_CONTACT } from '../../lib/brand';
import { SCHOOL_THEMES, whatsappLink } from '../../lib/schoolThemes';
import { SCHOOL_LAYOUTS } from '../../lib/schoolLayouts';

const TEXT_FIELDS = ['tagline', 'about', 'admissions_note', 'phone', 'whatsapp', 'email', 'address', 'map_url', 'facebook_url'];

function Section({ title, hint, children }) {
    return (
        <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            <h2 className="font-bold text-gray-800">{title}</h2>
            {hint && <p className="text-sm text-gray-600 mt-1">{hint}</p>}
            <div className="mt-5 space-y-4">{children}</div>
        </section>
    );
}

function Label({ text, children, className = '' }) {
    return (
        <label className={`block ${className}`}>
            <span className="block text-sm font-medium text-gray-700 mb-1.5">{text}</span>
            {children}
        </label>
    );
}

function Toggle({ checked, onChange, label, hint }) {
    return (
        <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" className="mt-1 w-4 h-4 accent-green-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
            <span>
                <span className="block text-sm font-medium text-gray-800">{label}</span>
                {hint && <span className="block text-xs text-gray-600">{hint}</span>}
            </span>
        </label>
    );
}

function ImageSlot({ kind, label, url, wide, onUpload, onRemove, busy }) {
    const input = useRef(null);
    return (
        <div>
            <span className="block text-sm font-medium text-gray-700 mb-1.5">{label}</span>
            <div className={`relative rounded-xl border-2 border-dashed border-gray-200 bg-gray-50 overflow-hidden flex items-center justify-center ${wide ? 'h-32 w-full' : 'h-32 w-32'}`}>
                {url ? <img src={url} alt="" className={`w-full h-full ${wide ? 'object-cover' : 'object-contain p-2'}`} />
                    : <ImagePlus className="w-8 h-8 text-gray-300" />}
                {busy && <div className="absolute inset-0 bg-white/70 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-primary-700" /></div>}
            </div>
            <div className="flex gap-2 mt-2">
                <button data-write type="button" onClick={() => input.current?.click()} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 text-sm hover:bg-gray-200">
                    {url ? 'تغيير' : 'رفع صورة'}
                </button>
                {url && <button data-write type="button" onClick={onRemove} className="px-3 py-1.5 rounded-lg text-red-600 text-sm hover:bg-red-50">حذف</button>}
            </div>
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUpload(kind, f); }} />
            <p className="text-xs text-gray-600 mt-1">JPG أو PNG أو WEBP، حتى 3 ميغابايت.</p>
        </div>
    );
}

export default function SchoolPageEditor() {
    const [page, setPage] = useState(null);
    const [form, setForm] = useState(null);
    const [saved, setSaved] = useState(null);
    const draft = useFormDraft('school-page', form, setForm, saved);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState('');
    const [toast, setToast] = useState(null);
    const [loadError, setLoadError] = useState('');

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4500);
    };

    const take = (data) => {
        setPage(data);
        const opened = {
            ...Object.fromEntries(TEXT_FIELDS.map((k) => [k, data[k] || ''])),
            founded_year: data.founded_year || '',
            theme: data.theme,
            layout: data.layout || 'classic',
            highlights: data.highlights || [],
            is_published: data.is_published,
            show_stages: data.show_stages,
            show_student_count: data.show_student_count,
            show_group: data.show_group,
            show_fees: data.show_fees,
            admissions_open: data.admissions_open,
            accept_messages: data.accept_messages,
        };
        setForm(opened);
        setSaved(opened);
    };

    const load = () => {
        setLoadError('');
        api.getSchoolPage().then(take).catch((err) => setLoadError(errorText(err, 'تعذر تحميل صفحة المدرسة')));
    };
    useEffect(load, []);

    if (loadError) return <LoadError message={loadError} onRetry={load} />;
    if (!form) {
        return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-primary-700" /></div>;
    }

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const setFlag = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
    const setHighlight = (i, key, value) => setForm((f) => ({
        ...f, highlights: f.highlights.map((h, j) => (j === i ? { ...h, [key]: value } : h)),
    }));

    const save = async (e) => {
        e?.preventDefault();
        setSaving(true);
        try {
            const data = await api.updateSchoolPage({
                ...form,
                founded_year: form.founded_year ? Number(form.founded_year) : null,
                highlights: form.highlights.filter((h) => h.title.trim()),
            });
            take(data);
            draft.settle();
            notify('success', 'حُفظت الصفحة');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        } finally {
            setSaving(false);
        }
    };

    const upload = async (kind, file) => {
        setUploading(kind);
        try {
            const data = await api.uploadSchoolPageImage(kind, file);
            setPage(data);
            notify('success', 'رُفعت الصورة');
        } catch (err) {
            notify('error', errorText(err, 'تعذر رفع الصورة'));
        } finally {
            setUploading('');
        }
    };

    const removeImage = async (kind) => {
        try {
            setPage(await api.deleteSchoolPageImage(kind));
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحذف'));
        }
    };

    const access = page.access;
    const platformWa = whatsappLink(PLATFORM_CONTACT.whatsapp);
    const publicUrl = `${window.location.origin}${page.url}`;

    return (
        <form onSubmit={save} className="space-y-6 pb-24">
            {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}

            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">صفحة المدرسة</h1>
                    <p className="text-gray-600 mt-1">صفحة تعريفية لمدرستك على المنصة برابط خاص، تشاركها مع أولياء الأمور.</p>
                </div>
                {page.live && (
                    <a href={page.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white shadow text-primary-700 font-bold text-sm">
                        <ExternalLink className="w-4 h-4" /> عرض الصفحة
                    </a>
                )}
            </div>

            <RestoredNote draft={draft} />

            {/* Availability */}
            {!access.enabled ? (
                <div className="rounded-2xl bg-amber-50 ring-1 ring-amber-200 p-5 flex flex-col sm:flex-row gap-4 sm:items-center justify-between">
                    <div className="flex gap-3">
                        <Lock className="w-6 h-6 text-amber-600 shrink-0" />
                        <div>
                            <p className="font-bold text-gray-800">الصفحة التعريفية غير مفعّلة في باقتك</p>
                            <p className="text-sm text-gray-600 mt-1">
                                ضمن الباقات الأعلى، أو إضافة على باقتك. جهّز الصفحة الآن، وتظهر للزوار عند التفعيل.
                            </p>
                        </div>
                    </div>
                    {platformWa && (
                        <a href={`${platformWa}?text=${encodeURIComponent(`أرغب في تفعيل الصفحة التعريفية لمدرسة ${page.school_name}`)}`}
                            target="_blank" rel="noreferrer" className="shrink-0 px-4 py-2 rounded-xl bg-amber-500 text-white font-bold text-sm text-center">
                            اطلب التفعيل
                        </a>
                    )}
                </div>
            ) : (
                <div className={`rounded-2xl p-5 flex flex-col sm:flex-row gap-4 sm:items-center justify-between ${page.live ? 'bg-primary-50 ring-1 ring-primary-200' : 'bg-white border border-gray-200'}`}>
                    <div className="flex gap-3 min-w-0">
                        <Globe className={`w-6 h-6 shrink-0 ${page.live ? 'text-primary-700' : 'text-gray-600'}`} />
                        <div className="min-w-0">
                            <p className="font-bold text-gray-800">{page.live ? 'الصفحة منشورة' : 'الصفحة غير منشورة'}</p>
                            <p className="text-sm text-gray-600 mt-1 truncate" dir="ltr">{publicUrl}</p>
                            <p className="text-xs text-gray-600 mt-1">
                                {access.source === 'addon' ? 'مفعّلة كإضافة على باقتك' : access.source === 'plan' ? 'مضمّنة في باقتك' : 'مفعّلة'}
                            </p>
                        </div>
                    </div>
                    {page.live && (
                        <button type="button" onClick={() => navigator.clipboard?.writeText(publicUrl).then(() => notify('success', 'نُسخ الرابط'))}
                            className="shrink-0 px-4 py-2 rounded-xl bg-white ring-1 ring-primary-200 text-primary-700 font-bold text-sm">
                            نسخ الرابط
                        </button>
                    )}
                </div>
            )}

            <Section title="النشر">
                <Toggle checked={form.is_published} onChange={setFlag('is_published')} label="نشر الصفحة للزوار"
                    hint={access.enabled ? 'أوقفها في أي وقت لإخفاء الصفحة.' : 'ستظهر بعد تفعيل الميزة في اشتراكك.'} />
            </Section>

            <Section title="الهوية" hint="الشعار وصورة الغلاف وقالب الصفحة ولونها.">
                <div className="grid sm:grid-cols-[auto_1fr] gap-6">
                    <ImageSlot kind="logo" label="الشعار" url={page.logo} busy={uploading === 'logo'} onUpload={upload} onRemove={() => removeImage('logo')} />
                    <ImageSlot kind="cover" label="صورة الغلاف" url={page.cover} wide busy={uploading === 'cover'} onUpload={upload} onRemove={() => removeImage('cover')} />
                </div>
                <div role="radiogroup" aria-label="قالب الصفحة">
                    <span className="block text-sm font-medium text-gray-700 mb-2">قالب الصفحة</span>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {SCHOOL_LAYOUTS.map((l) => {
                            const on = form.layout === l.key;
                            return (
                                <button key={l.key} type="button" role="radio" aria-checked={on} onClick={() => setFlag('layout')(l.key)}
                                    className={`text-right rounded-xl p-4 ring-1 transition-colors ${on ? 'ring-2 ring-primary-600 bg-primary-50' : 'ring-gray-200 hover:bg-gray-50'}`}>
                                    <span className="block font-bold text-gray-900">{l.label}</span>
                                    <span className="mt-1 block text-xs text-gray-600 leading-5">{l.text}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div>
                    <span className="block text-sm font-medium text-gray-700 mb-2">لون الصفحة</span>
                    <div className="flex flex-wrap gap-3">
                        {Object.entries(SCHOOL_THEMES).map(([key, t]) => (
                            <button key={key} type="button" onClick={() => setFlag('theme')(key)} title={t.label}
                                className={`w-10 h-10 rounded-full ring-offset-2 transition-all ${form.theme === key ? 'ring-2 ring-gray-800 scale-110' : ''}`}
                                style={{ background: t.main }} aria-label={t.label} />
                        ))}
                    </div>
                </div>
            </Section>

            <Section title="التعريف">
                <Label text="عبارة قصيرة تحت الاسم">
                    <input className={inputClass} value={form.tagline} onChange={set('tagline')} maxLength={200} placeholder="مثال: نبني جيلاً واعياً منذ 1998" />
                </Label>
                <Label text="عن المدرسة">
                    <textarea className={`${inputClass} min-h-[140px]`} value={form.about} onChange={set('about')} placeholder="رؤية المدرسة ورسالتها ونبذة عنها" />
                </Label>
                <Label text="سنة التأسيس" className="max-w-[200px]">
                    <input className={inputClass} type="text" inputMode="numeric" min="1800" max="2100" value={form.founded_year} onChange={set('founded_year')} />
                </Label>
                <Toggle checked={form.show_stages} onChange={setFlag('show_stages')} label="إظهار المراحل والصفوف" hint="تُؤخذ من مراحل المدرسة وصفوفها المفعّلة في الإعدادات، وتتحدّث معها." />
                {form.show_stages && (
                    <Toggle checked={form.show_fees} onChange={setFlag('show_fees')} label="إظهار الرسوم الدراسية"
                        hint="الرسوم السنوية لكل صف وعدد أقساطه من خطط الرسوم في الإعدادات للعام الحالي، وتتحدّث معها." />
                )}
                <Toggle checked={form.show_student_count} onChange={setFlag('show_student_count')} label="إظهار عدد الطلاب" hint="عدد المسجلين في العام الحالي." />
                <Toggle checked={form.show_group} onChange={setFlag('show_group')} label="إظهار مدارس المجموعة"
                    hint="روابط لصفحات مدارس المالك الأخرى المنشورة (باقة المؤسسات)." />
            </Section>

            <Section title="ما يميز المدرسة" hint="حتى ست نقاط تظهر كبطاقات.">
                {form.highlights.map((h, i) => (
                    <div key={i} className="grid sm:grid-cols-[1fr_2fr_auto] gap-2 items-start">
                        <input className={inputClass} value={h.title} onChange={(e) => setHighlight(i, 'title', e.target.value)} maxLength={80} placeholder="العنوان" />
                        <input className={inputClass} value={h.text} onChange={(e) => setHighlight(i, 'text', e.target.value)} maxLength={300} placeholder="وصف قصير (اختياري)" />
                        <button type="button" onClick={() => setForm((f) => ({ ...f, highlights: f.highlights.filter((_, j) => j !== i) }))}
                            className="p-3 rounded-xl text-red-500 hover:bg-red-50" aria-label="حذف"><X className="w-5 h-5" /></button>
                    </div>
                ))}
                {form.highlights.length < 6 && (
                    <button type="button" onClick={() => setForm((f) => ({ ...f, highlights: [...f.highlights, { title: '', text: '' }] }))}
                        className="flex items-center gap-2 text-primary-700 font-bold text-sm"><Plus className="w-4 h-4" /> إضافة نقطة</button>
                )}
            </Section>

            <Section title="التسجيل">
                <Toggle checked={form.admissions_open} onChange={setFlag('admissions_open')} label="التسجيل مفتوح الآن" hint="تظهر شارة «التسجيل مفتوح» في الصفحة ودليل المدارس." />
                {form.admissions_open && (
                    <Label text="تفاصيل التسجيل">
                        <input className={inputClass} value={form.admissions_note} onChange={set('admissions_note')} maxLength={300} placeholder="مثال: التسجيل للعام 2027 مفتوح حتى نهاية فبراير" />
                    </Label>
                )}
            </Section>

            <Section title="التواصل" hint="رسائل الزوار تصل إلى صفحة «الرسائل» في لوحة المدرسة.">
                <Toggle checked={form.accept_messages} onChange={setFlag('accept_messages')} label="استقبال الرسائل من الصفحة" />
                <div className="grid sm:grid-cols-2 gap-4">
                    <Label text="الهاتف"><input className={inputClass} dir="ltr" inputMode="tel" value={form.phone} onChange={set('phone')} maxLength={30} /></Label>
                    <Label text="واتساب"><input className={inputClass} dir="ltr" inputMode="tel" value={form.whatsapp} onChange={set('whatsapp')} maxLength={30} placeholder="0912345678" /></Label>
                    <Label text="البريد"><input className={inputClass} dir="ltr" type="email" value={form.email} onChange={set('email')} /></Label>
                    <Label text="العنوان"><input className={inputClass} value={form.address} onChange={set('address')} maxLength={300} /></Label>
                    <Label text="رابط الموقع على خرائط Google"><input className={inputClass} dir="ltr" value={form.map_url} onChange={set('map_url')} placeholder="https://maps.app.goo.gl/..." /></Label>
                    <Label text="صفحة فيسبوك"><input className={inputClass} dir="ltr" value={form.facebook_url} onChange={set('facebook_url')} placeholder="https://facebook.com/..." /></Label>
                </div>
            </Section>

            <div className="save-bar fixed bottom-0 left-0 right-0 lg:right-72 bg-white/95 backdrop-blur border-t border-gray-100 p-4 flex justify-end gap-3 print:hidden z-30">
                <button type="submit" disabled={saving} className="px-6 py-2.5 rounded-xl bg-primary-700 text-white font-bold disabled:opacity-60 flex items-center gap-2">
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />} حفظ الصفحة
                </button>
            </div>
        </form>
    );
}
