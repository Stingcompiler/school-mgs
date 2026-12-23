/**
 * API service layer for communicating with Django backend.
 */

import { canQueue, dataKey, enqueue, recall, remember, savedWhen } from '../lib/offline';

const API_BASE = '/api';

const OFFLINE_READ = 'لا يوجد اتصال بالإنترنت، ولم تُفتح هذه الصفحة على هذا الجهاز من قبل. اتصل بالإنترنت ثم أعد المحاولة.';
const OFFLINE_FILE = 'تنزيل الملف يحتاج إلى اتصال بالإنترنت. أعد المحاولة عند عودة الاتصال.';
const OFFLINE_WRITE = 'لا يوجد اتصال بالإنترنت. هذا الإجراء يُسجَّل في الخادم لحظة تنفيذه، فأعد المحاولة عند عودة الاتصال. (الدرجات والحضور ودفعة الطالب الواحد تُحفظ على الجهاز وتُرسل لاحقاً.)';
const NOT_KEPT = 'لا يوجد اتصال، وتعذر الحفظ على هذا الجهاز لأن مساحة المتصفح ممتلئة أو محجوبة. لم يُسجَّل شيء: اكتبه على الورق وأدخله عند عودة الاتصال.';
// A weak network can leave a request hanging: after this it is kept on the device and sent again.
const PATIENCE = 20_000;

/**
 * True only when the server said this account is not signed in. A dropped
 * connection or a server fault is not a sign-out: the page offers a retry.
 */
export const isSignedOut = (error) => error?.message === 'Session expired' || error?.status === 401;

function offlineError(message) {
    const error = new Error(message);
    error.offline = true;
    return error;
}

/** The Arabic file name the server gave a download (filename*=utf-8''...). */
function downloadName(response) {
    const encoded = /filename\*=utf-8''([^;]+)/i.exec(response.headers.get('Content-Disposition') || '');
    return encoded ? decodeURIComponent(encoded[1]) : 'سبورة المقرن.xlsx';
}

// Auth calls are never read from or kept on the device, except "who am I",
// which lets a signed-in user open the dashboard offline.
const keepsCopy = (endpoint) => !endpoint.startsWith('/auth/') || endpoint === '/auth/me/';

// Was the operator's chosen school; only cleared now (see AuthContext).
export const SCHOOL_KEY = 'schoolId';
// The stage the dashboard is looking at (empty: all the account's stages).
export const STAGE_KEY = 'viewStage';
// For an owner who runs several schools: the one the dashboard works in.
export const OWNER_SCHOOL_KEY = 'ownerSchool';

class ApiService {
    async request(endpoint, options = {}) {
        const url = `${API_BASE}${endpoint}`;
        const defaultOptions = {
            credentials: 'include', // Important for cookies
            headers: {
                'Content-Type': 'application/json',
                'X-Stage': localStorage.getItem(STAGE_KEY) || undefined,
                'X-School': localStorage.getItem(OWNER_SCHOOL_KEY) || undefined,
            },
        };

        const config = {
            ...defaultOptions,
            ...options,
            headers: {
                ...defaultOptions.headers,
                ...options.headers,
            },
        };

        // A header set to undefined is dropped (uploads let the browser set the content type).
        Object.keys(config.headers).forEach((key) => config.headers[key] === undefined && delete config.headers[key]);

        const method = (config.method || 'GET').toUpperCase();
        const { fromQueue, queueAbout, file, quiet } = options;
        // A downloaded file is never kept on the device by the app itself.
        // A `quiet` read refreshes the kept copy only: failing, it shows nothing in its place.
        const reading = method === 'GET' && !file && keepsCopy(endpoint) && (quiet ? 'quiet' : true);
        delete config.quiet;
        if (method === 'POST' && canQueue(endpoint)) config.signal = AbortSignal.timeout?.(PATIENCE);
        delete config.file;
        delete config.fromQueue;
        delete config.queueAbout;

        let response;
        try {
            response = await fetch(url, config);
        } catch {
            return this.offline(endpoint, method, config, reading, fromQueue, queueAbout);
        }
        // The server cannot be reached (restarting, or the network in between).
        if (response.status >= 502 && response.status <= 504) {
            return this.offline(endpoint, method, config, reading, fromQueue, queueAbout);
        }

        // Login/logout/refresh report their own 401s; refreshing there would
        // be pointless or would loop.
        const skipRefresh = ['/auth/login/', '/auth/login/otp/', '/auth/logout/', '/auth/refresh/', '/auth/password-reset/',
            '/auth/password-reset/confirm/'].includes(endpoint);
        // The initial "who am I" probe runs for anonymous visitors too, so a
        // failure there is not an expired session worth announcing.
        const silent = endpoint === '/auth/me/';

        if (response.status === 401 && !skipRefresh) {
            const refresh = await this.refreshToken();
            // The server could not answer the refresh (restarting, weak
            // network): that is not a sign-out, so keep the session and fail
            // like any other unreachable request, with its retry.
            if (refresh === 'unreachable') {
                return this.offline(endpoint, method, config, reading, fromQueue, queueAbout);
            }
            const refreshed = refresh === 'ok';
            if (refreshed) {
                // Retry the original request once with the new access token
                try {
                    response = await fetch(url, config);
                } catch {
                    return this.offline(endpoint, method, config, reading, fromQueue, queueAbout);
                }
            }
            if (!refreshed || response.status === 401) {
                if (this.onSessionExpired && !silent) {
                    this.onSessionExpired();
                }
                throw new Error('Session expired');
            }
        }

        if (response.status === 204) {
            return null;
        }

        if (file && response.ok) {
            return { blob: await response.blob(), filename: downloadName(response) };
        }

        let data = null;
        try {
            data = await response.json();
        } catch {
            // Non-JSON body (e.g. an HTML error page)
        }

        if (!response.ok) {
            const error = new Error(this.extractError(data));
            // Field-level messages, for forms that show each next to its field.
            error.status = response.status;
            error.data = response.status === 400 ? data : null;
            throw error;
        }

        if (reading) remember(dataKey(endpoint, config.headers), data);
        return data;
    }

