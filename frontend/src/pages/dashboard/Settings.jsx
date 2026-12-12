import { useState } from 'react';
import SectionNav from '../../components/dashboard/SectionNav';
import { useAuth } from '../../context/AuthContext';
import { YearsTab, GradesTab } from './settings/YearsTab';
import { FeesTab } from './settings/FeesTab';
import { UsersTab } from './settings/UsersTab';
import { PortalTab } from './settings/PortalTab';

const TABS = [
    { key: 'years', label: 'الأعوام الدراسية' },
    { key: 'grades', label: 'المراحل والصفوف' },
    { key: 'fees', label: 'خطط الرسوم' },
    { key: 'users', label: 'المستخدمون' },
    { key: 'portal', label: 'بوابة أولياء الأمور' },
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
            </div>
            <SectionNav label="قسم الإعدادات" tabs={tabs} value={tab} onChange={setTab} />
            {tab === 'years' && <YearsTab notify={notify} />}
            {tab === 'grades' && <GradesTab notify={notify} />}
            {tab === 'fees' && <FeesTab notify={notify} />}
            {tab === 'users' && <UsersTab notify={notify} />}
            {tab === 'portal' && <PortalTab notify={notify} />}
        </div>
    );
}

export default Settings;
