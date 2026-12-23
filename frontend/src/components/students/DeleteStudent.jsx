/** Remove a student entered by mistake: at the end of the file, away from the daily buttons. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import ConfirmDialog from '../common/ConfirmDialog';
import { errorText } from '../../lib/format';

export default function DeleteStudent({ student }) {
    const navigate = useNavigate();
    const [asking, setAsking] = useState(false);
    const [error, setError] = useState('');

    const remove = async () => {
        setError('');
        try {
            await api.deleteStudent(student.id);
            navigate('/dashboard/students', { replace: true });
        } catch (err) {
            setAsking(false);
            setError(errorText(err, 'تعذر حذف الطالب'));
        }
    };

    return (
        <section className="border-t border-gray-200 pt-4 text-sm text-gray-600 print:hidden">
            <p>سُجّل هذا الطالب بالخطأ؟ يمكن حذفه ما دام بلا مدفوعات أو درجات.</p>
            <button data-write type="button" onClick={() => setAsking(true)} className="py-2 font-bold text-red-700 underline">حذف الطالب</button>
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <ConfirmDialog
                isOpen={asking}
                onClose={() => setAsking(false)}
                onConfirm={remove}
                isDestructive
                confirmLabel="حذف الطالب"
                title={`حذف ${student.name}؟`}
                message="يُحذف فقط الطالب المسجل بالخطأ (بلا مدفوعات أو درجات). لا يمكن التراجع عن هذا الإجراء."
            />
        </section>
    );
}