    async offline(endpoint, method, config, reading, fromQueue, queueAbout) {
        if (reading) {
            const saved = reading !== 'quiet' && await recall(dataKey(endpoint, config.headers));
            if (saved) return saved.data;
            throw offlineError(OFFLINE_READ);
        }
        if (method !== 'GET' && !fromQueue && canQueue(endpoint)) {
            try {
                const item = enqueue(endpoint, method, config.body, config.headers, queueAbout);
                return { queued: true, slip: JSON.parse(item.body).slip };
            } catch {
                throw offlineError(NOT_KEPT);
            }
        }
        // A read that is not kept on the device: a downloaded file, or an account call.
        if (method === 'GET') throw offlineError(keepsCopy(endpoint) ? OFFLINE_FILE : OFFLINE_READ);
        throw offlineError(OFFLINE_WRITE);
    }

    extractError(data) {
        if (!data || typeof data !== 'object') return 'An error occurred';
        if (typeof data.error === 'string') return data.error;
        if (typeof data.detail === 'string') return data.detail;
        // DRF validation errors: { field: ["message"] } or { non_field_errors: [...] }
        for (const value of Object.values(data)) {
            if (typeof value === 'string') return value;
            if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
        }
        return 'An error occurred';
    }

    async refreshToken() {
        // Share one refresh between requests that fail at the same moment
        if (!this.refreshPromise) {
            this.refreshPromise = fetch(`${API_BASE}/auth/refresh/`, {
                method: 'POST',
                credentials: 'include',
            })
                // Only an answer that rejects the session means signed out.
                .then((res) => (res.ok ? 'ok' : res.status >= 500 ? 'unreachable' : 'rejected'))
                .catch(() => 'unreachable')
                .finally(() => {
                    this.refreshPromise = null;
                });
        }
        return this.refreshPromise;
    }

    // Auth
    requestPasswordReset(identifier) {
        return this.request('/auth/password-reset/', { method: 'POST', body: JSON.stringify({ identifier }) });
    }

    checkPasswordReset(uid, token) {
        return this.request('/auth/password-reset/confirm/', { method: 'POST', body: JSON.stringify({ uid, token }) });
    }

    confirmPasswordReset(uid, token, password) {
        return this.request('/auth/password-reset/confirm/', {
            method: 'POST', body: JSON.stringify({ uid, token, password }),
        });
    }

    login(username, password) {
        return this.request('/auth/login/', {
            method: 'POST',
            body: JSON.stringify({ username, password }),
        });
    }

    loginOtp(ticket, code) {
        return this.request('/auth/login/otp/', { method: 'POST', body: JSON.stringify({ ticket, code }) });
    }

    // Platform operator: two-step sign-in (see backend/school/operator_auth.py)
    twoFactorSetup() {
        return this.request('/auth/two-factor/setup/', { method: 'POST' });
    }

    twoFactorEnable(code) {
        return this.request('/auth/two-factor/enable/', { method: 'POST', body: JSON.stringify({ code }) });
    }

    logout() {
        return this.request('/auth/logout/', {
            method: 'POST',
        });
    }

    getMe() {
        return this.request('/auth/me/');
    }

    // Dashboard
    getDashboardStats() {
        return this.request('/dashboard/stats/');
    }

    // Students
    getStudents(params = {}) {
        const query = new URLSearchParams(params).toString();
        return this.request(`/students/${query ? `?${query}` : ''}`);
    }

