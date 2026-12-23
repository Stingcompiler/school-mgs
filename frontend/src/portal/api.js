/**
 * Requests for the parent/student portal. Kept apart from the dashboard
 * client: the portal has its own session cookies (sent only to
 * /api/portal/) and its own refresh.
 */

const BASE = '/api/portal';

let refreshing = null;

async function refresh() {
    if (!refreshing) {
        refreshing = fetch(`${BASE}/refresh/`, { method: 'POST', credentials: 'include' })
            // 'ok', 'rejected' (signed out) or 'unreachable' (try again later).
            .then((r) => (r.ok ? 'ok' : r.status >= 500 ? 'unreachable' : 'rejected'))
            .catch(() => 'unreachable')
            .finally(() => { setTimeout(() => { refreshing = null; }, 0); });
    }
    return refreshing;
}

function errorFrom(data, status) {
    let message = 'حدث خطأ. حاول مرة أخرى.';
    if (data && typeof data === 'object') {
        if (typeof data.error === 'string') message = data.error;
        else if (typeof data.detail === 'string') message = data.detail;
        else {
            const first = Object.values(data).find((v) => typeof v === 'string' || (Array.isArray(v) && typeof v[0] === 'string'));
            if (first) message = Array.isArray(first) ? first[0] : first;
        }
    }
    const error = new Error(message);
    error.status = status;
    error.data = status === 400 ? data : null;
    return error;
}

// No connection, or the server could not be reached: said in Arabic, and
// marked so pages show a retry instead of treating it as a sign-out.
const OFFLINE = 'لا يوجد اتصال. تحقق من الإنترنت وحاول مرة أخرى.';

function offlineError() {
    const error = new Error(OFFLINE);
    error.offline = true;
    return error;
}

/** Only these mean "not signed in"; anything else is worth a retry. */
export const isSignedOut = (error) => error?.status === 401 || error?.status === 403;

async function request(path, { method = 'GET', body, retry = true, blob = false } = {}) {
    const form = body instanceof FormData;
    let response;
    try {
        response = await fetch(`${BASE}${path}`, {
            method,
            credentials: 'include',
            headers: body && !form ? { 'Content-Type': 'application/json' } : {},
            body: form ? body : body ? JSON.stringify(body) : undefined,
        });
    } catch {
        throw offlineError();
    }
    if (response.status >= 502 && response.status <= 504) throw offlineError();
    if (response.status === 401 && retry && !path.startsWith('/login') && !path.startsWith('/activate')) {
        const outcome = await refresh();
        if (outcome === 'ok') return request(path, { method, body, retry: false, blob });
        // A refresh the server could not answer is not a sign-out.
        if (outcome === 'unreachable') throw offlineError();
    }
    if (blob && response.ok) return response.blob();
    let data = null;
    try { data = await response.json(); } catch { /* empty body */ }
    if (!response.ok) throw errorFrom(data, response.status);
    return data;
}

const portalApi = {
    schools: () => request('/schools/'),
    school: (slug) => request(`/schools/${encodeURIComponent(slug)}/`),
    login: (data) => request('/login/', { method: 'POST', body: data }),
    activate: (data) => request('/activate/', { method: 'POST', body: data }),
    logout: () => request('/logout/', { method: 'POST', retry: false }),
    logoutAll: () => request('/logout-all/', { method: 'POST' }),
    me: () => request('/me/'),
    fees: (studentId, enrollmentId) =>
        request(`/students/${studentId}/fees/${enrollmentId ? `?enrollment=${enrollmentId}` : ''}`),
    receipt: (id) => request(`/receipts/${id}/`),
    announcements: () => request('/announcements/'),
    conversations: () => request('/conversations/'),
    conversation: (id) => request(`/conversations/${id}/`),
    startConversation: (form) => request('/conversations/', { method: 'POST', body: form }),
    reply: (id, form) => request(`/conversations/${id}/reply/`, { method: 'POST', body: form }),
    /** url as given by the API, e.g. /api/portal/attachments/5/ */
    attachment: (url) => request(url.replace(BASE, ''), { blob: true }),
    pushStatus: (endpoint) => request(`/push/${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''}`),
    pushSubscribe: (sub) => request('/push/', { method: 'POST', body: sub }),
    pushUnsubscribe: (endpoint) => request('/push/', { method: 'DELETE', body: { endpoint } }),
    timetable: (studentId) => request(`/students/${studentId}/timetable/`),
    results: (studentId, yearId) =>
        request(`/students/${studentId}/results/${yearId ? `?year=${yearId}` : ''}`),
};

export default portalApi;
