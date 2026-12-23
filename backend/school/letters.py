"""
Letters the school issues for a student: the enrolment letter («خطاب قيد»)
and the transfer certificate («شهادة نقل»).

A letter keeps its own copy of everything it says, so printing it again
later gives the paper that was signed, whatever changed in the file since.
Issuing a transfer certificate for an enrolled student records the transfer;
voiding it puts the student back.

The wording is the school's own. No official form was found, so nothing here
claims to be one.
"""

from decimal import Decimal

from django.db import transaction
from django.db.models import Max
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import changes, exports
from .certificates import candidate_of
from .exam_views import own_result
from .finance_views import user_name
from .models import AcademicYear, Enrollment, Exam, School, Student, StudentLetter
from .permissions import ADMIN, REGISTRAR, RolePermission
from .section_views import _get
from .serializers import ReceiptSerializer, money
from .services import close_enrollment
from .tenancy import current_school, viewing_stages
from .verify import new_code

TRANSFER, ENROLMENT = StudentLetter.TRANSFER, StudentLetter.ENROLMENT


def _result(enrollment):
    """The year's published final exam, else its last published exam; None when there is none."""
    found = list(Exam.objects.filter(academic_year=enrollment.academic_year, grade_level=enrollment.grade_level,
                                     status=Exam.STATUS_PUBLISHED).order_by('exam_date', 'created_at'))
    found.sort(key=lambda exam: exam.kind == 'final')
    for exam in reversed(found):
        _, row = own_result(exam, enrollment)
        if row:
            return {'exam': exam.name, 'percentage': row['percentage'], 'outcome': row['outcome']}
    return None


def _years(student):
    """Every year the student spent in the school, oldest first."""
    return [{
        'year': e.academic_year.name, 'class_name': e.class_name, 'status': e.get_status_display(),
        'track': e.get_specialization_display() if e.grade_level.has_specialization else '',
        'result': _result(e),
    } for e in student.enrollments.select_related('academic_year', 'grade_level', 'section')
        .order_by('academic_year__start_date')]


def _content(kind, enrollment, with_fees):
    """What the paper says, as it stands now. Runs for the whole school: a file may span two stages."""
    student, school = enrollment.student, enrollment.student.school
    contact = ReceiptSerializer._school_contact(school)
    data = {
        'school': {'name': school.name, 'address': contact['address'], 'phone': contact['phone']},
        'student': {
            'name': student.name, 'code': student.student_code, 'gender': student.gender,
            'birth_date': student.birth_date and student.birth_date.isoformat(),
            'id_document': student.get_id_document_display(), 'id_number': student.id_number,
            'parent_name': student.parent_name, 'previous_school': student.previous_school,
        },
        'year': enrollment.academic_year.name, 'class_name': enrollment.class_name,
        'joined_on': enrollment.joined_on and enrollment.joined_on.isoformat(),
        'track': enrollment.get_specialization_display() if enrollment.grade_level.has_specialization else '',
    }
    if kind == TRANSFER:
        exam = candidate_of(enrollment)
        data['years'] = _years(student)
        data['certificate'] = exam and {
            **exam, 'registered_on': exam['registered_on'] and exam['registered_on'].isoformat()}
        if with_fees:
            data['remaining'] = money(sum((e.totals()['remaining'] for e in student.enrollments.all()), Decimal('0')))
    return data


