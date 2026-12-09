/**
 * Page-view tracking for the platform's own statistics. No cookies and no
 * personal data: a random visitor id in localStorage, a session id in
 * sessionStorage, the time zone (for the country) and the device model
 * when the browser offers it. Honors "Do Not Track".
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

function randomId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
        (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
}

function stored(storage, key) {
    try {
        let value = storage.getItem(key);
        if (!value) {
            value = randomId();
            storage.setItem(key, value);
        }
        return value;
    } catch {
        return randomId();
    }
}

// Chrome on Android hides the phone model in the user agent; Client Hints give it.
let hints = null;
function deviceHints() {
    if (!hints) {
        const data = navigator.userAgentData;
        hints = data?.getHighEntropyValues
            ? data.getHighEntropyValues(['model']).then((v) => ({ model: v.model || '', mobile: data.mobile }))
                .catch(() => ({ mobile: data.mobile }))
            : Promise.resolve({});
    }
    return hints;
}

let firstView = true;

async function track(path) {
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
    const { model, mobile } = await deviceHints();
    const body = {
        visitor: stored(localStorage, 'sv_visitor'),
        session: stored(sessionStorage, 'sv_session'),
        path,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        // The referring site only matters for the page the visit started on.
        referrer: firstView ? document.referrer : '',
        model,
        mobile,
    };
    firstView = false;
    fetch('/api/analytics/track/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'omit',
        keepalive: true,
    }).catch(() => {});
}

/** Rendered once inside the router: records each page the visitor opens. */
export function PageTracker() {
    const { pathname } = useLocation();
    useEffect(() => { track(pathname); }, [pathname]);
    return null;
}
