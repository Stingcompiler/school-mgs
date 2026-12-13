/** Messages between a family and the school. */
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowRight, MessageSquare, Paperclip, Plus, Send } from 'lucide-react';
import portalApi from './api';
import LoadError from '../components/common/LoadError';
import { formatDate } from '../lib/format';
import { openBlob } from '../lib/openBlob';
import { field, useTitle, Spinner, NotifyCard, AttachInput } from './shared';

const STATUS_CLS = { open: 'bg-amber-50 text-amber-700', answered: 'bg-green-50 text-green-700', closed: 'bg-gray-100 text-gray-600' };

const FAMILY_STATUS = { open: 'بانتظار رد المدرسة', answered: 'ردّت المدرسة', closed: 'مغلقة' };

export function PortalMessages() {
    const { school, theme } = useOutletContext();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    useTitle(`الرسائل · ${school.name}`);
    useEffect(() => {
        setError('');
        portalApi.conversations().then(setData).catch((e) => setError(e.message));
    }, [attempt]);

    if (error) return <LoadError message={error} onRetry={() => setAttempt((n) => n + 1)} />;
    if (!data) return <Spinner />;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/home`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرئيسية
            </Link>
            <div className="flex items-center justify-between gap-3">
                <h1 className="text-xl font-extrabold text-gray-900">الرسائل مع المدرسة</h1>
                {data.enabled && (
                    <Link to={`/portal/${school.slug}/messages/new`} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-white text-sm font-bold" style={{ background: theme.main }}>
                        <Plus className="w-4 h-4" /> رسالة جديدة
                    </Link>
                )}
            </div>
            {!data.enabled && (
                <p className="text-sm text-amber-800 bg-amber-50 rounded-2xl px-4 py-3">
                    {data.notice || 'إرسال الرسائل متوقف حالياً. يمكنك قراءة المحادثات السابقة.'}
                </p>
            )}
            <NotifyCard theme={theme} />
            {data.conversations.length === 0 ? (
                <div className="bg-white rounded-3xl p-8 text-center text-gray-600">
                    <MessageSquare className="w-10 h-10 mx-auto text-gray-300" />
                    <p className="mt-3">لا توجد رسائل بعد. اسأل المدرسة عن الرسوم أو النتائج أو التسجيل، ويصل سؤالك إلى القسم المختص.</p>
                </div>
            ) : (
                <ul className="bg-white rounded-3xl shadow-sm divide-y divide-gray-100 overflow-hidden">
                    {data.conversations.map((c) => (
                        <li key={c.id}>
                            <Link to={`/portal/${school.slug}/messages/${c.id}`} className="flex items-start gap-3 px-5 py-4 hover:bg-gray-50">
                                <span className="flex-1 min-w-0">
                                    <span className={`block truncate ${c.unread ? 'font-extrabold text-gray-900' : 'font-bold text-gray-800'}`}>{c.subject}</span>
                                    <span className="block text-xs text-gray-600 mt-0.5">{c.student.name} · {c.topic_display} · {formatDate(c.last_message_at)}</span>
                                </span>
                                <span className={`shrink-0 text-xs font-bold px-2.5 py-1 rounded-full ${c.unread ? 'bg-red-500 text-white' : STATUS_CLS[c.status]}`}>
                                    {c.unread ? 'رد جديد' : FAMILY_STATUS[c.status]}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export function PortalNewMessage() {
    const { school, theme, me } = useOutletContext();
    const navigate = useNavigate();
    const [topics, setTopics] = useState([]);
    const [student, setStudent] = useState(me.students.length === 1 ? String(me.students[0].id) : '');
    const [topic, setTopic] = useState('');
    const [subject, setSubject] = useState('');
    const [body, setBody] = useState('');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useTitle(`رسالة جديدة · ${school.name}`);
    useEffect(() => { portalApi.conversations().then((d) => setTopics(d.topics)).catch(() => {}); }, []);

    const submit = async (e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        const form = new FormData();
        Object.entries({ student, topic, subject, body }).forEach(([k, v]) => form.append(k, v));
        if (file) form.append('attachment', file);
        try {
            const conv = await portalApi.startConversation(form);
            navigate(`/portal/${school.slug}/messages/${conv.id}`, { replace: true });
        } catch (err) {
            setError(err.message);
            setBusy(false);
        }
    };
    const office = topics.find((t) => t.key === topic)?.office;
    return (
        <div className="space-y-5">
            <Link to={`/portal/${school.slug}/messages`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرسائل
            </Link>
            <h1 className="text-xl font-extrabold text-gray-900">رسالة جديدة إلى المدرسة</h1>
            <form onSubmit={submit} className="bg-white rounded-3xl shadow-sm p-5 space-y-4">
                {me.students.length > 1 && (
                    <label className="block">
                        <span className="block text-sm font-bold text-gray-700 mb-1.5">عن الطالب</span>
                        <select value={student} onChange={(e) => setStudent(e.target.value)} required className={field}>
                            <option value="">اختر</option>
                            {me.students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </label>
                )}
                <fieldset>
                    <legend className="block text-sm font-bold text-gray-700 mb-1.5">الموضوع</legend>
                    <div className="grid grid-cols-2 gap-2">
                        {topics.map((t) => (
                            <button type="button" key={t.key} onClick={() => setTopic(t.key)} aria-pressed={topic === t.key}
                                className={`py-2.5 rounded-xl text-sm font-bold ring-1 ${topic === t.key ? 'text-white ring-transparent' : 'text-gray-700 ring-gray-200'}`}
                                style={topic === t.key ? { background: theme.main } : undefined}>
                                {t.label}
                            </button>
                        ))}
                    </div>
                    {office && <p className="text-xs text-gray-600 mt-1.5">تصل رسالتك إلى: {office}</p>}
                </fieldset>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">العنوان</span>
                    <input value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={150} className={field} />
                </label>
                <label className="block">
                    <span className="block text-sm font-bold text-gray-700 mb-1.5">الرسالة</span>
                    <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000} rows={5} className={field} />
                </label>
                <AttachInput file={file} setFile={setFile} setError={setError} />
                {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{error}</p>}
                <button type="submit" disabled={busy || !topic || !student} className="w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                    <Send className="w-4 h-4" /> {busy ? 'جاري الإرسال...' : 'إرسال'}
                </button>
            </form>
        </div>
    );
}

/**
 * One message. The family's own messages sit on one side in the card colour;
 * the school's sit on the other in the school's colour (schoolColor, or the
 * platform green), so the two stay apart in light, dark and warm modes.
 */
export function MessageBubble({ m, mineSide, schoolColor }) {
    const mine = mineSide(m);
    return (
        <div className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? 'bg-white ring-1 ring-gray-200' : `text-white shadow-sm ${schoolColor ? '' : 'bg-primary-700'}`}`}
                style={!mine && schoolColor ? { background: schoolColor } : undefined}>
                <p className={`text-xs mb-1 ${mine ? 'text-gray-600' : 'text-white/70'}`}>
                    {m.sender}{m.staff_name ? ` · ${m.staff_name}` : ''} · {formatDate(m.created_at)}
                </p>
                <p className="whitespace-pre-line break-words text-sm leading-relaxed">{m.body}</p>
                {m.attachment && (
                    <button type="button" onClick={() => openBlob(m.loadAttachment)}
                        className={`mt-2 inline-flex items-center gap-1.5 text-xs font-bold underline ${mine ? 'text-gray-700' : 'text-white'}`}>
                        <Paperclip className="w-3.5 h-3.5" /> <span dir="ltr" className="truncate max-w-48">{m.attachment.name}</span>
                    </button>
                )}
            </div>
        </div>
    );
}

