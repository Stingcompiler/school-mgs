import { useEffect } from 'react';
import api from '../../api';

const FRESH = 3 * 3_600_000; // the list is a few dozen KB: often enough to be useful, not a drain on mobile data

/** Keeps the list of who owes what on a cashier's device, so fees can be taken when the connection is lost. */
export default function useKeepOwing(enabled) {
    useEffect(() => {
        if (!enabled) return undefined;
        const refresh = async () => {
            if (!navigator.onLine) return;
            const at = await api.owingSavedAt();
            if (!at || Date.now() - at > FRESH) await api.getOwing(true).catch(() => null);
        };
        refresh();
        const timer = setInterval(refresh, 1_800_000);
        window.addEventListener('online', refresh);
        return () => { clearInterval(timer); window.removeEventListener('online', refresh); };
    }, [enabled]);
}
