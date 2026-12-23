import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api';
import { errorText, formatDateTime } from '../../lib/format';
import ChangeLines from '../dashboard/ChangeLines';
import LoadError from '../common/LoadError';

const SHOWN = 3;

/** The latest changes to this student's fees and details. `version` changes whenever the file is loaded again. */
export default function RecentChanges({ studentId, version }) {
    const [rows, setRows] = useState(null);
    const [failed, setFailed] = useState('');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let live = true;
        setFailed('');
        api.getChanges({ student: studentId }).then((r) => live && setRows(r.changes))
            .catch((err) => live && setFailed(errorText(err, 'تعذر تحميل سجل التعديلات')));
        return () => { live = false; };
    }, [studentId, version, attempt]);
    return (
        <section className="border-b border-gray-200 pb-3">
            <h2 className="font-bold text-gray-900">سجل التعديلات</h2>
            {failed ? <LoadError message={failed} onRetry={() => setAttempt((n) => n + 1)} /> : !rows ? <p role="status" className="text-sm text-gray-600">جارٍ التحميل…</p>
                : rows.length === 0 ? <p className="text-sm text-gray-600">لا توجد تعديلات مسجلة. لا يشمل السجل ما عُدّل قبل إضافته إلى النظام.</p> : (
                    <>
                        <ul className="divide-y divide-gray-200">
                            {rows.slice(0, SHOWN).map((r) => (
                                <li key={r.id} className="py-2">
                                    <p className="text-sm font-bold text-gray-800">{r.action}</p>
                                    <p className="text-sm text-gray-600"><bdi>{r.user || 'مستخدم محذوف'}</bdi> · <bdi>{formatDateTime(r.at)}</bdi></p>
                                    <ChangeLines items={r.items.slice(0, 4)} />
                                    {r.items.length > 4 && <p className="text-sm text-gray-600">وتغييرات أخرى في السجل.</p>}
                                </li>
                            ))}
                        </ul>
                        <Link to={`/dashboard/changes?student=${studentId}`} className="inline-block py-1 text-sm text-primary-700 underline">السجل كاملاً</Link>
                    </>
                )}
        </section>
    );
}
