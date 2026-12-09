import { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { STAGE_KEY } from '../../api';
import { useAuth } from '../../context/AuthContext';

/**
 * Which stage the whole dashboard shows: all of the account's stages, or one.
 * Every request then carries it (X-Stage); the server never widens an
 * account's view with it. Shown when there is more than one stage to choose.
 */
function StageSwitch() {
    const { user, isOwner } = useAuth();
    const [stages, setStages] = useState(null);
    const chosen = localStorage.getItem(STAGE_KEY) || '';

    useEffect(() => {
        if (!user?.school || user.role === 'teacher') return;  // teachers see their own classes
        if (Array.isArray(user.stages)) {
            setStages(user.stages);
            return;
        }
        // The whole school's open stages; asked without the current choice.
        fetch('/api/stages/', { credentials: 'include' })
            .then((r) => (r.ok ? r.json() : []))
            .then((rows) => setStages(rows.filter((s) => s.is_active)))
            .catch(() => setStages([]));
    }, [user?.id]);

    useEffect(() => {  // a stage that closed or was taken away is dropped
        if (stages && chosen && !stages.some((s) => String(s.id) === chosen)) {
            localStorage.removeItem(STAGE_KEY);
            window.location.reload();
        }
    }, [stages]);

    if (!stages || stages.length < 2) return null;
    const choose = (value) => {
        if (value) localStorage.setItem(STAGE_KEY, value);
        else localStorage.removeItem(STAGE_KEY);
        window.location.reload();
    };
    return (
        <label className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-sm ${chosen ? 'border-primary-400 bg-primary-50 text-primary-800' : 'border-gray-200 text-gray-600'}`}>
            <Layers className="w-4 h-4" aria-hidden="true" />
            <span className="sr-only">المرحلة المعروضة</span>
            <select value={chosen} onChange={(e) => choose(e.target.value)} className="bg-transparent outline-none font-medium">
                <option value="">{isOwner ? 'كل المراحل' : 'كل مراحلي'}</option>
                {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
        </label>
    );
}

export default StageSwitch;
