"""
API for subjects, exams, score entry, the review workflow and report cards.
"""

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count
from rest_framework import mixins, serializers, status, views, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import exams as svc, exports
from .models import (
    AcademicYear, Enrollment, Exam, ExamSubject, GradeSubject, Score, Section, ScoreChange, Student,
    Subject, TeacherAssignment,
)
from .serializers import unique_in_school
from .services import validate_section
from .tenancy import current_school
from .permissions import ACADEMIC, ADMIN, ALL_ROLES, REGISTRAR, TEACHER, RolePermission, get_role

EXAM_STAFF = (ADMIN, ACADEMIC)
EXAM_READERS = (ADMIN, ACADEMIC, TEACHER)


def num(value):
    """Decimal marks without trailing zeros (100.00 -> '100', 7.50 -> '7.5')."""
    if value is None:
        return None
    text = f'{value:.2f}'.rstrip('0').rstrip('.')
    return text or '0'


# ----------------------------------------------------------- serializers

class SubjectSerializer(serializers.ModelSerializer):
    class Meta:
        model = Subject
        fields = ['id', 'name', 'order', 'is_active']

    def validate_name(self, value):
        return unique_in_school(self, Subject, 'name', value, 'توجد مادة بهذا الاسم.')


class GradeSubjectSerializer(serializers.ModelSerializer):
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    grade_name = serializers.CharField(source='grade_level.name', read_only=True)

    class Meta:
        model = GradeSubject
        fields = ['id', 'grade_level', 'grade_name', 'subject', 'subject_name', 'specialization',
                  'max_score', 'pass_score']
        validators = []  # unique_together reported in Arabic below

    def validate(self, attrs):
        grade = attrs.get('grade_level', getattr(self.instance, 'grade_level', None))
        subject = attrs.get('subject', getattr(self.instance, 'subject', None))
        spec = attrs.get('specialization', getattr(self.instance, 'specialization', ''))
        max_score = attrs.get('max_score', getattr(self.instance, 'max_score', None))
        pass_score = attrs.get('pass_score', getattr(self.instance, 'pass_score', None))
        if max_score is not None and pass_score is not None and pass_score > max_score:
            raise ValidationError({'pass_score': 'درجة النجاح لا تتجاوز الدرجة الكاملة.'})
        if spec and grade and not grade.has_specialization:
            raise ValidationError({'specialization': 'هذا الصف ليس فيه تخصصات.'})
        clash = GradeSubject.objects.filter(grade_level=grade, subject=subject, specialization=spec)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise ValidationError('هذه المادة مضافة لهذا الصف مسبقاً.')
        return attrs


class TeacherAssignmentSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    subject_name = serializers.CharField(source='subject.name', read_only=True)
    grade_name = serializers.CharField(source='grade_level.name', read_only=True)
    section_name = serializers.CharField(source='section.name', read_only=True, default='')

    class Meta:
        model = TeacherAssignment
        fields = ['id', 'user', 'user_name', 'grade_level', 'grade_name', 'section', 'section_name', 'subject',
                  'subject_name']
        validators = []

    def get_user_name(self, obj):
        return obj.user.get_full_name() or obj.user.username

    def validate(self, attrs):
        profile = getattr(attrs['user'], 'staff_profile', None)
        if get_role(attrs['user']) != TEACHER or profile is None or profile.school_id != current_school().pk:
            raise ValidationError({'user': 'اختر حساباً بصلاحية «معلم».'})
        section = validate_section(attrs['grade_level'], attrs.get('section'))
        given = TeacherAssignment.objects.filter(
            user=attrs['user'], grade_level=attrs['grade_level'], subject=attrs['subject'])
        if given.filter(section=section).exists():
            raise ValidationError('هذا التكليف موجود مسبقاً.')
        if section and given.filter(section__isnull=True).exists():
            raise ValidationError('المعلم مكلّف بهذه المادة في كل فصول الصف. ألغِ ذلك التكليف أولاً لتحدد فصولاً بعينها.')
        if section is None and given.exists():
            raise ValidationError('المعلم مكلّف بهذه المادة في فصول من هذا الصف. ألغِ تكليفات الفصول أولاً لتكلّفه بالصف كله.')
        if not GradeSubject.objects.filter(grade_level=attrs['grade_level'], subject=attrs['subject']).exists():
            raise ValidationError({'subject': 'هذه المادة ليست من مواد الصف؛ أضفها لمواد الصف أولاً.'})
        return attrs