@transaction.atomic
def issue(user, student, kind, addressed_to='', note='', left_on=None, with_fees=False):
    # Whoever issues at the same moment waits here, so numbers never repeat.
    School.objects.select_for_update().only('pk').get(pk=current_school().pk)
    seen = set(student.enrollments.values_list('pk', flat=True))
    with viewing_stages(None):
        enrollments = list(student.enrollments.select_related('academic_year', 'grade_level', 'section', 'student__school')
                           .order_by('-academic_year__start_date'))
        if kind == ENROLMENT:
            year = AcademicYear.get_current()
            enrollment = next((e for e in enrollments if e.academic_year == year
                               and e.status == Enrollment.STATUS_ACTIVE), None)
            if enrollment is None:
                raise ValidationError({'error': 'الطالب غير مقيد في العام الدراسي الحالي، فلا يصدر له خطاب قيد.'})
        else:
            enrollment = next(iter(enrollments), None)
            if enrollment is None:
                raise ValidationError({'error': 'لم يُقيَّد الطالب في أي عام، فلا تصدر له شهادة نقل.'})
        if enrollment.pk not in seen:
            raise ValidationError({'error': 'آخر قيد للطالب في مرحلة لا يراها حسابك. تصدرها إدارة تلك المرحلة أو المدير العام.'})
        closes = kind == TRANSFER and enrollment.status == Enrollment.STATUS_ACTIVE
        if kind == TRANSFER:
            earlier = StudentLetter.objects.filter(enrollment=enrollment, kind=TRANSFER, voided_at=None).first()
            if earlier:
                raise ValidationError({'error': f'صدرت للطالب شهادة النقل رقم {earlier.number}. اطبعها من جديد، أو ألغها قبل إصدار غيرها.'})
            if with_fees and len(seen) < len(enrollments):
                raise ValidationError({'with_fees': 'للطالب أعوام في مرحلة لا يراها حسابك. أصدر الشهادة دون الموقف المالي، أو يصدرها المدير العام.'})
            today = timezone.localdate()
            left_on = left_on or today
            # A student may also leave before a year they are already enrolled in begins.
            if left_on < enrollment.academic_year.start_date <= today:
                raise ValidationError({'left_on': 'آخر يوم في المدرسة قبل بداية العام الدراسي. راجع التاريخ.'})
        number = (StudentLetter.objects.aggregate(n=Max('number'))['n'] or 0) + 1
        if closes:
            to = f' إلى {addressed_to}' if addressed_to else ''
            close_enrollment(enrollment, Enrollment.STATUS_TRANSFERRED, notes=f'شهادة نقل رقم {number}{to}.', user=user)
            enrollment.refresh_from_db()
        return StudentLetter.objects.create(
            enrollment=enrollment, kind=kind, number=number, code=new_code(), addressed_to=addressed_to, note=note,
            left_on=left_on if kind == TRANSFER else None, closed_enrollment=closes,
            data=_content(kind, enrollment, with_fees), issued_by=user)


@transaction.atomic
def void(letter, user, reason):
    """The number stays on record as void. A transfer this letter recorded is taken back with it."""
    reason = str(reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'اذكر سبب الإلغاء.'})
    School.objects.select_for_update().only('pk').get(pk=letter.school_id)
    letter.refresh_from_db()
    if letter.voided_at:
        raise ValidationError({'error': 'أُلغيت من قبل. حدّث الصفحة.'})
    if letter.closed_enrollment:
        enrollment = Enrollment._base_manager.select_for_update().get(pk=letter.enrollment_id)
        if enrollment.status == Enrollment.STATUS_TRANSFERRED:
            enrollment.status = Enrollment.STATUS_ACTIVE
            enrollment.notes = f'{enrollment.notes}\nأُلغيت شهادة النقل رقم {letter.number} وعاد القيد.'.strip()
            enrollment.save(update_fields=['status', 'notes', 'updated_at'])
    letter.voided_at, letter.voided_by, letter.void_reason = timezone.now(), user, reason[:300]
    letter.save(update_fields=['voided_at', 'voided_by', 'void_reason'])
    return letter


# ------------------------------------------------------------------- API

