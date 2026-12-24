import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import api from '../../api';
import { ArrowRight, Save } from 'lucide-react';
import RestoredNote from '../../components/common/RestoredNote';
import useFormDraft from '../../components/common/useFormDraft';
import { ErrorBox } from '../../components/students/EnrollmentModals';
import { errorText, inputClass } from '../../lib/format';
import { SecondGuardianFields } from '../../components/students/SecondGuardian';
import JoinedOnField from '../../components/students/JoinedOnField';
import IdentityFields, { emptyIdentity, identityOf, identityPayload } from '../../components/students/IdentityFields';

const BLANK = {
    student_code: '',
    name: '',
    phone: '',
    address: '',
    parent_name: '',
    parent_phone: '',
    parent2_name: '',
    parent2_phone: '',
    grade_level: '',
    section: '',
    specialization: 'Gen',
    previous_school: '',
    joined_on: '',
    ...emptyIdentity,
};

function StudentForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const isEdit = !!id;
    const leaveTo = isEdit ? `/dashboard/students/${id}` : '/dashboard/students';

    const [formData, setFormData] = useState(BLANK);
    const [loaded, setLoaded] = useState(null); // on edit: the student as saved
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [existing, setExisting] = useState(null); // the same student, already in the school
    const [gradesFailed, setGradesFailed] = useState(false);
    const [grades, setGrades] = useState([]);
    const [currentYear, setCurrentYear] = useState(null);
    const [suggested, setSuggested] = useState('');
    // On edit: whether the student has an enrollment in the current year,
    // and whether payments already fix its grade.
    const [hasCurrentEnrollment, setHasCurrentEnrollment] = useState(!isEdit);
    const [gradeLocked, setGradeLocked] = useState(false);

    useEffect(() => {
        Promise.all([api.getGradeLevels(true), api.getAcademicYears()])
            .then(([g, years]) => {
                setGrades(g);
                setCurrentYear(years.find((y) => y.is_current) || null);
                // Chosen by the registrar, never assumed: the grade decides the fees.
                if (!isEdit && g.length === 1) {
                    setFormData((prev) => ({ ...prev, grade_level: g[0].id }));
                }
            })
            .catch(() => setGradesFailed(true));
        if (isEdit) {
            loadStudent();
        } else {
            // Without a suggestion the field stays empty, to be typed.
            api.getNextStudentCode().then(({ code }) => {
                setSuggested(code);
                setFormData((prev) => ({ ...prev, student_code: prev.student_code || code }));
            }).catch(() => {});
        }
    }, [id]);

    const start = useMemo(() => (isEdit ? loaded : { ...BLANK, student_code: suggested }), [isEdit, loaded, suggested]);
    const draft = useFormDraft(isEdit ? `student-${id}` : 'student-new', formData, setFormData, start);

    const selectedGrade = grades.find((g) => g.id === Number(formData.grade_level));

    const loadStudent = async () => {
        try {
            const data = await api.getStudent(id);
            const current = (data.enrollments || []).find((e) => e.id === data.current_enrollment);
            const saved = {
                student_code: data.student_code,
                name: data.name,
                phone: data.phone || '',
                address: data.address || '',
                parent_name: data.parent_name,
                parent_phone: data.parent_phone,
                parent2_name: data.parent2_name || '',
                parent2_phone: data.parent2_phone || '',
                grade_level: current?.grade_level || '',
                section: current?.section || '',
                specialization: current?.specialization || 'Gen',
                previous_school: data.previous_school || '',
                ...identityOf(data),
            };
            setFormData(saved);
            setLoaded(saved);
            setHasCurrentEnrollment(!!current);
            setGradeLocked(!!current && Number(current.totals.total_paid) > 0);
        } catch (error) {
            console.error('Failed to load student:', error);
            navigate('/dashboard/students');
        }
    };

    const handleChange = (e) => {
        const { name, value } = e.target;

        setFormData(prev => {
            const newData = {
                ...prev,
                [name]: name === 'grade_level' ? Number(value) || '' : value
            };

            if (name === 'grade_level') newData.section = '';
            // Grades without tracks are always "general"
            if (name === 'grade_level' && !grades.find((g) => g.id === Number(value))?.has_specialization) {
                newData.specialization = 'Gen';
            }

            return newData;
        });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setExisting(null);
        setLoading(true);

        const submitData = identityPayload(formData);

        // Grade, class and track belong to the yearly enrollment. Payments fix
        // the grade (its fees are paid), but not the class or the track.
        if (!hasCurrentEnrollment || gradeLocked) delete submitData.grade_level;
        else submitData.grade_level = Number(submitData.grade_level);
        if (!hasCurrentEnrollment || !selectedGrade) delete submitData.section;
        else submitData.section = Number(submitData.section) || null;
        if (!hasCurrentEnrollment) delete submitData.specialization;
        else if (!selectedGrade?.has_specialization) submitData.specialization = 'Gen';
        if (isEdit || !submitData.joined_on) delete submitData.joined_on;

        try {
            const student = isEdit ? await api.updateStudent(id, submitData) : await api.createStudent(submitData);
            draft.clear();
            // To the file, where the first payment, the papers and the portal code are.
            navigate(`/dashboard/students/${student.id}`, { replace: true, state: { saved: isEdit ? 'edited' : 'added' } });
        } catch (err) {
            setExisting(err.data?.existing_student?.[0] || null);
            const message = errorText(err, 'تعذر حفظ بيانات الطالب');
            setError(message);
            // Someone else may have used the suggested code meanwhile.
            if (suggested && formData.student_code === suggested) {
                const next = await api.getNextStudentCode().catch(() => null);
                if (next && next.code !== suggested) {
                    setSuggested(next.code);
                    setFormData((prev) => ({ ...prev, student_code: next.code }));
                    setError(`أُضيف طالب آخر بالكود ${suggested}، فوضعنا الكود ${next.code}. راجع البيانات واحفظ مرة أخرى.`);
                }
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="max-w-2xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex items-center gap-4">
                <Link
                    to={leaveTo}
                    aria-label={isEdit ? 'العودة إلى ملف الطالب' : 'العودة إلى قائمة الطلاب'}
                    className="p-2 rounded-lg hover:bg-gray-100 transition-colors"
                >
                    <ArrowRight className="w-5 h-5" />
                </Link>
                <div>
                    <h1 className="text-2xl font-bold text-gray-800">
                        {isEdit ? 'تعديل بيانات الطالب' : 'إضافة طالب جديد'}
                    </h1>
                    <p className="text-gray-600">
                        {isEdit ? 'تعديل بيانات الطالب الحالية' : 'إدخال بيانات طالب جديد'}
                    </p>
                </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-4 sm:p-6 space-y-6">
                <RestoredNote draft={draft} />
                <ErrorBox error={gradesFailed && 'تعذر تحميل الصفوف، فلا يمكن حفظ الطالب الآن. أعد تحميل الصفحة.'} />

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Student Code */}
                    <div>
                        <label htmlFor="student-1" className="block text-gray-700 font-medium mb-2">كود الطالب *</label>
                        <input id="student-1"
                            type="text"
                            name="student_code"
                            value={formData.student_code}
                            onChange={handleChange}
                            required
                            maxLength={20}
                            aria-describedby={suggested ? 'student-1-hint' : undefined}
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                        />
                        {suggested && <p id="student-1-hint" className="mt-1 text-sm text-gray-600">الكود التالي في مدرستك، ويمكنك تغييره.</p>}
                    </div>

                    {/* Name */}
                    <div>
                        <label htmlFor="student-2" className="block text-gray-700 font-medium mb-2">اسم الطالب *</label>
                        <input id="student-2"
                            type="text"
                            name="name"
                            value={formData.name}
                            onChange={handleChange}
                            required
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                            placeholder="الاسم رباعياً كما في الوثيقة"
                        />
                    </div>

                    {/* Phone */}
                    <div>
                        <label htmlFor="student-3" className="block text-gray-700 font-medium mb-2">هاتف الطالب</label>
                        <input id="student-3"
                            type="tel"
                            inputMode="tel"
                            dir="ltr"
                            autoComplete="off"
                            name="phone"
                            value={formData.phone}
                            onChange={handleChange}
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                            placeholder="اختياري"
                        />
                    </div>

                    {/* Parent Name */}
                    <div>
                        <label htmlFor="student-4" className="block text-gray-700 font-medium mb-2">اسم ولي الأمر *</label>
                        <input id="student-4"
                            type="text"
                            name="parent_name"
                            value={formData.parent_name}
                            onChange={handleChange}
                            required
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                        />
                    </div>

                    {/* Parent Phone */}
                    <div>
                        <label htmlFor="student-5" className="block text-gray-700 font-medium mb-2">هاتف ولي الأمر *</label>
                        <input id="student-5"
                            type="tel"
                            inputMode="tel"
                            dir="ltr"
                            autoComplete="off"
                            placeholder="0912345678"
                            name="parent_phone"
                            value={formData.parent_phone}
                            onChange={handleChange}
                            required
                            className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all"
                        />
                    </div>

                    {/* Grade (current-year enrollment) */}
                    <div>
                        <label htmlFor="student-grade" className="block text-gray-700 font-medium mb-2">
                            الصف الدراسي {currentYear ? `(${currentYear.name})` : ''} *
                        </label>
                        {hasCurrentEnrollment ? (
                            <>
                                <select
                                    id="student-grade"
                                    name="grade_level"
                                    value={formData.grade_level}
                                    onChange={handleChange}
                                    disabled={gradeLocked}
                                    required
                                    className={`w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all ${gradeLocked ? 'bg-gray-50 text-gray-600 cursor-not-allowed' : ''}`}
                                >
                                    <option value="">اختر الصف</option>
                                    {grades.map((g) => (
                                        <option key={g.id} value={g.id}>{g.name}</option>
                                    ))}
                                </select>
                                {gradeLocked && (
                                    <p className="text-xs text-gray-600 mt-1">لا يمكن تغيير الصف بعد تسجيل مدفوعات لهذا العام.</p>
                                )}
                                {!isEdit && !currentYear && (
                                    <p className="text-xs text-red-600 mt-1">لا يوجد عام دراسي حالي؛ أنشئه من الإعدادات.</p>
                                )}
                            </>
                        ) : (
                            <p className="text-sm text-gray-600 py-3">
                                الطالب غير مقيد في العام الحالي؛ يمكن قيده من صفحة الطالب.
                            </p>
                        )}
                    </div>

                    {hasCurrentEnrollment && selectedGrade?.sections.length > 0 && (
                        <div>
                            <label htmlFor="student-section" className="block text-gray-700 font-medium mb-2">الفصل</label>
                            <select id="student-section" name="section" value={formData.section} onChange={handleChange} className={inputClass}>
                                <option value="">بلا فصل</option>
                                {selectedGrade.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </div>
                    )}

                    {/* Specialization */}
                    <div>
                        <label htmlFor="student-spec" className="block text-gray-700 font-medium mb-2">
                            التخصص
                            {!selectedGrade?.has_specialization && <span className="text-xs text-gray-600 mr-2">(لا يوجد تخصص لهذا الصف)</span>}
                        </label>
                        <select
                            id="student-spec"
                            name="specialization"
                            value={formData.specialization}
                            onChange={handleChange}
                            disabled={!hasCurrentEnrollment || !selectedGrade?.has_specialization}
                            className={`w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all ${!selectedGrade?.has_specialization ? 'bg-gray-50 text-gray-600 cursor-not-allowed' : ''}`}
                        >
                            <option value="Gen">عام</option>
                            <option value="Sci">علمي</option>
                            <option value="Lit">أدبي</option>
                        </select>
                    </div>

                    {!isEdit && <JoinedOnField year={currentYear} value={formData.joined_on} onChange={(joined_on) => setFormData((prev) => ({ ...prev, joined_on }))} />}
                </div>

                <SecondGuardianFields values={formData} onChange={handleChange} />

                {/* Exam identity data: optional, so a child without papers can still be enrolled */}
                <fieldset className="border-t border-gray-100 pt-5">
                    <legend className="sr-only">بيانات الهوية</legend>
                    <h2 className="font-bold text-gray-800">بيانات الهوية</h2>
                    <p className="text-sm text-gray-600 mb-4">تلزم لتسجيل الطالب لامتحانات الشهادة. يمكنك حفظ الطالب الآن وإكمالها لاحقاً من صفحة «بيانات ناقصة».</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <IdentityFields idPrefix="student" values={formData} onChange={handleChange} />
                        <div>
                            <label htmlFor="student-previous" className="block text-gray-700 font-medium mb-2">المدرسة السابقة</label>
                            <input id="student-previous" type="text" name="previous_school" value={formData.previous_school}
                                onChange={handleChange} maxLength={200} className={inputClass} placeholder="اختياري" />
                        </div>
                    </div>
                </fieldset>

                {/* Address */}
                <div>
                    <label htmlFor="student-6" className="block text-gray-700 font-medium mb-2">العنوان</label>
                    <textarea id="student-6"
                        name="address"
                        value={formData.address}
                        onChange={handleChange}
                        rows={3}
                        className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 outline-none transition-all resize-none"
                        placeholder="اختياري"
                    />
                </div>

                {/* Submit */}
                <ErrorBox error={error && existing ? <>{error}{' '}<Link to={`/dashboard/students/${existing}`} onClick={draft.clear} className="font-bold underline">فتح ملفه</Link></> : error} />
                <div className="flex gap-4">
                    <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 inline-flex items-center justify-center gap-2 py-3.5 rounded-xl bg-primary-700 text-white font-bold hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                        {loading ? (
                            <span className="flex items-center gap-2">
                                <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                                جارٍ الحفظ…
                            </span>
                        ) : (
                            <>
                                <Save className="w-5 h-5" />
                                {isEdit ? 'حفظ التعديلات' : 'إضافة الطالب'}
                            </>
                        )}
                    </button>
                    <Link
                        to={leaveTo}
                        className="px-8 py-3.5 rounded-xl border border-gray-200 hover:bg-gray-50 transition-colors font-medium"
                    >
                        إلغاء
                    </Link>
                </div>
            </form>
        </div>
    );
}

export default StudentForm;
