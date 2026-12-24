import { createContext, useContext, useState, useEffect, useRef } from 'react';
import api, { OWNER_SCHOOL_KEY, SCHOOL_KEY, STAGE_KEY, isSignedOut } from '../api';
import { errorText } from '../lib/format';
import { dropDrafts } from '../lib/formDrafts';
import { forgetData, startOffline } from '../lib/offline';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [sessionExpired, setSessionExpired] = useState(false);
    // Whose session ran out, and the school they were in: signing in again
    // brings them back to the same page. Anyone else starts at the beginning.
    const expired = useRef(null);
    const present = useRef(null);
    present.current = user;
    // "Who am I" failed for a reason other than being signed out (no
    // connection, server down): the guard offers a retry, not the sign-in page.
    const [authError, setAuthError] = useState('');

    useEffect(() => {
        api.onSessionExpired = () => {
            if (!present.current) return;  // already on the sign-in page: a late answer changes nothing
            // The server refused the session (not just unreachable): drop the
            // saved copy so the next person at a shared computer cannot read
            // it offline.
            forgetData();
            setSessionExpired(true);
        };
        checkAuth();
    }, []);

    // Entries saved offline are sent for the account that made them.
    useEffect(() => {
        if (user?.id) startOffline(api, user.id);
    }, [user?.id]);

    useEffect(() => {
        if (sessionExpired) {
            const timer = setTimeout(leaveExpired, 5000);
            return () => clearTimeout(timer);
        }
    }, [sessionExpired]);

    // Without a user the guard (RequireAuth) opens the sign-in page and hands it this page's address.
    const leaveExpired = () => {
        expired.current = user && { id: user.id, school: localStorage.getItem(OWNER_SCHOOL_KEY), stage: localStorage.getItem(STAGE_KEY) };
        setSessionExpired(false);
        setUser(null);
    };

    // Returns whether this is the person whose session ran out here.
    const signedIn = (next) => {
        const before = expired.current;
        expired.current = null;
        const same = Boolean(before) && before.id === next.id;
        if (same && before.school) localStorage.setItem(OWNER_SCHOOL_KEY, before.school);
        if (same && before.stage) localStorage.setItem(STAGE_KEY, before.stage);
        dropDrafts(next.id);
        setUser(next);
        return same || !before;
    };

    const checkAuth = async () => {
        setLoading(true);
        setAuthError('');
        try {
            // Left over from when the operator could switch into schools.
            localStorage.removeItem(SCHOOL_KEY);
            setUser(await api.getMe());
        } catch (err) {
            setUser(null);
            if (!isSignedOut(err)) setAuthError(errorText(err, 'تعذر الوصول إلى الخادم. تحقق من الاتصال ثم أعد المحاولة.'));
        } finally {
            setLoading(false);
        }
    };

    // With two-step sign-in the first call answers { otp_required, ticket }
    // and the user is signed in only after loginOtp.
    const login = async (username, password) => {
        await forgetData();  // the previous account's saved copy
        localStorage.removeItem(STAGE_KEY);  // a new sign-in starts on all its stages, in its first school
        localStorage.removeItem(OWNER_SCHOOL_KEY);
        const response = await api.login(username, password);
        return response.user ? { ...response, back: signedIn(response.user) } : response;
    };

    const loginOtp = async (ticket, code) => {
        localStorage.removeItem(STAGE_KEY);  // a new sign-in starts on all its stages, in its first school
        localStorage.removeItem(OWNER_SCHOOL_KEY);
        const response = await api.loginOtp(ticket, code);
        return { ...response, back: signedIn(response.user) };
    };

    // After setting up two-step sign-in the server issues fresh cookies.
    const refreshUser = (nextUser) => setUser(nextUser);

    const logout = async () => {
        await api.logout().catch(() => null);
        await forgetData();
        dropDrafts();
        localStorage.removeItem(SCHOOL_KEY);
        localStorage.removeItem(STAGE_KEY);
        localStorage.removeItem(OWNER_SCHOOL_KEY);
        setUser(null);
    };

    // Hides what the user's role cannot do. The server enforces the same
    // rules; this only keeps the screens tidy.
    // A stage manager works as the owner inside their stages, so 'admin'
    // matches them too; owner-only and school-wide screens check isOwner /
    // stageLimited as well.
    const hasRole = (...roles) => !!user
        && (roles.includes(user.role) || (user.role === 'stage_manager' && roles.includes('admin')));

    const value = {
        user,
        loading,
        authError,
        retryAuth: checkAuth,
        login,
        loginOtp,
        refreshUser,
        logout,
        hasRole,
        isOwner: user?.role === 'admin',
        stageLimited: Array.isArray(user?.stages),
        isPlatformAdmin: !!user?.is_platform_admin,
        schoolName: user?.school?.name || '',
        isAuthenticated: !!user,
        // Expired subscription: the school can read and print, not change.
        readOnly: user?.subscription?.status === 'expired',
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
            {sessionExpired && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-in">
                    <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-lg p-8 max-w-sm w-full mx-4 text-center dialog-in">
                        <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                            <svg className="w-8 h-8 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                        </div>
                        <h3 className="text-xl font-bold text-gray-900 mb-2">انتهت الجلسة</h3>
                        <p className="text-gray-600 mb-6">
                            انتهت صلاحية الجلسة. ستنتقل إلى صفحة تسجيل الدخول خلال 5 ثوانٍ…
                        </p>
                        <button type="button" onClick={leaveExpired} className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary-700 text-white font-bold hover:bg-primary-800">
                            تسجيل الدخول الآن
                        </button>
                    </div>
                </div>
            )}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}

export default AuthContext;
