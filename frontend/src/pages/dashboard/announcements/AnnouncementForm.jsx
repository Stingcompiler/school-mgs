import { useEffect, useRef, useState } from 'react';
import api from '../../../api';
import LoadError from '../../../components/common/LoadError';
import RestoredNote from '../../../components/common/RestoredNote';
import useFormDraft from '../../../components/common/useFormDraft';
import { ErrorBox, Modal } from '../../../components/students/EnrollmentModals';
import { useAuth } from '../../../context/AuthContext';
import { FAMILIES, TO_FAMILIES } from '../../../lib/announcements';
import { newKey } from '../../../lib/attempt';
import { countOf, errorText, inputClass, khartoumToday } from '../../../lib/format';
import AudiencePicker from './AudiencePicker';

const inDays = (n) => new Date(Date.parse(khartoumToday()) + n * 86_400_000).toISOString().slice(0, 10);
const NOBODY = { whole: false, grades: new Set(), sections: new Set() };

/** Write a new announcement, or correct the text and last day of one already published. */
export default function AnnouncementForm({ announcement: old, portalEnabled, onClose, onSaved }) {
    const { stageLimited } = useAuth();
    const [opened] = useState({ title: old?.title || '', body: old?.body || '', shown_until: old && old.state === 'shown' ? old.shown_until : inDays(14) });
    const [form, setForm] = useState(opened);
    const draft = useFormDraft(`announcement-${old?.id || 'new'}`, form, setForm, opened);
    const [audience, setAudience] = useState(NOBODY);
    const [grades, setGrades] = useState(null);
    const [failed, setFailed] = useState('');
    const [reach, setReach] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const attempt = useRef(newKey()); // the same until the server answers, so a retry publishes once

    const load = () => {
        if (old) return;
        setFailed('');
        Promise.all([api.getGradeLevels(true), api.getSections()])
            .then(([g, s]) => setGrades(g.map((x) => ({ ...x, sections: s.filter((y) => y.grade_level === x.id) }))))
            .catch((err) => setFailed(errorText(err, 'تعذر تحميل الصفوف')));
    };
    useEffect(load, []);

    const chosen = audience.whole || audience.grades.size > 0 || audience.sections.size > 0;
    const who = audience.whole ? { whole_school: true } : { grades: [...audience.grades], sections: [...audience.sections] };
    const whoKey = JSON.stringify(who);
    useEffect(() => {
        setReach(null);
        if (old || !chosen) return undefined;
        let live = true;
        // Only a help: without it the announcement is published all the same.
        const timer = setTimeout(() => api.getAnnouncementReach(JSON.parse(whoKey)).then((r) => live && setReach(r)).catch(() => {}), 300);
        return () => { live = false; clearTimeout(timer); };
    }, [whoKey, chosen, old]);

    const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
    const submit = async (e) => {
        e.preventDefault();
        if (!old && !chosen) { setError('اختر لمن هذا الإعلان.'); return; }
        setBusy(true);
        setError('');
        try {
            const result = await (old ? api.updateAnnouncement(old.id, form)
                : api.publishAnnouncement({ ...form, ...who, attempt: attempt.current }));
            draft.clear();
            onSaved(result);
        } catch (err) {
            setError(err.offline ? 'انقطع الاتصال قبل وصول الرد. أعد المحاولة من هنا عند عودته: إن كان الإعلان قد نُشر فلن يُنشر مرتين.' : errorText(err, 'تعذر حفظ الإعلان'));
            setBusy(false);
        }
    };

    return (
        <Modal title={old ? 'تعديل الإعلان' : 'إعلان جديد'} subtitle={old && 'يتغير النص في البوابة دون إشعار جديد.'} onClose={onClose}>
            {failed ? <LoadError message={failed} onRetry={load} /> : !old && !grades ? <p role="status" className="text-gray-600">جارٍ التحميل…</p> : (
                <form onSubmit={submit} className="space-y-5">
                    <RestoredNote draft={draft} />
                    {!old && <AudiencePicker grades={grades} value={audience} onChange={setAudience} stageLimited={stageLimited} />}
                    {reach && (
                        <p aria-live="polite" className="text-sm text-gray-700">
                            {reach.families === 0 ? 'لا يوجد في العام الحالي طلاب مقيدون هنا.' : <>
                                يخص {countOf(reach.families, TO_FAMILIES)}.
                                {portalEnabled && (reach.with_portal === 0 ? ' لم تفعّل أي منها حساب البوابة، فأرسل لها نص واتساب بعد النشر.'
                                    : reach.with_portal < reach.families ? ` فعّلت حساب البوابة منها ${countOf(reach.with_portal, FAMILIES)}، وللبقية أرسل نص واتساب بعد النشر.`
                                        : ' كلها فعّلت حساب البوابة.')}
                            </>}
                        </p>
                    )}
                    <label className="block font-medium text-gray-700">العنوان
                        <input required maxLength={120} value={form.title} onChange={set('title')} className={`${inputClass} mt-2`} />
                    </label>
                    <label className="block font-medium text-gray-700">النص
                        <textarea required rows={6} maxLength={2000} value={form.body} onChange={set('body')} className={`${inputClass} mt-2`} />
                    </label>
                    <label className="block font-medium text-gray-700">آخر يوم يظهر فيه
                        <input type="date" required min={khartoumToday()} max={inDays(366)} value={form.shown_until} onChange={set('shown_until')} className={`${inputClass} mt-2`} />
                    </label>
                    <ErrorBox error={error} />
                    <button type="submit" disabled={busy} className="w-full rounded-xl bg-primary-700 py-3.5 font-bold text-white disabled:opacity-50">
                        {busy ? 'جارٍ الحفظ…' : old ? 'حفظ التعديل' : portalEnabled ? 'نشر في البوابة' : 'حفظ وتجهيز نص واتساب'}
                    </button>
                </form>
            )}
        </Modal>
    );
}