    // Excel files of the lists, with the same filters (see backend/school/exports.py)
    download(endpoint, params = {}) {
        const query = new URLSearchParams(params).toString();
        return this.request(`${endpoint}export/${query ? `?${query}` : ''}`, { file: true });
    }

    /** The empty Excel file for adding many students. */
    studentsTemplate() {
        return this.request('/students/import_template/', { file: true });
    }

    /** Check a filled file; with `save`, add its students if every row is right. */
    importStudents(file, save) {
        const body = new FormData();
        body.append('file', file);
        if (save) body.append('save', 'true');
        return this.request('/students/import_file/', { method: 'POST', body, headers: { 'Content-Type': undefined } });
    }

    getStudent(id) {
        return this.request(`/students/${id}/`);
    }

    /** What a student and their brothers and sisters owe, year by year. */
    getFamilyOwing(studentId) {
        return this.request(`/family-payments/?student=${studentId}`);
    }

    /** One sum for several students: a receipt each, or one waiting transfer (arrived: false). */
    payForFamily(data) {
        return this.request('/family-payments/', { method: 'POST', body: JSON.stringify(data) });
    }

    getFamilyReceipts(key) {
        return this.request(`/family-payments/${key}/`);
    }

    /** Siblings (same parent phone) with what each owes this year. */
    getStudentFamily(id) {
        return this.request(`/students/${id}/family/`);
    }

    /** { percent, reason }: a percentage off every tuition instalment of the enrollment. */
    discountEnrollment(id, data) {
        return this.request(`/enrollments/${id}/discount/`, { method: 'POST', body: JSON.stringify(data) });
    }

    /** When a student joined late: {joined_on, months?, preview?}; the reply lists each charge before and after. */
    setJoining(id, data) {
        return this.request(`/enrollments/${id}/joining/`, { method: 'POST', body: JSON.stringify(data) });
    }

    getLateJoiners() {
        return this.request('/late-joiners/');
    }

    saveLateJoiners(byMonth) {
        return this.request('/late-joiners/', { method: 'PATCH', body: JSON.stringify({ by_month: byMonth }) });
    }

    createStudent(data) {
        return this.request('/students/', {
            method: 'POST',
            body: JSON.stringify(data),
        });
    }

    updateStudent(id, data) {
        return this.request(`/students/${id}/`, {
            method: 'PUT',
            body: JSON.stringify(data),
        });
    }

