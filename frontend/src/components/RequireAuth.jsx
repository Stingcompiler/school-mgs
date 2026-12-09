import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

function RequireAuth({ children, roles, ownerOnly = false, schoolWide = false }) {
    const { isAuthenticated, loading, hasRole, isOwner, stageLimited } = useAuth();
    const location = useLocation();

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-500 border-t-transparent"></div>
            </div>
        );
    }

    if (!isAuthenticated) {
        return <Navigate to="/unauthorized" state={{ from: location }} replace />;
    }

    // Pages limited to some roles send the others back to the dashboard.
    if ((roles && !hasRole(...roles)) || (ownerOnly && !isOwner) || (schoolWide && stageLimited)) {
        return <Navigate to="/dashboard" replace />;
    }

    return children;
}

export default RequireAuth;
