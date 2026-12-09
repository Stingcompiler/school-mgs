/**
 * API service layer for communicating with Django backend.
 */

const API_BASE = '/api';

class ApiService {
    async request(endpoint, options = {}) {
        const url = `${API_BASE}${endpoint}`;
        const defaultOptions = {
            credentials: 'include', // Important for cookies
            headers: {
                'Content-Type': 'application/json',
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

        let response = await fetch(url, config);

        // Login/logout/refresh report their own 401s; refreshing there would
        // be pointless or would loop.
        const skipRefresh = ['/auth/login/', '/auth/logout/', '/auth/refresh/'].includes(endpoint);
        // The initial "who am I" probe runs for anonymous visitors too, so a
        // failure there is not an expired session worth announcing.
        const silent = endpoint === '/auth/me/';

        if (response.status === 401 && !skipRefresh) {
            const refreshed = await this.refreshToken();
            if (refreshed) {
                // Retry the original request once with the new access token
                response = await fetch(url, config);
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

        let data = null;
        try {
            data = await response.json();
        } catch {
            // Non-JSON body (e.g. an HTML error page)
        }

        if (!response.ok) {
            throw new Error(this.extractError(data));
        }

        return data;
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
                .then(res => res.ok)
                .catch(() => false)
                .finally(() => {
                    this.refreshPromise = null;
                });
        }
        return this.refreshPromise;
    }

    // Auth
    login(username, password) {
        return this.request('/auth/login/', {
            method: 'POST',
            body: JSON.stringify({ username, password }),
        });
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

    getStudent(id) {
        return this.request(`/students/${id}/`);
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

    deleteStudent(id) {
        return this.request(`/students/${id}/`, {
            method: 'DELETE',
        });
    }

    // Payments
    createPayment(studentId, installmentNumber, amount) {
        return this.request('/pay/', {
            method: 'POST',
            body: JSON.stringify({
                student_id: studentId,
                installment_number: installmentNumber,
                amount,
            }),
        });
    }

    getInstallments(studentId = null) {
        const query = studentId ? `?student=${studentId}` : '';
        return this.request(`/installments/${query}`);
    }

    getReceipts(studentId = null) {
        const query = studentId ? `?student=${studentId}` : '';
        return this.request(`/receipts/${query}`);
    }

    // Results
    getResults(studentId = null) {
        const query = studentId ? `?student=${studentId}` : '';
        return this.request(`/results/${query}`);
    }

    createResult(studentId, totalScore) {
        return this.request('/results/', {
            method: 'POST',
            body: JSON.stringify({
                student: studentId,
                total_score: totalScore,
            }),
        });
    }

    updateResult(id, totalScore) {
        return this.request(`/results/${id}/`, {
            method: 'PATCH',
            body: JSON.stringify({ total_score: totalScore }),
        });
    }

    addSubjectResult(studentId, subjectName, score) {
        return this.request('/results/add_subject/', {
            method: 'POST',
            body: JSON.stringify({
                student_id: studentId,
                subject_name: subjectName,
                score,
            }),
        });
    }

    // Contact Messages (public)
    submitContactMessage(data) {
        return this.request('/contact-messages/', {
            method: 'POST',
            body: JSON.stringify(data),
        });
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