    /** Only the given fields change. */
    patchStudent(id, data) {
        return this.request(`/students/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    /** This year's students lacking an identity number, birth date, gender or track, by grade. */
    getMissingData() {
        return this.request('/students/missing_data/');
    }

    /** The next free student code: {code}. */
    getNextStudentCode() {
        return this.request('/students/next_code/');
    }

    deleteStudent(id) {
        return this.request(`/students/${id}/`, {
            method: 'DELETE',
        });
    }

    // Enrollments
    createEnrollment(data) {
        return this.request('/enrollments/', { method: 'POST', body: JSON.stringify(data) });
    }

    closeEnrollment(id, data) {
        return this.request(`/enrollments/${id}/close/`, { method: 'POST', body: JSON.stringify(data) });
    }

    // Payments & charges
    /** `queueAbout`: what the temporary slip says if there is no connection. */
    createPayment(data, queueAbout) {
        return this.request('/payments/', { method: 'POST', body: JSON.stringify(data), queueAbout });
    }

    /** Transfers not yet seen in the school's account (status: waiting or rejected). */
    /** The cash box: the last count, what moved since and the counts before. */
    getCash() {
        return this.request('/cash/');
    }

    countCash(data) {
        return this.request('/cash/count/', { method: 'POST', body: JSON.stringify(data) });
    }

    moveCash(data) {
        return this.request('/cash/move/', { method: 'POST', body: JSON.stringify(data) });
    }

    voidCashCount(id, reason) {
        return this.request(`/cash/${id}/void_count/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    voidCashMove(id, reason) {
        return this.request(`/cash/${id}/void_move/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    /** Certificate exam fees of a year: each grade's figures and what was handed on. */
    getExamFees(year) {
        return this.request(`/exam-fees/?year=${year}`);
    }

    getExamFeeStudents(grade, year) {
        return this.request(`/exam-fees/students/?grade=${grade}&year=${year}`);
    }

    issueExamFees(data) {
        return this.request('/exam-fees/issue/', { method: 'POST', body: JSON.stringify(data) });
    }

    withdrawExamFees(data) {
        return this.request('/exam-fees/withdraw/', { method: 'POST', body: JSON.stringify(data) });
    }

    convertExamFees(data) {
        return this.request('/exam-fees/convert/', { method: 'POST', body: JSON.stringify(data) });
    }

    remitExamFees(data) {
        return this.request('/exam-fees/remit/', { method: 'POST', body: JSON.stringify(data) });
    }

    voidExamRemittance(id, reason) {
        return this.request(`/exam-fees/${id}/void/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    getPendingTransfers(status = 'waiting') {
        return this.request(`/pending-transfers/?status=${status}`);
    }

    /** Record a transfer as waiting: no receipt, and the balance stays. */
    holdTransfer(data, queueAbout) {
        return this.request('/pending-transfers/', { method: 'POST', body: JSON.stringify(data), queueAbout });
    }

    /** The waiting transfers beside a bank statement file; records nothing. */
    matchStatement(file) {
        const body = new FormData();
        body.append('file', file);
        return this.request('/pending-transfers/match/', { method: 'POST', body, headers: { 'Content-Type': undefined } });
    }

    confirmTransfer(id) {
        return this.request(`/pending-transfers/${id}/confirm/`, { method: 'POST' });
    }

    rejectTransfer(id, reason) {
        return this.request(`/pending-transfers/${id}/reject/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    createCharge(data) {
        return this.request('/charges/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateCharge(id, data) {
        return this.request(`/charges/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    deleteCharge(id) {
        return this.request(`/charges/${id}/`, { method: 'DELETE' });
    }

    getReceipts(params = {}) {
        const query = new URLSearchParams(params).toString();
        return this.request(`/receipts/${query ? `?${query}` : ''}`);
    }

    /** Totals by payment method for the same filters as getReceipts. */
    getReceiptSummary(params = {}) {
        const query = new URLSearchParams(params).toString();
        return this.request(`/receipts/summary/${query ? `?${query}` : ''}`);
    }

    getReceipt(id) {
        return this.request(`/receipts/${id}/`);
    }

    familyMessages(params = {}) {
        const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return this.request(`/family-messages/${q ? `?${q}` : ''}`);
    }

    familyMessagesSummary() {
        return this.request('/family-messages/summary/');
    }

    familyMessage(id) {
        return this.request(`/family-messages/${id}/`);
    }

    familyMessageAction(id, action, data) {
        const form = data instanceof FormData;
        return this.request(`/family-messages/${id}/${action}/`, {
            method: 'POST',
            body: form ? data : JSON.stringify(data || {}),
            ...(form ? { headers: { 'Content-Type': undefined } } : {}),
        });
    }

    async familyAttachment(url) {
        const school = localStorage.getItem(SCHOOL_KEY);
        const res = await fetch(url, { credentials: 'include', headers: school ? { 'X-School': school } : {} });
        if (!res.ok) throw new Error('تعذر فتح المرفق');
        return res.blob();
    }

    getCannedReplies() {
        return this.request('/canned-replies/');
    }

    addCannedReply(data) {
        return this.request('/canned-replies/', { method: 'POST', body: JSON.stringify(data) });
    }

    deleteCannedReply(id) {
        return this.request(`/canned-replies/?id=${id}`, { method: 'DELETE' });
    }

    getPortalSettings() {
        return this.request('/portal-settings/');
    }

    updatePortalSettings(data) {
        return this.request('/portal-settings/', { method: 'PATCH', body: JSON.stringify(data) });
    }

    getStudentPortal(studentId) {
        return this.request(`/students/${studentId}/portal/`);
    }

    studentPortalAction(studentId, kind, action) {
        return this.request(`/students/${studentId}/portal/`, { method: 'POST', body: JSON.stringify({ kind, action }) });
    }

    voidPayment(paymentId, reason) {
        return this.request(`/payments/${paymentId}/void/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    getArrears(params = {}) {
        const query = new URLSearchParams(params).toString();
        return this.request(`/reports/arrears/${query ? `?${query}` : ''}`);
    }

    // Settings: academic years, grades, fee plans, staff users
    getSetup() {
        return this.request('/setup/');
    }

    /** {step, done} or {hidden}: the owner's marks on the start guide. */
    updateSetup(data) {
        return this.request('/setup/', { method: 'POST', body: JSON.stringify(data) });
    }

    getAcademicYears() {
        return this.request('/academic-years/');
    }

    createAcademicYear(data) {
        return this.request('/academic-years/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateAcademicYear(id, data) {
        return this.request(`/academic-years/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    setCurrentYear(id) {
        return this.request(`/academic-years/${id}/set_current/`, { method: 'POST' });
    }

    /** Who failed the final exam, before promoteAll moves the rest. */
    getPromotionReview(yearId) {
        return this.request(`/academic-years/${yearId}/promotion_review/`);
    }

    promoteAll(fromYearId, toYearId, decisions = {}) {
        return this.request(`/academic-years/${fromYearId}/promote_all/`, {
            method: 'POST',
            body: JSON.stringify({ to_year: toYearId, decisions }),
        });
    }

    getStages() {
        return this.request('/stages/');
    }

    createStage(data) {
        return this.request('/stages/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateStage(id, data) {
        return this.request(`/stages/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    deleteStage(id) {
        return this.request(`/stages/${id}/`, { method: 'DELETE' });
    }

    getGradeLevels(activeOnly = false) {
        return this.request(`/grade-levels/${activeOnly ? '?active=true' : ''}`);
    }

    createGradeLevel(data) {
        return this.request('/grade-levels/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateGradeLevel(id, data) {
        return this.request(`/grade-levels/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    // Classes (فصول) of a grade, and which students sit in each.
    /** The year's figures by grade, gender and age. */
    getStatistics(params = {}) {
        return this.request(`/statistics/?${new URLSearchParams(params)}`);
    }

    // Transport: every change returns the routes as they are now.
    getTransport() {
        return this.request('/transport/');
    }

    saveTransportRoute(data) {
        return this.request('/transport/route/', { method: 'POST', body: JSON.stringify(data) });
    }

    saveRider(data) {
        return this.request('/transport/rider/', { method: 'POST', body: JSON.stringify(data) });
    }

    getTransportMonth(month) {
        return this.request(`/transport/month/?month=${month}`);
    }

    chargeTransportMonth(month, dueDate, total) {
        return this.request('/transport/charge/', { method: 'POST', body: JSON.stringify({ month, due_date: dueDate, total }) });
    }

    // Timetable: `of` is { grade, section } for one class's week.
    getTimetable(of = {}) {
        return this.request(`/timetable/?${new URLSearchParams(of)}`);
    }

    getMyTimetable() {
        return this.request('/timetable/mine/');
    }

    getTeacherWeek(user) {
        return this.request(`/timetable/teacher/?user=${user}`);
    }

    getTeacherLoads(from, to) {
        return this.request(`/timetable/loads/?${new URLSearchParams({ from, to })}`);
    }

    saveLesson(data) {
        return this.request('/timetable/lesson/', { method: 'POST', body: JSON.stringify(data) });
    }

    saveSchoolWeek(days, periods) {
        return this.request('/timetable/week/', { method: 'POST', body: JSON.stringify({ days, periods }) });
    }

    copyTimetable() {
        return this.request('/timetable/copy/', { method: 'POST' });
    }

    getTeacherDay(date) {
        return this.request(`/timetable/day/?${new URLSearchParams({ date })}`);
    }

    addTeacherAbsence(user, date, reason) {
        return this.request('/timetable/absent/', { method: 'POST', body: JSON.stringify({ user, date, reason }) });
    }

    removeTeacherAbsence(id) {
        return this.request(`/timetable/absent/${id}/remove/`, { method: 'POST' });
    }

    setLessonCover(absence, data) {
        return this.request(`/timetable/absent/${absence}/cover/`, { method: 'POST', body: JSON.stringify(data) });
    }

    /** A day's classes and, for the office, its absent students. */
    getAttendance(date) {
        return this.request(`/attendance/?${new URLSearchParams({ date })}`);
    }

    getAttendanceSheet(grade, section, date) {
        return this.request(`/attendance/sheet/?${new URLSearchParams({ grade, section: section || '', date })}`);
    }

    saveAttendance(date, students, label, link) {
        return this.request('/attendance/save/', {
            method: 'POST', body: JSON.stringify({ date, students }), queueAbout: { label, link },
        });
    }

    followUpAbsence(id, data) {
        return this.request(`/attendance/${id}/follow_up/`, { method: 'POST', body: JSON.stringify(data) });
    }

    /** Certificate exam candidates of a grade. */
    /** Transfer certificates and enrolment letters: {student} or {year}. */
    getLetters(params = {}) {
        return this.request(`/letters/?${new URLSearchParams(params)}`);
    }

    getLetter(id) {
        return this.request(`/letters/${id}/`);
    }

    issueLetter(data) {
        return this.request('/letters/', { method: 'POST', body: JSON.stringify(data) });
    }

    voidLetter(id, reason) {
        return this.request(`/letters/${id}/void/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    /** What families see now, or (`ended`) the latest that ended or were withdrawn. */
    getAnnouncements(ended = false) {
        return this.request(`/announcements/${ended ? '?ended=1' : ''}`);
    }

    publishAnnouncement(data) {
        return this.request('/announcements/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateAnnouncement(id, data) {
        return this.request(`/announcements/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    withdrawAnnouncement(id) {
        return this.request(`/announcements/${id}/withdraw/`, { method: 'POST' });
    }

    /** `audience`: {whole_school} or {grades, sections}. */
    getAnnouncementReach(audience) {
        return this.request('/announcements/reach/', { method: 'POST', body: JSON.stringify(audience) });
    }

    /** Who owes what, kept on the device to take fees offline: always all the account's stages. */
    getOwing(quiet = false) {
        return this.request('/offline/', { headers: { 'X-Stage': undefined }, quiet });
    }

    owingSavedAt() {
        return savedWhen(dataKey('/offline/', { 'X-School': localStorage.getItem(OWNER_SCHOOL_KEY) }));
    }

    dropSlip(data) {
        return this.request('/offline/drop/', { method: 'POST', body: JSON.stringify(data) });
    }

    /** Who changed fees and student details: {student, type, user, q, from, to, page} or a whole {batch}. */
    getChanges(params = {}) {
        return this.request(`/changes/?${new URLSearchParams(params)}`);
    }

    exportChanges(params) {
        return this.download('/changes/', params);
    }

    getSections() {
        return this.request('/sections/');
    }

    getCertificates(grade, year) {
        return this.request(`/certificates/?${new URLSearchParams({ grade, ...(year && { year }) })}`);
    }

    saveCertificates(students) {
        return this.request('/certificates/save/', { method: 'POST', body: JSON.stringify({ students }) });
    }

    getSectionRoster(grade, year) {
        return this.request(`/sections/roster/?${new URLSearchParams({ grade, ...(year && { year }) })}`);
    }

    createSection(data) {
        return this.request('/sections/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateSection(id, data) {
        return this.request(`/sections/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    deleteSection(id) {
        return this.request(`/sections/${id}/`, { method: 'DELETE' });
    }

    /** `students`: [{enrollment, section}]; a null section takes the student out of their class. */
    assignSections(students) {
        return this.request('/sections/assign/', { method: 'POST', body: JSON.stringify({ students }) });
    }

    getFeePlans(yearId) {
        return this.request(`/fee-plans/${yearId ? `?year=${yearId}` : ''}`);
    }

    saveFeePlan(plan) {
        if (plan.id) {
            return this.request(`/fee-plans/${plan.id}/`, { method: 'PUT', body: JSON.stringify(plan) });
        }
        return this.request('/fee-plans/', { method: 'POST', body: JSON.stringify(plan) });
    }

    applyFeePlan(id) {
        return this.request(`/fee-plans/${id}/apply/`, { method: 'POST' });
    }

    getUsers() {
        return this.request('/users/');
    }

    createUser(data) {
        return this.request('/users/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateUser(id, data) {
        return this.request(`/users/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    // Legacy results (read-only, from before exams)
    getResults(studentId = null) {
        const query = studentId ? `?student=${studentId}` : '';
        return this.request(`/results/${query}`);
    }

    // Subjects and curriculum
    getSubjects() {
        return this.request('/subjects/');
    }

    saveSubject(subject) {
        return subject.id
            ? this.request(`/subjects/${subject.id}/`, { method: 'PATCH', body: JSON.stringify(subject) })
            : this.request('/subjects/', { method: 'POST', body: JSON.stringify(subject) });
    }

    getGradeSubjects(gradeId) {
        return this.request(`/grade-subjects/${gradeId ? `?grade=${gradeId}` : ''}`);
    }

    saveGradeSubject(item) {
        return item.id
            ? this.request(`/grade-subjects/${item.id}/`, { method: 'PATCH', body: JSON.stringify(item) })
            : this.request('/grade-subjects/', { method: 'POST', body: JSON.stringify(item) });
    }

    deleteGradeSubject(id) {
        return this.request(`/grade-subjects/${id}/`, { method: 'DELETE' });
    }

    getTeacherAssignments() {
        return this.request('/teacher-assignments/');
    }

    getMyClasses() {
        return this.request('/teacher-assignments/mine/');
    }

    createTeacherAssignment(data) {
        return this.request('/teacher-assignments/', { method: 'POST', body: JSON.stringify(data) });
    }

    getTeachers() {
        return this.request('/teacher-assignments/teachers/');
    }

    deleteTeacherAssignment(id) {
        return this.request(`/teacher-assignments/${id}/`, { method: 'DELETE' });
    }

    // Exams
    getExams(params = {}) {
        const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return this.request(`/exams/${query ? `?${query}` : ''}`);
    }

    createExam(data) {
        return this.request('/exams/', { method: 'POST', body: JSON.stringify(data) });
    }

    updateExam(id, data) {
        return this.request(`/exams/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    deleteExam(id) {
        return this.request(`/exams/${id}/`, { method: 'DELETE' });
    }

    getExamSheet(id) {
        return this.request(`/exams/${id}/sheet/`);
    }

    saveScores(id, scores, examName) {
        return this.request(`/exams/${id}/scores/`, {
            method: 'POST', body: JSON.stringify({ scores }),
            queueAbout: { label: examName, link: `/dashboard/exams/${id}` },
        });
    }

    examTransition(id, action, reason = '') {
        return this.request(`/exams/${id}/transition/`, {
            method: 'POST',
            body: JSON.stringify({ action, reason }),
        });
    }

    getExamChanges(id) {
        return this.request(`/exams/${id}/changes/`);
    }

    syncExamSubjects(id) {
        return this.request(`/exams/${id}/sync_subjects/`, { method: 'POST' });
    }

    updateExamSubject(id, data) {
        return this.request(`/exam-subjects/${id}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    getReportCard(studentId, yearId) {
        return this.request(`/students/${studentId}/report-card/${yearId ? `?year=${yearId}` : ''}`);
    }

    // Expenses
    getExpenseCategories() {
        return this.request('/expense-categories/');
    }

    saveExpenseCategory(category) {
        return category.id
            ? this.request(`/expense-categories/${category.id}/`, { method: 'PATCH', body: JSON.stringify(category) })
            : this.request('/expense-categories/', { method: 'POST', body: JSON.stringify(category) });
    }

    getExpenses(params = {}) {
        const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return this.request(`/expenses/${query ? `?${query}` : ''}`);
    }

    createExpense(data) {
        return this.request('/expenses/', { method: 'POST', body: JSON.stringify(data) });
    }

    voidExpense(id, reason) {
        return this.request(`/expenses/${id}/void/`, { method: 'POST', body: JSON.stringify({ reason }) });
    }

    // Employees and advances
    getEmployees(activeOnly = false) {
        return this.request(`/employees/${activeOnly ? '?active=true' : ''}`);
    }

    saveEmployee(employee) {
        return employee.id
            ? this.request(`/employees/${employee.id}/`, { method: 'PATCH', body: JSON.stringify(employee) })
            : this.request('/employees/', { method: 'POST', body: JSON.stringify(employee) });
    }

    getTeacherAccounts() {
        return this.request('/employees/accounts/');
    }

    getAdvances(employeeId) {
        return this.request(`/salary-advances/${employeeId ? `?employee=${employeeId}` : ''}`);
    }

    createAdvance(data) {
        return this.request('/salary-advances/', { method: 'POST', body: JSON.stringify(data) });
    }

    deleteAdvance(id) {
        return this.request(`/salary-advances/${id}/`, { method: 'DELETE' });
    }

    // Payroll
    getPayrollRuns() {
        return this.request('/payroll-runs/');
    }

    getSalaryArrears() {
        return this.request('/payroll-runs/arrears/');
    }

    /** The month's lessons from the timetable; `off` lists the days without school. */
    getMonthLessons(runId, off = []) {
        return this.request(`/payroll-runs/${runId}/lessons/${off.length ? `?off=${off.join(',')}` : ''}`);
    }

    fillMonthLessons(runId, off) {
        return this.request(`/payroll-runs/${runId}/lessons/`, { method: 'POST', body: JSON.stringify({ off }) });
    }

    getPayrollRun(id) {
        return this.request(`/payroll-runs/${id}/`);
    }

    createPayrollRun(year, month) {
        return this.request('/payroll-runs/', { method: 'POST', body: JSON.stringify({ year, month }) });
    }

    deletePayrollRun(id) {
        return this.request(`/payroll-runs/${id}/`, { method: 'DELETE' });
    }

    updatePayrollLine(runId, lineId, data) {
        return this.request(`/payroll-runs/${runId}/lines/${lineId}/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    removePayrollLine(runId, lineId) {
        return this.request(`/payroll-runs/${runId}/lines/${lineId}/`, { method: 'DELETE' });
    }

    addPayrollEmployee(runId, employee) {
        return this.request(`/payroll-runs/${runId}/add_employee/`, { method: 'POST', body: JSON.stringify({ employee }) });
    }

    payrollAction(runId, action, data = {}) {
        return this.request(`/payroll-runs/${runId}/${action}/`, { method: 'POST', body: JSON.stringify(data) });
    }

    getStageReport(params = {}) {
        const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return this.request(`/reports/stages/${query ? `?${query}` : ''}`);
    }

    getCashSummary(params = {}) {
        const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return this.request(`/reports/cash-summary/${query ? `?${query}` : ''}`);
    }

    // Schools (platform admin)
    getSchools() {
        return this.request('/schools/');
    }

    getOwners() {
        return this.request('/platform/owners/');
    }

    getMySchools() {
        return this.request('/my-schools/');
    }

    requestUpgrade(data) {
        return this.request('/my-schools/upgrade/', { method: 'POST', body: JSON.stringify(data) });
    }

    requestSchool(data) {
        return this.request('/my-schools/', { method: 'POST', body: JSON.stringify(data) });
    }

    saveSchool(school) {
        return school.id
            ? this.request(`/schools/${school.id}/`, { method: 'PATCH', body: JSON.stringify(school) })
            : this.request('/schools/', { method: 'POST', body: JSON.stringify(school) });
    }

    // Operations console (platform admin)
    getPlatformOverview() {
        return this.request('/platform/overview/');
    }

    getPlatformAnalytics(days, section) {
        const params = new URLSearchParams({ days: String(days) });
        if (section) params.set('section', section);
        return this.request(`/platform/analytics/?${params}`);
    }

    getPlans() {
        return this.request('/plans/');
    }

    // ---- platform website (public)
    getPublicPlans() {
        return this.request('/public/plans/');
    }

    submitPlatformRequest(data) {
        return this.request('/public/requests/', { method: 'POST', body: JSON.stringify(data) });
    }

    /** What a school recorded for the transfer certificate or letter that carries this code. */
    verifyLetter(code) {
        return this.request('/public/verify/', { method: 'POST', body: JSON.stringify({ code }) });
    }

    trackPlatformRequest(code, phone) {
        return this.request('/public/requests/track/', { method: 'POST', body: JSON.stringify({ code, phone }) });
    }

    // ---- schools' public pages
    getPublicSchools() {
        return this.request('/public/schools/');
    }

    getPublicSchoolPage(slug) {
        return this.request(`/public/schools/${encodeURIComponent(slug)}/`);
    }

    sendSchoolPageMessage(slug, data) {
        return this.request(`/public/schools/${encodeURIComponent(slug)}/messages/`, { method: 'POST', body: JSON.stringify(data) });
    }

    getSchoolPage() {
        return this.request('/school-page/');
    }

    updateSchoolPage(data) {
        return this.request('/school-page/', { method: 'PATCH', body: JSON.stringify(data) });
    }

    async uploadSchoolPageImage(kind, file) {
        const body = new FormData();
        body.append('kind', kind);
        body.append('file', file);
        // No JSON content type: the browser sets the multipart boundary.
        return this.request('/school-page/image/', { method: 'POST', body, headers: { 'Content-Type': undefined } });
    }

    deleteSchoolPageImage(kind) {
        return this.request(`/school-page/image/?kind=${kind}`, { method: 'DELETE' });
    }

    // ---- platform requests (console)
    getPlatformRequests(params = {}) {
        const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
        return this.request(`/platform-requests/${query ? `?${query}` : ''}`);
    }

    progressPlatformRequest(id, data) {
        return this.request(`/platform-requests/${id}/progress/`, { method: 'POST', body: JSON.stringify(data) });
    }

    convertPlatformRequest(id, data) {
        return this.request(`/platform-requests/${id}/convert/`, { method: 'POST', body: JSON.stringify(data) });
    }

    savePlan(plan) {
        return plan.id
            ? this.request(`/plans/${plan.id}/`, { method: 'PATCH', body: JSON.stringify(plan) })
            : this.request('/plans/', { method: 'POST', body: JSON.stringify(plan) });
    }

    getSchool(id) {
        return this.request(`/schools/${id}/`);
    }

    getSubscription(schoolId) {
        return this.request(`/schools/${schoolId}/subscription/`);
    }

    getSchoolAdmins(schoolId) {
        return this.request(`/schools/${schoolId}/admins/`);
    }

    createSchoolAdmin(schoolId, data) {
        return this.request(`/schools/${schoolId}/admins/`, { method: 'POST', body: JSON.stringify(data) });
    }

    sendAdminResetLink(schoolId, userId) {
        return this.request(`/schools/${schoolId}/admins/${userId}/reset-link/`, { method: 'POST' });
    }

    updateSubscription(schoolId, data) {
        return this.request(`/schools/${schoolId}/subscription/`, { method: 'PATCH', body: JSON.stringify(data) });
    }

    recordSubscriptionPayment(schoolId, data) {
        return this.request(`/schools/${schoolId}/payments/`, { method: 'POST', body: JSON.stringify(data) });
    }

    voidSubscriptionPayment(schoolId, paymentId, reason) {
        return this.request(`/schools/${schoolId}/payments/${paymentId}/void/`, {
            method: 'POST', body: JSON.stringify({ reason }),
        });
    }

    extendSubscription(schoolId, days, reason) {
        return this.request(`/schools/${schoolId}/extend/`, { method: 'POST', body: JSON.stringify({ days, reason }) });
    }

    // Contact Messages (admin)
    getContactMessages(params = {}) {
        const query = new URLSearchParams(params).toString();
        return this.request(`/contact-messages/${query ? `?${query}` : ''}`);
    }

    updateContactMessage(id, data) {
        return this.request(`/contact-messages/${id}/`, {
            method: 'PATCH',
            body: JSON.stringify(data),
        });
    }

    deleteContactMessage(id) {
        return this.request(`/contact-messages/${id}/`, {
            method: 'DELETE',
        });
    }

    onSessionExpired = null;
    refreshPromise = null;
}

export const api = new ApiService();
export default api;
