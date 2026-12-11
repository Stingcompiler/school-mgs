import { Building2 } from 'lucide-react';
import { OWNER_SCHOOL_KEY, STAGE_KEY } from '../../api';
import { useAuth } from '../../context/AuthContext';

/** For an owner who runs several schools: which one the dashboard works in. */
function SchoolSwitch() {
    const { user } = useAuth();
    const schools = user?.schools || [];
    if (schools.length < 2) return null;
    const choose = (id) => {
        localStorage.setItem(OWNER_SCHOOL_KEY, id);
        localStorage.removeItem(STAGE_KEY);  // stages belong to a school
        window.location.assign('/dashboard');
    };
    return (
        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-gray-200 text-sm text-gray-700">
            <Building2 className="w-4 h-4" aria-hidden="true" />
            <span className="sr-only">المدرسة</span>
            <select value={user.school?.id || ''} onChange={(e) => choose(e.target.value)} className="bg-transparent outline-none font-medium max-w-40 sm:max-w-48">
                {schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
        </label>
    );
}

export default SchoolSwitch;