class ExamSubjectSerializer(serializers.ModelSerializer):
    subject_name = serializers.CharField(source='subject.name', read_only=True)

    class Meta:
        model = ExamSubject
        fields = ['id', 'subject', 'subject_name', 'specialization', 'max_score', 'pass_score']
        read_only_fields = ['id', 'subject', 'specialization']

    def validate(self, attrs):
        es = self.instance
        if es.exam.status != Exam.STATUS_DRAFT:
            raise ValidationError('لا تُعدَّل درجات المادة إلا والامتحان في مرحلة الرصد.')
        max_score = attrs.get('max_score', es.max_score)
        pass_score = attrs.get('pass_score', es.pass_score)
        if pass_score > max_score:
            raise ValidationError({'pass_score': 'درجة النجاح لا تتجاوز الدرجة الكاملة.'})
        top = es.scores.filter(status=Score.PRESENT).order_by('-score').values_list('score', flat=True).first()
        if top is not None and max_score < top:
            raise ValidationError({'max_score': f'توجد درجة مرصودة ({num(top)}) أعلى من هذه الدرجة الكاملة.'})
        return attrs


class ExamSerializer(serializers.ModelSerializer):
    grade_name = serializers.CharField(source='grade_level.name', read_only=True)
    year_name = serializers.CharField(source='academic_year.name', read_only=True)
    kind_display = serializers.CharField(source='get_kind_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    subjects_count = serializers.IntegerField(read_only=True, default=None)

    class Meta:
        model = Exam
        fields = ['id', 'academic_year', 'year_name', 'grade_level', 'grade_name', 'name', 'kind',
                  'kind_display', 'exam_date', 'status', 'status_display', 'subjects_count',
                  'created_at']
        read_only_fields = ['id', 'status', 'created_at']
        validators = []

    def validate(self, attrs):
        if self.instance is not None:
            if self.instance.status != Exam.STATUS_DRAFT:
                raise ValidationError('لا يُعدَّل الامتحان إلا في مرحلة الرصد.')
            for field in ('academic_year', 'grade_level'):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise ValidationError({field: 'لا يمكن تغيير العام أو الصف بعد إنشاء الامتحان.'})
            name = attrs.get('name', self.instance.name)
            if Exam.objects.filter(
                academic_year=self.instance.academic_year, grade_level=self.instance.grade_level, name=name,
            ).exclude(pk=self.instance.pk).exists():
                raise ValidationError({'name': 'يوجد امتحان بهذا الاسم لهذا الصف في هذا العام.'})
        return attrs

    def create(self, validated_data):
        return svc.create_exam(user=self.context['request'].user, **validated_data)


# ----------------------------------------------------------- catalog views

class SubjectViewSet(viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, 'retrieve': ALL_ROLES, '*': EXAM_STAFF}
    owner_only = 'writes'
    serializer_class = SubjectSerializer

    def get_queryset(self):
        return Subject.objects.all()

    def destroy(self, request, *args, **kwargs):
        subject = self.get_object()
        if subject.grade_subjects.exists() or ExamSubject.objects.filter(subject=subject).exists():
            return Response(
                {'error': 'المادة مستخدمة في صفوف أو امتحانات؛ أوقفها بدلاً من حذفها.'},
                status=status.HTTP_409_CONFLICT,
            )
        return super().destroy(request, *args, **kwargs)


class GradeSubjectViewSet(viewsets.ModelViewSet):
    """Which subjects each grade studies. Changes never touch existing exams."""
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, 'retrieve': ALL_ROLES, '*': EXAM_STAFF}
    serializer_class = GradeSubjectSerializer

    def get_queryset(self):
        qs = GradeSubject.objects.select_related('subject', 'grade_level')
        grade = self.request.query_params.get('grade')
        if grade:
            qs = qs.filter(grade_level_id=grade)
        return qs


class TeacherAssignmentViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin,
                               viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': EXAM_READERS, 'mine': (TEACHER,), '*': EXAM_STAFF}
    serializer_class = TeacherAssignmentSerializer

    def get_queryset(self):
        qs = TeacherAssignment.objects.select_related('user', 'subject', 'grade_level', 'section').order_by(
            'user__username', 'grade_level__order', 'section__name', 'subject__order')
        if get_role(self.request.user) == TEACHER:
            qs = qs.filter(user=self.request.user)
        return qs

    @action(detail=False, methods=['get'])
    def mine(self, request):
        """
        The teacher's classes this year: each grade with the subjects they
        teach in it and its students (name and code only).
        """
        year = AcademicYear.get_current()
        rows = {}
        for a in TeacherAssignment.objects.filter(user=request.user).select_related(
                'grade_level__school_stage', 'subject', 'section').order_by(
                'grade_level__order', 'section__name', 'subject__order'):
            g = a.grade_level
            row = rows.setdefault((g.pk, a.section_id), {
                'grade': g.pk, 'section': a.section_id,
                'grade_name': f'{g.name} ({a.section.name})' if a.section else g.name,
                'stage_name': g.school_stage.name if g.school_stage_id else '', 'subjects': [], 'students': [], 'open_exams': [],
            })
            row['subjects'].append(a.subject.name)
            row.setdefault('_subjects', set()).add(a.subject_id)
        if year and rows:
            open_exams = {}
            for grade, subject, pk, name in ExamSubject.objects.filter(
                    exam__academic_year=year, exam__status=Exam.STATUS_DRAFT,
                    exam__grade_level__in={grade for grade, _ in rows},
            ).order_by('-exam__created_at', '-exam_id').values_list(
                    'exam__grade_level_id', 'subject_id', 'exam_id', 'exam__name'):
                open_exams.setdefault((grade, pk, name), set()).add(subject)
            enrollments = list(svc.taught_by(request.user, Enrollment.objects.filter(academic_year=year)).exclude(
                status__in=svc.EXCLUDED_STATUSES,
            ).select_related('student', 'grade_level', 'section').order_by('student__name'))
            for (grade, section), row in rows.items():
                # Only the exams that include a subject they teach in this class.
                row['open_exams'] = [{'id': pk, 'name': name} for (g, pk, name), subjects in open_exams.items()
                                     if g == grade and subjects & row['_subjects']]
                row['students'] = [{
                    'name': e.student.name, 'code': e.student.student_code,
                    'track': e.get_specialization_display() if e.grade_level.has_specialization else '',
                    'section': e.section.name if e.section and section is None else '',
                } for e in enrollments if e.grade_level_id == grade and section in (None, e.section_id)]
        for row in rows.values():
            del row['_subjects']
        return Response({'year': year.name if year else None, 'classes': list(rows.values())})

    @action(detail=False, methods=['get'])
    def teachers(self, request):
        """Active teacher accounts, for the assignment form."""
        users = get_user_model().objects.filter(
            is_active=True, staff_profile__role=TEACHER,
            staff_profile__school=current_school()).order_by('first_name', 'username')
        return Response([{'id': u.pk, 'name': u.get_full_name() or u.username} for u in users])


