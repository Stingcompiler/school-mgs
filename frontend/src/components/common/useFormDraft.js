import { useEffect, useMemo, useRef, useState } from 'react';
import { OWNER_SCHOOL_KEY } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { draftKey, readDraft, writeDraft } from '../../lib/formDrafts';

/**
 * Keeps what is typed in a form until it is saved, so leaving the page or an
 * expired session loses nothing (lib/formDrafts.js).
 *
 * `start` is the form as it opened (null while it loads). Only the fields that
 * differ from it are kept, so putting them back does not undo what someone
 * else saved meanwhile in the others.
 */
export default function useFormDraft(name, form, setForm, start) {
    const { user } = useAuth();
    const key = draftKey(user?.id, localStorage.getItem(OWNER_SCHOOL_KEY) || '', name);
    const opened = useRef(null);
    const saved = useRef(false);
    const [restored, setRestored] = useState(false);

    const typed = useMemo(() => (form && start ? Object.fromEntries(Object.entries(form)
        .filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(start[field]))) : null), [form, start]);

    useEffect(() => {
        if (!typed || !user || saved.current) return;
        if (opened.current !== key) {
            opened.current = key;
            const draft = readDraft(key);
            if (draft) {
                setForm((now) => ({ ...now, ...draft }));
                setRestored(true);
                return;
            }
        }
        writeDraft(key, typed);
    }, [key, typed]);

    return {
        restored,
        /** The form was saved and the page is being left. */
        clear: () => { saved.current = true; writeDraft(key, {}); },
        discard: () => { setForm((now) => ({ ...now, ...start })); setRestored(false); },
        /** Saved, and the form stays open. */
        settle: () => setRestored(false),
    };
}
