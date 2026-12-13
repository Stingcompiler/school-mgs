/** Helpers shared by the expenses tabs: date, button style, card, stage picker. */
import { useEffect, useState } from 'react';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { smallInputClass } from '../../../lib/format';

export const today = () => new Date().toISOString().slice(0, 10);

export const btn = 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium';

export function Card({ title, actions, children }) {
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            {(title || actions) && (
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    {title && <h2 className="font-bold text-gray-800">{title}</h2>}
                    {actions}
                </div>
            )}
            {children}
        </div>
    );
}

/** The stages an expense or employee can be put under (the account's own). */
export function useStageOptions() {
    const [stages, setStages] = useState([]);
    useEffect(() => { api.getStages().then((s) => setStages(s.filter((x) => x.is_active))).catch(() => {}); }, []);
    return stages;
}

/** A stage, or (for whole-school accounts) «عام للمدرسة». */
export function StageSelect({ value, onChange, stages, required, className = smallInputClass, ...rest }) {
    const { stageLimited } = useAuth();
    return (
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} required={required || stageLimited} className={className} {...rest}>
            {stageLimited ? <option value="">اختر</option> : <option value="">عام للمدرسة</option>}
            {stages.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
        </select>
    );
}