class LetterSerializer(serializers.ModelSerializer):
    """The register's line; `full` adds what the paper says."""
    student = serializers.IntegerField(source='enrollment.student_id')
    student_name = serializers.CharField(source='data.student.name')
    class_name = serializers.CharField(source='data.class_name')
    year = serializers.CharField(source='data.year')
    kind_display = serializers.CharField(source='get_kind_display')
    issued_by = serializers.SerializerMethodField()
    voided_by = serializers.SerializerMethodField()

    class Meta:
        model = StudentLetter
        fields = ['id', 'number', 'kind', 'kind_display', 'student', 'student_name', 'class_name', 'year',
                  'addressed_to', 'note', 'left_on', 'closed_enrollment', 'issued_at', 'issued_by',
                  'voided_at', 'voided_by', 'void_reason']
        read_only_fields = fields

    def get_issued_by(self, obj):
        return user_name(obj.issued_by)

    def get_voided_by(self, obj):
        return user_name(obj.voided_by)

    def to_representation(self, obj):
        row = super().to_representation(obj)
        if self.context.get('full'):
            page = getattr(obj.school, 'page', None)
            row.update(data=obj.data, code=obj.code, logo=page.logo.url if page and page.logo else '')
        return row


class LetterInput(serializers.Serializer):
    student = serializers.PrimaryKeyRelatedField(queryset=Student.objects)
    kind = serializers.ChoiceField(choices=StudentLetter.KINDS)
    addressed_to = serializers.CharField(max_length=200, required=False, allow_blank=True, default='')
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')
    left_on = serializers.DateField(required=False, allow_null=True, default=None)
    with_fees = serializers.BooleanField(required=False, default=False)

    def validate_left_on(self, value):
        if value and value > timezone.localdate():
            raise ValidationError('آخر يوم في المدرسة لا يكون في المستقبل.')
        return value


class LetterViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'void': (ADMIN,), '*': (ADMIN, REGISTRAR)}  # they carry identity numbers

    def get_queryset(self):
        return StudentLetter.objects.select_related('enrollment', 'issued_by', 'voided_by').order_by('-number')

    def _year(self, request):
        return _get(AcademicYear, request.query_params['year'], 'اختر العام الدراسي.') \
            if request.query_params.get('year') else AcademicYear.get_current()

    def list(self, request):
        """One student's letters (?student=), or every letter of a year (the current one by default)."""
        letters = self.get_queryset()
        if request.query_params.get('student'):
            letters = letters.filter(enrollment__student=_get(Student, request.query_params['student'], 'الطالب غير موجود.'))
        else:
            letters = letters.filter(enrollment__academic_year=self._year(request))
        return Response(LetterSerializer(letters, many=True).data)

    def retrieve(self, request, pk=None):
        letter = _get(StudentLetter, pk, 'هذه الورقة غير موجودة.')
        return Response(LetterSerializer(letter, context={'full': True}).data)

    def create(self, request):
        data = LetterInput(data=request.data)
        data.is_valid(raise_exception=True)
        with changes.recorded('letter', request.user, [data.validated_data['student'].pk]):
            letter = issue(request.user, **data.validated_data)
        return Response(LetterSerializer(letter).data, status=201)

    @action(detail=True, methods=['post'])
    def void(self, request, pk=None):
        letter = _get(StudentLetter, pk, 'هذه الورقة غير موجودة.')
        with changes.recorded('letter_void', request.user, [letter.enrollment.student_id]):
            letter = void(letter, request.user, request.data.get('reason'))
        return Response(LetterSerializer(letter, context={'full': True}).data)

    @action(detail=False)
    def export(self, request):
        """The year's transferred students, with or without a certificate, and every letter issued."""
        year = self._year(request)
        if year is None:
            raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
        letters = list(self.get_queryset().filter(enrollment__academic_year=year))
        papers = {x.enrollment_id: x for x in letters if x.kind == TRANSFER and not x.voided_at}
        gone = Enrollment.objects.filter(academic_year=year, status=Enrollment.STATUS_TRANSFERRED).select_related(
            'student', 'grade_level', 'section').order_by('grade_level__order', 'student__name')
        return exports.letters([(e, papers.get(e.pk)) for e in gone], letters, year)
