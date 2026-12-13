import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import LoadError from './common/LoadError';

function RequireAuth({ children, roles, ownerOnly = false, schoolWide = false }) {
    const { isAuthenticated, loading, authError, retryAuth, hasRole, isOwner, stageLimited } = useAuth();
    const location = useLocation();

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    // No connection or a server fault: the session may be fine, so offer a
    // retry instead of the sign-in page.
    if (authError) {
        return <div className="min-h-screen p-4"><LoadError message={authError} onRetry={retryAuth} /></div>;
    }

    if (!isAuthenticated) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    // Pages limited to some roles send the others back to the dashboard.
    if ((roles && !hasRole(...roles)) || (ownerOnly && !isOwner) || (schoolWide && stageLimited)) {
        return <Navigate to="/dashboard" replace />;
    }

    return children;
}

export default RequireAuth;
