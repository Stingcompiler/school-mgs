/** The weekly timetable: each class's week, absent teachers and their substitutes, and each teacher's load. */
import { useSearchParams } from 'react-router-dom';
import SectionNav from '../../components/dashboard/SectionNav';
import { useAuth } from '../../context/AuthContext';
import AbsentTeachers from './timetable/AbsentTeachers';
import ClassWeeks from './timetable/ClassWeeks';
import MyWeek from './timetable/MyWeek';
import TeacherLoads from './timetable/TeacherLoads';

const TABS = [{ key: 'classes', label: 'جدول الفصول' }, { key: 'absent', label: 'غياب المعلمين والبدلاء' }, { key: 'teachers', label: 'حصص المعلمين' }];

export default function Timetable() {
    const { hasRole, readOnly } = useAuth();
    const [params, setParams] = useSearchParams();
    const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'classes';
    const isTeacher = hasRole('teacher');
    const canEdit = hasRole('admin', 'academic') && !readOnly;
    return (
        <div className="space-y-6">
            <h1 className="text-2xl font-bold text-gray-800 print:hidden">{isTeacher ? 'جدولي' : 'جدول الحصص'}</h1>
            {isTeacher ? <MyWeek /> : (
                <>
                    <SectionNav label="أقسام جدول الحصص" tabs={TABS} value={tab} onChange={(key) => setParams({ tab: key }, { replace: true })} />
                    {tab === 'classes' && <ClassWeeks canEdit={canEdit} />}
                    {tab === 'absent' && <AbsentTeachers canEdit={canEdit} />}
                    {tab === 'teachers' && <TeacherLoads />}
                </>
            )}
        </div>
    );
}
