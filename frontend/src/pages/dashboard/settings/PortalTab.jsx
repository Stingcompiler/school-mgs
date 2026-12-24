/** The parent portal: switch, notice for families, canned replies. */
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../../../api';
import { errorText, smallInputClass } from '../../../lib/format';
import LoadError from '../../../components/common/LoadError';
import { Card, Button } from './ui';

// ------------------------------------------------------------------- page

// ------------------------------------------------------------------ portal

export function PortalTab({ notify }) {
    const [data, setData] = useState(null);
    const load = () => { setData(null); api.getPortalSettings().then(setData).catch(() => setData(false)); };
    useEffect(load, []);

    const toggle = async (field) => {
        try {
            setData(await api.updatePortalSettings({ [field]: !data[field] }));
            notify('success', 'تم الحفظ');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    if (data === null) return null;
    if (data === false) return <LoadError message="تعذر تحميل إعدادات البوابة" onRetry={load} />;
    const link = `${window.location.origin}/portal/${data.slug}`;
    const Option = ({ field, title, hint }) => (
        <label className="flex items-start gap-3 p-4 rounded-xl bg-gray-50 cursor-pointer">
            <input type="checkbox" data-write checked={data[field]} onChange={() => toggle(field)} className="mt-1 w-5 h-5 accent-primary-600" />
            <span>
                <span className="block font-medium text-gray-800">{title}</span>
                <span className="block text-sm text-gray-600">{hint}</span>
            </span>
        </label>
    );
    return (
        <Card title="بوابة أولياء الأمور">
            {!data.enabled && (
                <p className="mb-4 text-sm text-amber-700 bg-amber-50 rounded-xl px-4 py-3">
                    البوابة غير مفعّلة في باقتكم. هذه الاختيارات تُحفظ وتعمل عند تفعيلها.
                </p>
            )}
            <p className="text-sm text-gray-600 mb-1">
                رابط البوابة لمدرستكم: <a href={link} target="_blank" rel="noreferrer" dir="ltr" className="font-medium text-primary-700 underline break-all">{link}</a>
            </p>
            <p className="text-sm text-gray-600 mb-4">الحسابات المفعّلة: {data.accounts}. تُصدر رموز الدخول من ملف كل طالب.</p>
            <div className="space-y-3">
                <Option field="portal_student_fees" title="يرى الطالب الرسوم والإيصالات"
                    hint="عند إلغائها يرى الطالب نتائجه فقط، وتبقى الرسوم لولي الأمر." />
                <Option field="portal_show_rank" title="إظهار ترتيب الطالب في الصف مع النتائج"
                    hint="مثال: الأول من 32. يُخفى افتراضياً." />
                <Option field="portal_timetable" title="إظهار جدول الحصص"
                    hint="يرى ولي الأمر والطالب جدول الفصل بأسماء المعلمين. فعّله بعد اكتمال الجدول." />
                <Option field="portal_messages" title="استقبال رسائل أولياء الأمور والطلاب"
                    hint="أوقفها مؤقتاً في العطلة مثلاً؛ تبقى المحادثات السابقة مقروءة." />
                {!data.portal_messages && (
                    <NoticeEditor value={data.portal_messages_notice} onSave={async (v) => {
                        try { setData(await api.updatePortalSettings({ portal_messages_notice: v })); notify('success', 'تم الحفظ'); }
                        catch (err) { notify('error', errorText(err, 'تعذر الحفظ')); }
                    }} />
                )}
                <Option field="portal_notify_email" title="بريد عند كل رسالة جديدة"
                    hint="يصل إلى المدير وإلى القسم المختص بالموضوع، لمن له بريد في حسابه." />
            </div>
            <CannedReplies notify={notify} />
        </Card>
    );
}

function NoticeEditor({ value, onSave }) {
    const [text, setText] = useState(value || '');
    return (
        <div className="flex flex-wrap gap-2 pr-8">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300}
                placeholder="نص يظهر لأولياء الأمور، مثلاً: الرسائل متوقفة حتى نهاية العطلة"
                aria-label="نص إيقاف الرسائل" className={`${smallInputClass} flex-1 min-w-48`} />
            <Button variant="light" onClick={() => onSave(text)}>حفظ النص</Button>
        </div>
    );
}

function CannedReplies({ notify }) {
    const [rows, setRows] = useState([]);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    useEffect(() => { api.getCannedReplies().then(setRows).catch(() => {}); }, []);

    const add = async (e) => {
        e.preventDefault();
        try {
            const row = await api.addCannedReply({ title, body });
            setRows((r) => [...r, row].sort((a, b) => a.title.localeCompare(b.title, 'ar')));
            setTitle('');
            setBody('');
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };
    const remove = async (id) => {
        try {
            await api.deleteCannedReply(id);
            setRows((r) => r.filter((x) => x.id !== id));
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحذف'));
        }
    };
    return (
        <div className="mt-6 pt-6 border-t border-gray-100">
            <h3 className="font-bold text-gray-800">ردود جاهزة</h3>
            <p className="text-sm text-gray-600 mb-3">يختارها الموظف عند الرد على رسائل أولياء الأمور.</p>
            {rows.length > 0 && (
                <ul className="space-y-2 mb-4">
                    {rows.map((r) => (
                        <li key={r.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 text-sm">
                            <span className="flex-1 min-w-0">
                                <span className="block font-medium text-gray-800">{r.title}</span>
                                <span className="block text-gray-600 whitespace-pre-line break-words">{r.body}</span>
                            </span>
                            <Button variant="danger" onClick={() => remove(r.id)} aria-label={`حذف ${r.title}`}><Trash2 className="w-4 h-4" /></Button>
                        </li>
                    ))}
                </ul>
            )}
            <form onSubmit={add} className="space-y-2">
                <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={80}
                    placeholder="العنوان، مثلاً: استلام دفعة" aria-label="عنوان الرد" className={smallInputClass} />
                <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={2000} rows={2}
                    placeholder="نص الرد" aria-label="نص الرد" className={smallInputClass} />
                <Button type="submit"><Plus className="w-4 h-4" /> إضافة رد</Button>
            </form>
        </div>
    );
}
