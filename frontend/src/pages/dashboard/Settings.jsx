import { useState } from 'react';
import { CalendarDays, Layers, Receipt, UserCog, KeyRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { YearsTab, GradesTab } from './settings/YearsTab';
import { FeesTab } from './settings/FeesTab';
import { UsersTab } from './settings/UsersTab';
import { PortalTab } from './settings/PortalTab';

const TABS = [
    { key: 'years', label: 'الأعوام الدراسية', icon: CalendarDays },
    { key: 'grades', label: 'المراحل والصفوف', icon: Layers },
    { key: 'fees', label: 'خطط الرسوم', icon: Receipt },
    { key: 'users', label: 'المستخدمون', icon: UserCog },
    { key: 'portal', label: 'بوابة أولياء الأمور', icon: KeyRound },
];

// A stage manager sees the fee plans of their grades and the teachers' accounts.
const STAGE_MANAGER_TABS = ['fees', 'users'];

function Settings() {
    const { isOwner } = useAuth();
    const tabs = isOwner ? TABS : TABS.filter((t) => STAGE_MANAGER_TABS.includes(t.key));
    const [tab, setTab] = useState(tabs[0].key);
    const [toast, setToast] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };

    return (
        <div className="space-y-6">
            {toast && (
                <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>
            )}
            <div>
                <h1 className="text-2xl font-bold text-gray-800">الإعدادات</h1>
                <p className="text-gray-500">الأعوام والصفوف والرسوم وحسابات الموظفين</p>
            </div>
            <div className="flex flex-wrap gap-2">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        onClick={() => setTab(t.key)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${tab === t.key ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                    >
                        <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                ))}
            </div>
            {tab === 'years' && <YearsTab notify={notify} />}
            {tab === 'grades' && <GradesTab notify={notify} />}
            {tab === 'fees' && <FeesTab notify={notify} />}
            {tab === 'users' && <UsersTab notify={notify} />}
            {tab === 'portal' && <PortalTab notify={notify} />}
        </div>
    );
}

export default Settings;
