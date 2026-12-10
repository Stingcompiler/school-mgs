import { useState } from 'react';
import { Receipt, Users, Banknote, BarChart3, Layers } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ExpensesTab } from './expenses/ExpensesTab';
import { EmployeesTab } from './expenses/EmployeesTab';
import { PayrollTab } from './expenses/PayrollTab';
import { SummaryTab } from './expenses/SummaryTab';
import { StagesTab } from './expenses/StagesTab';

const TABS = [
    { key: 'expenses', label: 'المصروفات', icon: Receipt, Component: ExpensesTab },
    { key: 'employees', label: 'الموظفون والسلف', icon: Users, Component: EmployeesTab },
    { key: 'payroll', label: 'الرواتب', icon: Banknote, Component: PayrollTab },
    { key: 'summary', label: 'الملخص المالي', icon: BarChart3, Component: SummaryTab },
    { key: 'stages', label: 'حسب المرحلة', icon: Layers, Component: StagesTab },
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
                <p className="text-gray-500">ما يخرج من الخزينة، والموظفون والسلف، وملخص الداخل والخارج</p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        onClick={() => choose(t.key)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-colors ${current.key === t.key ? 'bg-primary-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                    >
                        <t.icon className="w-4 h-4" /> {t.label}
                    </button>
                ))}
            </div>
            <Current notify={notify} />
        </div>
    );
}

export default Expenses;
