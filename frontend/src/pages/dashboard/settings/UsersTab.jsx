/** Staff accounts: the owner's view and a stage manager's view. */
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import api from '../../../api';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import LoadError from '../../../components/common/LoadError';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_LABELS, errorText, formatDate, inputClass, smallInputClass } from '../../../lib/format';
import { Card, Button } from './ui';

// ------------------------------------------------------------------ users

// Roles that work in chosen stages (the owner and teachers work across all).
const STAGE_ROLES = ['stage_manager', 'registrar', 'finance', 'academic'];

/** Tick the stages an account works in; none (for departments) means the whole school. */
function StagePicker({ stages, value, onChange, required }) {
    const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
    return (
        <div className="flex flex-wrap gap-2">
            {stages.map((s) => (
                <label key={s.id} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm cursor-pointer ${value.includes(s.id) ? 'border-primary-400 bg-primary-50 text-primary-800' : 'border-gray-200 text-gray-600'}`}>
                    <input type="checkbox" className="sr-only" checked={value.includes(s.id)} onChange={() => toggle(s.id)} />
                    {s.name}
                </label>
            ))}
            {!value.length && (
                <span className={`text-xs self-center ${required ? 'text-red-600' : 'text-gray-600'}`}>
                    {required ? 'اختر مرحلة واحدة على الأقل' : 'كل المراحل'}
                </span>
            )}
        </div>
    );
}

export function UsersTab({ notify }) {
    const { user: me, isOwner } = useAuth();
    const [users, setUsers] = useState([]);
    const [stages, setStages] = useState([]);
    const [editing, setEditing] = useState(null);
    const blank = { username: '', first_name: '', email: '', password: '', role: isOwner ? 'registrar' : 'teacher', stages: [] };
    const [form, setForm] = useState(blank);

    const [error, setError] = useState('');
    const load = () => {
        setError('');
        return api.getUsers().then(setUsers).catch((err) => setError(errorText(err, 'تعذر تحميل الحسابات')));
    };
    useEffect(() => {
        load();
        api.getStages().then((s) => setStages(s.filter((x) => x.is_active))).catch(() => {});
    }, []);

    const create = async (e) => {
        e.preventDefault();
        try {
            await api.createUser(STAGE_ROLES.includes(form.role) ? form : { ...form, stages: [] });
            setForm(blank);
            notify('success', 'تم إنشاء الحساب');
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر إنشاء الحساب'));
        }
    };

    const update = async (u, data, message) => {
        try {
            await api.updateUser(u.id, data);
            notify('success', message);
            load();
        } catch (err) {
            notify('error', errorText(err, 'تعذر الحفظ'));
        }
    };

    const changeEmail = (u) => {
        const email = window.prompt(`البريد الإلكتروني لـ ${u.username} (يُستخدم لاستعادة كلمة المرور):`, u.email || '');
        if (email !== null && email.trim() !== (u.email || '')) update(u, { email: email.trim() }, 'تم حفظ البريد');
    };

    // A real dialog, not window.prompt: the password is masked, typed twice,
    // and checked for length before it is sent.
    const [pwFor, setPwFor] = useState(null);
    const [pw, setPw] = useState({ first: '', again: '', error: '', busy: false });
    const resetPassword = (u) => { setPw({ first: '', again: '', error: '', busy: false }); setPwFor(u); };
    const savePassword = async () => {
        if (pw.first.length < 8) return setPw({ ...pw, error: 'كلمة المرور 8 أحرف على الأقل.' });
        if (pw.first !== pw.again) return setPw({ ...pw, error: 'الكلمتان غير متطابقتين. اكتبها مرة أخرى.' });
        setPw({ ...pw, busy: true, error: '' });
        try {
            await api.updateUser(pwFor.id, { password: pw.first });
            setPwFor(null);
            notify('success', 'تم تغيير كلمة المرور');
        } catch (err) {
            setPw((p) => ({ ...p, busy: false, error: errorText(err, 'تعذر تغيير كلمة المرور') }));
        }
    };

    // A stage manager manages the teacher accounts they created.
    // An owner who also runs other schools changes their own account; taking
    // it over from here would open those schools too.
    const canEdit = (u) => (isOwner || u.created_by === me?.username) && !(u.runs_other_schools && u.id !== me?.id);

    if (error) return <LoadError message={error} onRetry={load} />;

    return (
        <Card title={isOwner ? 'حسابات الموظفين' : 'حسابات المعلمين'}>
            <p className="text-sm text-gray-600 mb-4">
                {isOwner
                    ? 'المالك (المدير العام): كل شيء · مدير المرحلة: كل ما يخص مراحله، وينشئ حسابات المعلمين · التسجيل والمالية والشؤون الأكاديمية: مراحلهم، أو المدرسة كلها إن لم تُحدد مرحلة · المعلم: لكل المراحل.'
                    : 'المعلم حساب واحد لكل المراحل. أنشئ حسابات معلمي مرحلتك من هنا، ثم أسند إليهم صفوفهم وموادهم من الامتحانات.'}
            </p>
            <div className="divide-y divide-gray-100">
                {users.map((u) => (
                    <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <p className={`font-medium ${u.is_active ? 'text-gray-800' : 'text-gray-600 line-through'}`}>
                                {u.first_name || u.username} <span className="text-xs text-gray-600 font-mono">@{u.username}</span>
                            </p>
                            {u.stages?.length > 0 && (
                                <p className="text-xs text-primary-700 mt-0.5">المراحل: {u.stages.map((s) => s.name).join('، ')}</p>
                            )}
                            {editing === u.id && (
                                <div className="mt-2">
                                    <StagePicker stages={stages} value={u.stages.map((s) => s.id)} required={u.role === 'stage_manager'}
                                        onChange={(ids) => (ids.length || u.role !== 'stage_manager')
                                            && update(u, { stages: ids }, 'حُفظت المراحل')} />
                                </div>
                            )}
                            <p className="text-xs text-gray-600">
                                آخر دخول: {u.last_login ? formatDate(u.last_login) : '—'}
                                {' · '}
                                {u.email
                                    ? <span dir="ltr">{u.email}</span>
                                    : <span className="text-amber-700">بلا بريد (لا يمكنه استعادة كلمة المرور)</span>}
                                {u.runs_other_schools && u.id !== me?.id && ' · يدير مدارس أخرى، ويغيّر حسابه بنفسه'}
                            </p>
                        </div>
                        {canEdit(u) && <div className="flex flex-wrap items-center gap-2">
                            {isOwner && STAGE_ROLES.includes(u.role) && (
                                <Button variant="light" onClick={() => setEditing(editing === u.id ? null : u.id)}>
                                    {editing === u.id ? 'تم' : 'المراحل'}
                                </Button>
                            )}
                            {isOwner && <select
                                value={u.role || ''}
                                disabled={u.id === me?.id}
                                onChange={(e) => update(u, { role: e.target.value }, 'تم تغيير الصلاحية')}
                                aria-label="الصلاحية"
                                className="px-3 py-2 rounded-lg border border-gray-200 text-sm"
                            >
                                {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                            </select>}
                            <Button variant="light" onClick={() => changeEmail(u)}>البريد</Button>
                            <Button variant="light" onClick={() => resetPassword(u)}>كلمة المرور</Button>
                            {u.id !== me?.id && (
                                <Button
                                    variant={u.is_active ? 'danger' : 'light'}
                                    onClick={() => update(u, { is_active: !u.is_active }, u.is_active ? 'تم تعطيل الحساب' : 'تم تفعيل الحساب')}
                                >
                                    {u.is_active ? 'تعطيل' : 'تفعيل'}
                                </Button>
                            )}
                        </div>}
                    </div>
                ))}
            </div>
            <form onSubmit={create} className="mt-4 pt-4 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
                <label className="text-sm text-gray-600">اسم الدخول
                    <input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                </label>
                <label className="text-sm text-gray-600">الاسم
                    <input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className={smallInputClass} />
                </label>
                <label className="text-sm text-gray-600">البريد (لاستعادة كلمة المرور)
                    <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={smallInputClass} dir="ltr" autoComplete="off" />
                </label>
                <label className="text-sm text-gray-600">كلمة المرور
                    <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={smallInputClass} autoComplete="new-password" />
                </label>
                {isOwner ? (
                    <label className="text-sm text-gray-600">الصلاحية
                        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={smallInputClass}>
                            {Object.entries(ROLE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                    </label>
                ) : <p className="text-sm text-gray-600 self-center">الصلاحية: معلم</p>}
                <Button type="submit" disabled={form.role === 'stage_manager' && !form.stages.length}>
                    <Plus className="w-4 h-4" /> إضافة حساب
                </Button>
                {isOwner && STAGE_ROLES.includes(form.role) && (
                    <div className="sm:col-span-3 lg:col-span-6">
                        <p className="text-sm text-gray-600 mb-1">المراحل</p>
                        <StagePicker stages={stages} value={form.stages} required={form.role === 'stage_manager'}
                            onChange={(ids) => setForm({ ...form, stages: ids })} />
                    </div>
                )}
            </form>
            <ConfirmDialog
                isOpen={!!pwFor}
                onClose={() => setPwFor(null)}
                onConfirm={savePassword}
                title={`كلمة مرور جديدة لـ ${pwFor?.username || ''}`}
                message="تُستخدم من تسجيل الدخول القادم لهذا الحساب."
                confirmLabel="حفظ كلمة المرور"
                busy={pw.busy}
                error={pw.error}
            >
                <label className="block text-sm text-gray-700 mb-1" htmlFor="new-password">كلمة المرور (8 أحرف على الأقل)</label>
                <input id="new-password" type="password" autoComplete="new-password" value={pw.first}
                    onChange={(e) => setPw({ ...pw, first: e.target.value })} className={inputClass} />
                <label className="block text-sm text-gray-700 mt-3 mb-1" htmlFor="new-password-again">أعد كتابتها</label>
                <input id="new-password-again" type="password" autoComplete="new-password" value={pw.again}
                    onChange={(e) => setPw({ ...pw, again: e.target.value })} className={inputClass} />
            </ConfirmDialog>
        </Card>
    );
}