export function PortalConversation() {
    const { school, theme, reload } = useOutletContext();
    const { conversationId } = useParams();
    const [c, setC] = useState(null);
    const [error, setError] = useState('');
    const [body, setBody] = useState('');
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const [sendError, setSendError] = useState('');
    useTitle(`محادثة · ${school.name}`);

    const load = useCallback(() => portalApi.conversation(conversationId).then((d) => { setC(d); reload(); })
        .catch((e) => setError(e.message)), [conversationId, reload]);
    useEffect(() => { load(); }, [load]);

    const send = async (e) => {
        e.preventDefault();
        setBusy(true);
        setSendError('');
        const form = new FormData();
        form.append('body', body);
        if (file) form.append('attachment', file);
        try {
            await portalApi.reply(conversationId, form);
            setBody('');
            setFile(null);
            await load();
        } catch (err) {
            setSendError(err.message);
        } finally {
            setBusy(false);
        }
    };

    if (error) return <LoadError message={error} onRetry={() => { setError(''); load(); }} />;
    if (!c) return <Spinner />;
    return (
        <div className="space-y-4">
            <Link to={`/portal/${school.slug}/messages`} className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600">
                <ArrowRight className="w-4 h-4" /> الرسائل
            </Link>
            <div>
                <h1 className="text-xl font-extrabold text-gray-900 break-words">{c.subject}</h1>
                <p className="text-sm text-gray-600">{c.student.name} · {c.topic_display} · يرد عليها: {c.office}</p>
            </div>
            <div className="space-y-3">
                {c.messages.map((m) => (
                    <MessageBubble key={m.id} m={{ ...m, loadAttachment: () => portalApi.attachment(m.attachment.url) }}
                        schoolColor={`color-mix(in srgb, ${theme.main} 75%, black)`}
                        mineSide={(x) => !x.from_school} />
                ))}
            </div>
            {c.status === 'closed' ? (
                <p className="text-sm text-gray-600 bg-white rounded-2xl px-4 py-3">
                    أُغلقت هذه المحادثة. إن احتجت شيئاً آخر{' '}
                    <Link to={`/portal/${school.slug}/messages/new`} className="font-bold underline" style={{ color: theme.ink }}>ابدأ رسالة جديدة</Link>.
                </p>
            ) : !c.enabled ? (
                <p className="text-sm text-amber-800 bg-amber-50 rounded-2xl px-4 py-3">{c.notice || 'إرسال الرسائل متوقف حالياً.'}</p>
            ) : (
                <form onSubmit={send} className="bg-white rounded-3xl shadow-sm p-4 space-y-3">
                    <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000} rows={3}
                        placeholder="اكتب ردك" aria-label="اكتب ردك" className={field} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <AttachInput file={file} setFile={setFile} setError={setSendError} />
                        <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white font-bold disabled:opacity-60" style={{ background: theme.main }}>
                            <Send className="w-4 h-4" /> {busy ? 'جاري الإرسال...' : 'إرسال'}
                        </button>
                    </div>
                    {sendError && <p role="alert" className="text-sm text-red-600">{sendError}</p>}
                </form>
            )}
        </div>
    );
}
