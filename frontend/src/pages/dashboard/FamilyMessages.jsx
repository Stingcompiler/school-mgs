import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, MessageCircle, MessagesSquare, Paperclip, Search, Send } from 'lucide-react';
import RestoredNote from '../../components/common/RestoredNote';
import useFormDraft from '../../components/common/useFormDraft';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { errorText, formatDate, formatMoney, smallInputClass } from '../../lib/format';
import { whatsappLink } from '../../lib/schoolThemes';
import { ATTACH_ACCEPT, ATTACH_MAX } from '../../lib/openBlob';
import { MessageBubble } from '../../portal/PortalPages';
import SectionNav from '../../components/dashboard/SectionNav';
import LoadError from '../../components/common/LoadError';

const TABS = [
    { key: 'open', label: 'بانتظار الرد' },
    { key: 'unread', label: 'غير مقروءة' },
    { key: 'answered', label: 'تم الرد' },
    { key: 'closed', label: 'مغلقة' },
    { key: '', label: 'الكل' },
];
const STATUS_CLS = { open: 'bg-amber-50 text-amber-700', answered: 'bg-green-50 text-green-700', closed: 'bg-gray-100 text-gray-600' };

export function FamilyMessages() {
    const { hasRole } = useAuth();
    const [tab, setTab] = useState('open');
    const [topic, setTopic] = useState('');
    const [q, setQ] = useState('');
    const [search, setSearch] = useState('');
    const [data, setData] = useState(null);
    const [summary, setSummary] = useState(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        setData(null);
        setFailed(false);
        api.familyMessages({ status: tab, topic, q: search }).then(setData).catch(() => setFailed(true));
    }, [tab, topic, search, attempt]);
    useEffect(() => { api.familyMessagesSummary().then(setSummary).catch(() => {}); }, []);

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold text-gray-800">رسائل الطلاب وأولياء الأمور</h1>
                {hasRole('admin') && summary?.avg_first_reply_hours != null && (
                    <p className="text-sm text-gray-600">متوسط زمن أول رد خلال 30 يوماً · {summary.avg_first_reply_hours} ساعة</p>
                )}
            </div>
            <SectionNav label="حالة الرسالة" value={tab} onChange={setTab}
                tabs={TABS.map((item) => item.key === 'unread' && summary?.unread > 0
                    ? { ...item, label: `${item.label} (${summary.unread})` } : item)} />
            <div className="flex flex-wrap gap-2">
                {data?.topics?.length > 1 && (
                    <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="الموضوع" className={`${smallInputClass} w-auto`}>
                        <option value="">كل المواضيع</option>
                        {data.topics.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                    </select>
                )}
                <form role="search" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }} className="relative flex-1 min-w-48">
                    <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600" />
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="اسم الطالب أو كوده أو العنوان"
                        aria-label="بحث في الرسائل" className={`${smallInputClass} pr-9 placeholder:text-gray-600`} />
                </form>
            </div>

            <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm overflow-hidden">
                {failed ? (
                    <LoadError message="تعذر تحميل الرسائل" onRetry={() => setAttempt((n) => n + 1)} />
                ) : data === null ? (
                    <p className="p-8 text-center text-gray-600">جارٍ التحميل…</p>
                ) : data.conversations.length === 0 ? (
                    <div className="p-10 text-center text-gray-600">
                        <MessagesSquare className="w-10 h-10 mx-auto text-gray-300" />
                        <p className="mt-3">لا توجد رسائل هنا.</p>
                        <p className="text-sm text-gray-600 mt-1">يرسل أولياء الأمور رسائلهم من البوابة بعد تفعيل حساباتهم من ملف الطالب.</p>
                    </div>
                ) : (
                    <ul className="divide-y divide-gray-100">
                        {data.conversations.map((c) => (
                            <li key={c.id}>
                                <Link to={`/dashboard/family-messages/${c.id}`} className="flex items-start gap-3 px-5 py-4 hover:bg-gray-50">
                                    {c.unread ? <span className="mt-2 w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" aria-label="غير مقروءة" />
                                        : <span className="w-2.5 shrink-0" />}
                                    <span className="flex-1 min-w-0">
                                        <span className={`block truncate ${c.unread ? 'font-bold text-gray-900' : 'text-gray-800'}`}>{c.subject}</span>
                                        <span className="block text-xs text-gray-600 mt-0.5 sm:truncate">
                                            {c.student.name}{c.student.grade && ` · ${c.student.grade}`} · {c.topic_display}
                                            <span className="hidden sm:inline"> · {c.from} · {formatDate(c.last_message_at)}</span>
                                        </span>
                                    </span>
                                    <span className={`shrink-0 text-xs font-medium px-2.5 py-1 rounded-full ${STATUS_CLS[c.status]}`}>{c.status_display}</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

const EMPTY_REPLY = { body: '' };

export function FamilyConversation() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { schoolName } = useAuth();
    const [c, setC] = useState(null);
    const [error, setError] = useState('');
    const [canned, setCanned] = useState([]);
    const [reply, setReply] = useState(EMPTY_REPLY);
    const { body } = reply;
    const setBody = (next) => setReply((r) => ({ body: typeof next === 'function' ? next(r.body) : next }));
    const draft = useFormDraft(`reply-${id}`, reply, setReply, EMPTY_REPLY);
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');

    const load = useCallback(() => api.familyMessage(id).then((d) => {
        setC(d);
        window.dispatchEvent(new Event('family-messages-read'));  // the sidebar recounts
    }).catch((e) => setError(errorText(e, 'تعذر التحميل'))), [id]);
    useEffect(() => { load(); }, [load]);
    useEffect(() => { api.getCannedReplies().then(setCanned).catch(() => {}); }, []);

    const act = async (action, data) => {
        setBusy(true);
        setNotice('');
        try {
            const res = await api.familyMessageAction(id, action, data);
            if (!res.visible) { navigate('/dashboard/family-messages'); return; }
            await load();
            return true;
        } catch (err) {
            setNotice(errorText(err, 'تعذر تنفيذ الإجراء'));
        } finally {
            setBusy(false);
        }
    };

    const send = async (e) => {
        e.preventDefault();
        const form = new FormData();
        form.append('body', body);
        if (file) form.append('attachment', file);
        if (await act('reply', form)) { setBody(''); setFile(null); draft.settle(); }
    };

    if (error) return <p className="bg-white rounded-2xl p-8 text-center text-red-600">{error}</p>;
    if (!c) return <p className="p-8 text-center text-gray-600">جارٍ التحميل…</p>;
    const s = c.student_card;
    const portalUrl = `${window.location.origin}${c.portal_link}`;
    const wa = whatsappLink(s.parent_phone);
    const waText = `مرحباً، ردّت ${schoolName || 'المدرسة'} على رسالتكم «${c.subject}» في بوابة أولياء الأمور: ${portalUrl}`;

    return (
        <div className="space-y-6">
            <Link to="/dashboard/family-messages" className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600">
                <ArrowRight className="w-4 h-4" /> كل الرسائل
            </Link>
            <div className="grid lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-4 min-w-0">
                    <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                                <h1 className="text-xl font-bold text-gray-800 break-words">{c.subject}</h1>
                                <p className="text-sm text-gray-600">من {c.from} · {c.topic_display} · {formatDate(c.created_at)}</p>
                            </div>
                            <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${STATUS_CLS[c.status]}`}>{c.status_display}</span>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2 text-sm">
                            <label className="inline-flex items-center gap-2 text-gray-600">
                                تحويل إلى
                                <select data-write value={c.topic} disabled={busy} onChange={(e) => act('reassign', { topic: e.target.value })}
                                    className={`${smallInputClass} w-auto py-1.5`}>
                                    {c.all_topics.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                                </select>
                            </label>
                            {c.status === 'closed' ? (
                                <button data-write disabled={busy} onClick={() => act('reopen')} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 font-medium">إعادة فتح</button>
                            ) : (
                                <button data-write disabled={busy} onClick={() => act('close')} className="px-3 py-1.5 rounded-lg bg-gray-100 text-gray-700 font-medium">إغلاق المحادثة</button>
                            )}
                        </div>
                    </div>

                    <div className="space-y-3 bg-gray-100/60 rounded-2xl p-4">
                        {c.messages.map((m) => (
                            <MessageBubble key={m.id} m={{ ...m, loadAttachment: () => api.familyAttachment(m.attachment.url) }}
                                mineSide={(x) => !x.from_school} />
                        ))}
                    </div>

                    {c.status !== 'closed' && (
                        <form onSubmit={send} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 space-y-3">
                            {canned.length > 0 && (
                                <select value="" onChange={(e) => { const r = canned.find((x) => String(x.id) === e.target.value); if (r) setBody((b) => (b ? `${b}\n${r.body}` : r.body)); }}
                                    aria-label="رد جاهز" className={`${smallInputClass} w-auto`}>
                                    <option value="">إدراج رد جاهز…</option>
                                    {canned.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
                                </select>
                            )}
                            <RestoredNote draft={draft} />
                            <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000} rows={4}
                                placeholder="اكتب الرد. يظهر لولي الأمر باسم القسم، لا باسمك." aria-label="الرد"
                                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-400 focus:ring-2 focus:ring-primary-100 outline-none" />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-sm">
                                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gray-100 text-gray-700 cursor-pointer">
                                        <Paperclip className="w-4 h-4" /> {file ? 'تغيير المرفق' : 'إرفاق'}
                                        <input type="file" accept={ATTACH_ACCEPT} className="sr-only" onChange={(e) => {
                                            const f = e.target.files[0];
                                            e.target.value = '';
                                            if (f && f.size > ATTACH_MAX) { setNotice('المرفق أكبر من 3 ميجابايت.'); return; }
                                            setFile(f || null);
                                        }} />
                                    </label>
                                    {file && <span className="truncate max-w-40 text-gray-600" dir="ltr">{file.name} <button type="button" onClick={() => setFile(null)} className="text-red-600 font-bold">×</button></span>}
                                </div>
                                <button type="submit" data-write disabled={busy}
                                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary-700 text-white font-medium disabled:opacity-50">
                                    <Send className="w-4 h-4" /> {busy ? 'جارٍ الإرسال…' : 'إرسال الرد'}
                                </button>
                            </div>
                        </form>
                    )}
                    {notice && <p role="alert" className="text-sm text-red-600">{notice}</p>}
                </div>

                <aside className="space-y-4">
                    <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-5 text-sm space-y-2">
                        <h2 className="font-bold text-gray-800 mb-2">الطالب</h2>
                        <p className="font-medium text-gray-800">{s.name} <span className="text-gray-600" dir="ltr">({s.code})</span></p>
                        {s.grade && <p className="text-gray-600">{s.grade} · {s.year}</p>}
                        {s.parent_name && <p className="text-gray-600">ولي الأمر: {s.parent_name}</p>}
                        {s.parent_phone && <p className="text-gray-600">الهاتف: <span dir="ltr">{s.parent_phone}</span></p>}
                        {s.remaining != null && (
                            <p className="text-gray-600">المتبقي من الرسوم: <b className={Number(s.remaining) > 0 ? 'text-red-600' : 'text-green-700'}>{formatMoney(s.remaining)} ج.س</b></p>
                        )}
                        <Link to={`/dashboard/students/${s.id}`} className="inline-block mt-2 text-primary-700 font-medium underline">ملف الطالب</Link>
                    </div>
                    {wa && c.status === 'answered' && (
                        <a href={`${wa}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer"
                            className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-green-700 text-white text-sm font-medium">
                            <MessageCircle className="w-4 h-4" /> تنبيه ولي الأمر عبر واتساب
                        </a>
                    )}
                </aside>
            </div>
        </div>
    );
}

