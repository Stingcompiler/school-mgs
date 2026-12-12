import { useState } from 'react';
import SectionNav from '../../components/dashboard/SectionNav';
import { useAuth } from '../../context/AuthContext';
import { ExpensesTab } from './expenses/ExpensesTab';
import { EmployeesTab } from './expenses/EmployeesTab';
import { PayrollTab } from './expenses/PayrollTab';
import { SummaryTab } from './expenses/SummaryTab';
import { StagesTab } from './expenses/StagesTab';

const TABS = [
    { key: 'expenses', label: 'المصروفات', Component: ExpensesTab },
    { key: 'employees', label: 'الموظفون والسلف', Component: EmployeesTab },
    { key: 'payroll', label: 'الرواتب', Component: PayrollTab },
    { key: 'summary', label: 'الملخص المالي', Component: SummaryTab },
    { key: 'stages', label: 'حسب المرحلة', Component: StagesTab },
];

// Employees and payroll are the whole school's; staff limited to stages see their stages' money only.
const SCHOOL_WIDE_TABS = ['employees', 'payroll'];

function Expenses() {
    const { stageLimited } = useAuth();
    const tabs = stageLimited ? TABS.filter((t) => !SCHOOL_WIDE_TABS.includes(t.key)) : TABS;
    const [tab, setTab] = useState(() => sessionStorage.getItem('expensesTab') || 'expenses');
    const [toast, setToast] = useState(null);
    const notify = (type, message) => {
        setToast({ type, message });
        setTimeout(() => setToast(null), 4000);
    };
    const choose = (key) => {
        sessionStorage.setItem('expensesTab', key);
        setTab(key);
    };
    const current = tabs.find((t) => t.key === tab) || tabs[0];
    const Current = current.Component;

    return (
        <div className="space-y-6">
            {toast && <div className={`toast ${toast.type === 'success' ? 'toast-success' : 'toast-error'}`}>{toast.message}</div>}
            <div className="print:hidden">
                <h1 className="text-2xl font-bold text-gray-800">المصروفات والرواتب</h1>
            </div>
            <SectionNav label="قسم المصروفات والرواتب" tabs={tabs} value={current.key} onChange={choose} />
            <Current notify={notify} />
        </div>
    );
}

export default Expenses;