class ExamSubjectViewSet(mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Adjust the marks of one subject of a draft exam."""
    permission_classes = [RolePermission]
    role_map = {'*': EXAM_STAFF}
    serializer_class = ExamSubjectSerializer

    def get_queryset(self):
        return ExamSubject.objects.select_related('exam', 'subject')


# -------------------------------------------------------------- exams

class ExamViewSet(viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    role_map = {
        'list': EXAM_READERS, 'retrieve': EXAM_READERS, 'sheet': EXAM_READERS, 'scores': EXAM_READERS,
        'export': EXAM_READERS, 'export_sheet': EXAM_READERS,
        'transition': EXAM_STAFF, 'changes': EXAM_STAFF, 'sync_subjects': EXAM_STAFF,
        '*': EXAM_STAFF,
    }
    serializer_class = ExamSerializer

    def get_queryset(self):
        user = self.request.user
        qs = Exam.objects.select_related('academic_year', 'grade_level').annotate(
            subjects_count=Count('subjects', distinct=True))
        params = self.request.query_params
        if params.get('year'):
            qs = qs.filter(academic_year_id=params['year'])
        if params.get('grade'):
            qs = qs.filter(grade_level_id=params['grade'])
        if params.get('status'):
            qs = qs.filter(status=params['status'])
        if get_role(user) == TEACHER:
            grades = TeacherAssignment.objects.filter(user=user).values('grade_level')
            qs = qs.filter(grade_level__in=grades)
        return qs

    def destroy(self, request, *args, **kwargs):
        exam = self.get_object()
        if exam.status != Exam.STATUS_DRAFT or Score.objects.filter(exam_subject__exam=exam).exists():
            return Response(
                {'error': 'لا يُحذف إلا امتحان في مرحلة الرصد وليست فيه درجات.'},
                status=status.HTTP_409_CONFLICT,
            )
        with transaction.atomic():
            exam.events.all().delete()
            exam.subjects.all().delete()
            exam.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False)
    def export(self, request):
        """The filtered exams of one year as an Excel file, a sheet of marks each."""
        wanted = request.query_params.get('year', '')
        year = AcademicYear.objects.filter(pk=wanted).first() if wanted.isdecimal() else None
        if year is None:
            raise ValidationError({'year': 'اختر عاماً دراسياً.'})
        exam_list = list(self.get_queryset())
        if not exam_list:
            raise ValidationError({'error': 'لا توجد امتحانات بهذه التصفية. غيّر الصف أو الحالة.'})
        return exports.exam_marks(exam_list, f'نتائج {year.name}', self._teacher_scope())

    @action(detail=True, url_path='export')
    def export_sheet(self, request, pk=None):
        exam = self.get_object()
        section = request.query_params.get('section', '')  # one class, as filtered on the sheet
        one = Section.objects.filter(pk=section, grade_level=exam.grade_level).first() if section.isdecimal() else None
        name = f'{exam.name} {one or exam.grade_level.name} {exam.academic_year.name}'
        return exports.exam_marks([exam], name, self._teacher_scope(), section)

    def _teacher_scope(self):
        """For a teacher, what each exam shows them; None for staff, who see it all."""
        user = self.request.user
        return (lambda exam: svc.entry_scope(user, exam)) if get_role(user) == TEACHER else None

    @action(detail=True, methods=['get'])
    def sheet(self, request, pk=None):
        """
        The full grid: subjects, one row per student with cells, totals,
        percentage, outcome and rank, plus what is still missing and which
        subjects this user may edit. Teachers see only their subjects and
        no totals or ranks.
        """
        exam = self.get_object()
        role = get_role(request.user)
        subjects, rows = svc.compute_results(exam)
        editable = svc.entry_scope(request.user, exam)
        if role == TEACHER:
            subjects, rows = svc.within_scope(editable, subjects, rows)
        missing = svc.missing_summary(exam, editable if role == TEACHER else None)
        return Response({
            'exam': ExamSerializer(exam).data,
            'subjects': [{
                'id': s.pk, 'subject': s.subject_id, 'name': s.subject.name,
                'specialization': s.specialization, 'max_score': num(s.max_score),
                'pass_score': num(s.pass_score), 'editable': s.pk in editable,
            } for s in subjects],
            'rows': rows,
            'missing': missing,
            'can_edit': exam.status == Exam.STATUS_DRAFT and bool(editable),
            'events': [{
                'action': e.action, 'action_display': e.get_action_display(), 'reason': e.reason,
                'user': (e.user.get_full_name() or e.user.username) if e.user else None,
                'created_at': e.created_at,
            } for e in exam.events.select_related('user')[:30]],
        })

    @action(detail=True, methods=['post'])
    def scores(self, request, pk=None):
        exam = self.get_object()
        entries = request.data.get('scores')
        if not isinstance(entries, list) or not entries:
            raise ValidationError({'scores': 'لا توجد درجات للحفظ.'})
        changed = svc.save_scores(exam, entries, request.user)
        return Response({'saved': changed})

    @action(detail=True, methods=['post'])
    def transition(self, request, pk=None):
        exam = svc.transition(
            self.get_object(), request.data.get('action'), request.user, request.data.get('reason', ''),
        )
        return Response(ExamSerializer(exam).data)

    @action(detail=True, methods=['get'])
    def changes(self, request, pk=None):
        """Audit trail of corrected scores."""
        exam = self.get_object()
        status_labels = dict(Score.STATUSES)
        changes = ScoreChange.objects.filter(score__exam_subject__exam=exam).select_related(
            'score__enrollment__student', 'score__exam_subject__subject', 'changed_by')[:300]
        return Response([{
            'student_name': c.score.enrollment.student.name,
            'subject_name': c.score.exam_subject.subject.name,
            'old': num(c.old_score) if c.old_status == Score.PRESENT else status_labels.get(c.old_status),
            'new': num(c.new_score) if c.new_status == Score.PRESENT else status_labels.get(c.new_status),
            'reason': c.reason,
            'user': (c.changed_by.get_full_name() or c.changed_by.username) if c.changed_by else None,
            'changed_at': c.changed_at,
        } for c in changes])

    @action(detail=True, methods=['post'])
    def sync_subjects(self, request, pk=None):
        """Add subjects given to the grade after this draft exam was created."""
        exam = self.get_object()
        if exam.status != Exam.STATUS_DRAFT:
            raise ValidationError('متاح في مرحلة الرصد فقط.')
        existing = set(exam.subjects.values_list('subject_id', 'specialization'))
        added = 0
        for gs in GradeSubject.objects.filter(grade_level=exam.grade_level, subject__is_active=True):
            if (gs.subject_id, gs.specialization) not in existing:
                ExamSubject.objects.create(exam=exam, subject=gs.subject, specialization=gs.specialization,
                                           max_score=gs.max_score, pass_score=gs.pass_score)
                added += 1
        return Response({'added': added})


# --------------------------------------------------------- report card

class ReportCardView(views.APIView):
    """
    A student's published results for one year (current by default):
    each published exam with the subject marks, total, percentage,
    outcome and rank among the grade.
    """
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, REGISTRAR, ACADEMIC)}

    def get(self, request, student_id):
        try:
            student = Student.objects.get(pk=student_id)
        except Student.DoesNotExist:
            return Response({'error': 'الطالب غير موجود.'}, status=status.HTTP_404_NOT_FOUND)
        year_id = request.query_params.get('year')
        year = AcademicYear.objects.filter(pk=year_id).first() if year_id else AcademicYear.get_current()
        return Response(report_card(student, year))


def own_result(exam, enrollment):
    """
    The exam's subjects and this student's row, or None if they did not sit
    it. A student who left is no longer in the class list, and keeps their
    marks without a rank.
    """
    if enrollment.status not in svc.EXCLUDED_STATUSES:
        subjects, rows = svc.compute_results(exam)
        return subjects, next((r for r in rows if r['enrollment'] == enrollment.pk), None)
    subjects, (row,) = svc.compute_results(exam, [enrollment])
    row.update(rank=None, rank_of=None, section_rank=None, section_rank_of=None)
    return subjects, row if any(c.get('status') for c in row['cells']) else None


def report_card(student, year):
    """
    A student's published results for a year. Only published exams are
    included: used by the dashboard and by the parent portal.
    """
    enrollment = student.enrollments.filter(academic_year=year).select_related(
        'academic_year', 'grade_level', 'section').first() if year else None
    if enrollment is None:
        return {
            'student': {'id': student.pk, 'name': student.name, 'code': student.student_code},
            'year': year.name if year else None, 'grade': None, 'exams': [],
        }

    exam_list = Exam.objects.filter(
        academic_year=enrollment.academic_year, grade_level=enrollment.grade_level,
        status=Exam.STATUS_PUBLISHED,
    ).order_by('exam_date', 'created_at')
    result = []
    for exam in exam_list:
        subjects, row = own_result(exam, enrollment)
        if row is None:
            continue
        by_id = {s.pk: s for s in subjects}
        result.append({
            'id': exam.pk, 'name': exam.name, 'kind_display': exam.get_kind_display(),
            'exam_date': exam.exam_date,
            'subjects': [{
                'name': by_id[c['exam_subject']].subject.name,
                'max_score': num(by_id[c['exam_subject']].max_score),
                'pass_score': num(by_id[c['exam_subject']].pass_score),
                'status': c['status'], 'score': num_str(c['score']), 'passed': c['passed'],
            } for c in row['cells'] if c['applies']],
            'total': num_str(row['total']), 'max_total': num_str(row['max_total']),
            'percentage': row['percentage'], 'outcome': row['outcome'],
            'failed_subjects': row['failed_subjects'],
            # Out of the ranked students of the same track, not the whole grade.
            'rank': row['rank'], 'class_size': row['rank_of'],
            'section_rank': row['section_rank'], 'section_size': row['section_rank_of'],
        })
    return {
        'student': {'id': student.pk, 'name': student.name, 'code': student.student_code},
        'year': enrollment.academic_year.name,
        'grade': enrollment.class_name,
        'specialization': enrollment.get_specialization_display() if enrollment.grade_level.has_specialization else None,
        'exams': result,
    }


def num_str(value):
    if value is None:
        return None
    text = str(value)
    return text.rstrip('0').rstrip('.') if '.' in text else text
