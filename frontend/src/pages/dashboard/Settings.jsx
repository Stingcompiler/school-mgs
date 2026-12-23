import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../api';
import { errorText } from '../../lib/format';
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
    const navigate = useNavigate();
    // In the address, so a link can open one section and going back keeps it.
    const [params, setParams] = useSearchParams();
    const tab = tabs.find((t) => t.key === params.get('tab'))?.key || tabs[0].key;
    const [toast, setToast] = useState(null);

    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };

    /** The guide is on the first page; its owner may have hidden it. */
    const showGuide = async () => {
        try {
            await api.updateSetup({ hidden: false });
            navigate('/dashboard');
        } catch (err) {
            notify('error', errorText(err, 'تعذر فتح الدليل'));
        }
    };

    return (
        <div className="space-y-6">
            {toast && (
                <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-2xl font-bold text-gray-800">الإعدادات</h1>
                {isOwner && <button data-write type="button" onClick={showGuide} className="py-2 text-sm font-medium text-primary-700 underline">دليل إعداد المدرسة</button>}
            </div>
            <SectionNav label="قسم الإعدادات" tabs={tabs} value={tab} onChange={(key) => setParams({ tab: key }, { replace: true })} />
            {tab === 'years' && <YearsTab notify={notify} />}
            {tab === 'grades' && <GradesTab notify={notify} />}
            {tab === 'fees' && <FeesTab notify={notify} />}
            {tab === 'users' && <UsersTab notify={notify} />}
            {tab === 'portal' && <PortalTab notify={notify} />}
        </div>
    );
}

export default Settings;
