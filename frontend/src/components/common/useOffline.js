import { useEffect, useState } from 'react';
import { OFFLINE_EVENT, offlineState } from '../../lib/offline';

/** The connection and what waits on this device, kept current. */
export default function useOffline() {
    const [state, setState] = useState(offlineState);
    useEffect(() => {
        const update = () => setState(offlineState());
        update();
        window.addEventListener(OFFLINE_EVENT, update);
        return () => window.removeEventListener(OFFLINE_EVENT, update);
    }, []);
    return state;
}
