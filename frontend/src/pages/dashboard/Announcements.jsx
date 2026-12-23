/** The school's announcements to families: publish, correct, withdraw, and the WhatsApp text for each class. */
import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import api from '../../api';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import LoadError from '../../components/common/LoadError';
import SectionNav from '../../components/dashboard/SectionNav';
import { useAuth } from '../../context/AuthContext';
import { ACCOUNTS } from '../../lib/announcements';
import { countOf, errorText, formatDate } from '../../lib/format';
import AnnouncementForm from './announcements/AnnouncementForm';
import WhatsappTexts from './announcements/WhatsappTexts';

const TABS = [{ key: 'shown', label: 'الظاهرة الآن' }, { key: 'ended', label: 'المنتهية' }];
const button = 'rounded-xl bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-200';

export default function Announcements() {
    const { readOnly } = useAuth();
    const [tab, setTab] = useState('shown');
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState('');
    const [open, setOpen] = useState(null); // {type: 'new' | 'edit' | 'texts' | 'withdraw', a}
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const request = useRef(0);

    const load = () => {
        const id = ++request.current;
        setFailed('');
        api.getAnnouncements(tab === 'ended').then((r) => request.current === id && setData(r))
            .catch((err) => request.current === id && setFailed(errorText(err, 'تعذر تحميل الإعلانات')));
    };
    useEffect(() => { setData(null); load(); }, [tab]);

    const portalUrl = data?.portal_path ? window.location.origin + data.portal_path : '';
    const saved = (a) => {
        const published = open.type === 'new';
        setMessage(!published ? 'حُفظ التعديل.' : data.portal_enabled ? 'نُشر الإعلان في البوابة.' : 'حُفظ الإعلان.');
        // Straight to the class texts: most families are reached there.
        setOpen(published ? { type: 'texts', a } : null);
        if (tab === 'shown') load(); else setTab('shown');
    };
    const withdraw = async () => {
        setBusy(true);
        setError('');
        try {
            await api.withdrawAnnouncement(open.a.id);
            setMessage('سُحب الإعلان من البوابة.');
            setOpen(null);
            load();
        } catch (err) {
            setError(errorText(err, 'تعذر سحب الإعلان'));
        } finally {
            setBusy(false);
        }
    };
    const close = () => { setOpen(null); setError(''); };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-2xl font-bold text-gray-800">الإعلانات</h1>
                {!readOnly && data && (
                    <button data-write type="button" onClick={() => { setMessage(''); setOpen({ type: 'new' }); }} className="inline-flex items-center gap-2 rounded-xl bg-primary-700 px-4 py-2.5 font-medium text-white">
                        <Plus className="w-4 h-4" aria-hidden /> إعلان جديد
                    </button>
                )}
            </div>
            <SectionNav label="حالة الإعلان" value={tab} onChange={setTab} tabs={TABS} />
            {message && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-800">{message}</p>}
            {data && !data.portal_enabled && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">بوابة أولياء الأمور ليست ضمن اشتراك المدرسة، فلا تظهر الإعلانات للأسر فيها. يمكنك تجهيز النص هنا وإرساله إلى مجموعات واتساب.</p>}
            {failed ? <LoadError message={failed} onRetry={load} /> : !data ? <p role="status" className="text-gray-600">جارٍ التحميل…</p> : (
                <section className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm">
                    {data.announcements.length === 0 ? (
                        <p className="p-6 text-gray-600">{tab === 'ended' ? 'لا توجد إعلانات منتهية.' : 'لا توجد إعلانات ظاهرة الآن. انشر موعد اجتماع أو عطلة أو جدول امتحان، ثم أرسل نصه إلى مجموعات الفصول.'}</p>
                    ) : (
                        <ul className="divide-y divide-gray-100">
                            {data.announcements.map((a) => (
                                <li key={a.id} className="p-4 sm:p-5">
                                    <h2 className="break-words font-bold text-gray-900">{a.title}</h2>
                                    <p className="text-sm text-gray-600">{a.whole_school ? 'المدرسة كلها' : a.audience.join('، ') || 'حُذفت الصفوف التي كان لها'}</p>
                                    <p className="mt-2 whitespace-pre-line break-words text-gray-800">{a.body}</p>
                                    <p className="mt-2 text-sm text-gray-600">
                                        نُشر في <bdi>{formatDate(a.published_at)}</bdi>{a.by && <> · <bdi>{a.by}</bdi></>}
                                        {' · '}{a.state === 'withdrawn' ? 'سُحب' : <>{a.state === 'ended' ? 'انتهى في' : 'يظهر حتى'} <bdi>{formatDate(a.shown_until)}</bdi></>}
                                        {a.edited_at && <> · عُدّل في <bdi>{formatDate(a.edited_at)}</bdi></>}
                                        {data.portal_enabled && ` · ${a.seen ? `فتحه في البوابة ${countOf(a.seen, ACCOUNTS)}` : 'لم يفتحه أحد في البوابة بعد'}`}
                                    </p>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        {a.state === 'shown' && a.groups.length > 0 && <button type="button" onClick={() => setOpen({ type: 'texts', a })} className={button}>نص واتساب</button>}
                                        {!readOnly && a.can_change && a.state !== 'withdrawn' && <button data-write type="button" onClick={() => { setMessage(''); setOpen({ type: 'edit', a }); }} className={button}>{a.state === 'ended' ? 'تعديل وإعادة إظهار' : 'تعديل'}</button>}
                                        {!readOnly && a.can_change && a.state === 'shown' && <button data-write type="button" onClick={() => setOpen({ type: 'withdraw', a })} className={`${button} text-red-700`}>سحب</button>}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}
            {(open?.type === 'new' || open?.type === 'edit') && <AnnouncementForm announcement={open.a} portalEnabled={data?.portal_enabled} onClose={close} onSaved={saved} />}
            {open?.type === 'texts' && <WhatsappTexts announcement={open.a} portalUrl={portalUrl} onClose={close} />}
            <ConfirmDialog isOpen={open?.type === 'withdraw'} onClose={close} onConfirm={withdraw} busy={busy} error={error} isDestructive
                title="سحب الإعلان" confirmLabel="سحب الإعلان"
                message={`يختفي «${open?.a?.title}» من البوابة ولا يعود. ما أُرسل في واتساب أو وصل إشعاراً لا يُسحب.`} />
        </div>
    );
}
