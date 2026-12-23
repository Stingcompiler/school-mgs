"""
Daily attendance: a register per class and day, taken by a teacher of the
class or the office, then the day's absent students with their guardians'
phones, so that someone calls and writes down the reason.

A student without a record that day was not registered; that is never shown
as "present".
"""

import datetime
from collections import defaultdict

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import exports
from .exams import EXCLUDED_STATUSES, taught_by
from .models import AcademicYear, Attendance, Enrollment, GradeLevel
from .permissions import ACADEMIC, ADMIN, REGISTRAR, TEACHER, RolePermission, get_role
from .section_views import _get

OFFICE = (ADMIN, REGISTRAR, ACADEMIC)
AWAY = (Attendance.ABSENT, Attendance.EXCUSED)
TEACHER_DAYS = 7  # how far back a teacher may still record; the office may correct any day of the year
COUNTS = {
    'recorded': Count('id'),
    **{status: Count('id', filter=Q(status=status)) for status, _ in Attendance.STATUSES},
}


def _date(value, default=None):
    if not value:
        return default or timezone.localdate()
    return serializers.DateField(error_messages={'invalid': 'التاريخ غير صالح.'}).run_validation(value)


def _year_of(date):
    """The current year, once `date` is known to be one of its days so far."""
    year = AcademicYear.get_current()
    if year is None:
        raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
    if date > timezone.localdate():
        raise ValidationError({'error': 'لا يُسجَّل الحضور ليوم لم يأتِ بعد.'})
    if date < year.start_date:
        raise ValidationError({'error': f'يبدأ العام الدراسي {year.name} في {year.start_date}. اختر يوماً بعده، أو صحّح تاريخه من الإعدادات.'})
    return year


def _enrollments(user, year):
    """The students whose attendance `user` handles: a teacher's classes, or all (of their stages)."""
    enrollments = Enrollment.objects.filter(academic_year=year).exclude(status__in=EXCLUDED_STATUSES)
    return taught_by(user, enrollments) if get_role(user) == TEACHER else enrollments


def classes(user, year, date):
    """Every class with its number of students and what is recorded for the day."""
    enrollments = _enrollments(user, year)
    recorded = defaultdict(dict)
    for grade, section, status, n in Attendance.objects.filter(
            date=date, enrollment__in=enrollments).values_list(
            'enrollment__grade_level', 'enrollment__section', 'status').annotate(n=Count('id')):
        recorded[grade, section][status] = n
    rows = enrollments.values_list(
        'grade_level', 'section', 'grade_level__name', 'section__name').annotate(
        n=Count('id')).order_by('grade_level__order', 'grade_level__name', 'section__name')
    return [{
        'grade': grade, 'section': section, 'grade_name': grade_name, 'section_name': section_name or '',
        'students': n, 'recorded': sum(recorded[grade, section].values()),
        **{status: recorded[grade, section].get(status, 0) for status in (*AWAY, Attendance.LATE)},
    } for grade, section, grade_name, section_name, n in rows]


def absent(user, year, date):
    """The day's absent students, longest absence first, with who to call and what came of it."""
    records = list(Attendance.objects.filter(
        date=date, status__in=AWAY, enrollment__in=_enrollments(user, year)).select_related(
        'enrollment__student', 'enrollment__grade_level', 'enrollment__section', 'contacted_by'))
    history = defaultdict(list)
    for enrollment, status in Attendance.objects.filter(
            enrollment__in=[r.enrollment_id for r in records], date__lte=date).order_by('-date').values_list(
            'enrollment', 'status'):
        history[enrollment].append(status in AWAY)
    rows = []
    for r in records:
        days, student = history[r.enrollment_id], r.enrollment.student
        rows.append({
            'id': r.pk, 'student': student.pk, 'name': student.name, 'code': student.student_code,
            'class_name': r.enrollment.class_name, 'parent_name': student.parent_name,
            'parent_phone': student.parent_phone, 'parent2_name': student.parent2_name,
            'parent2_phone': student.parent2_phone, 'status': r.status,
            # Recorded days in a row up to this one, and all absences of the year so far.
            'in_a_row': days.index(False) if False in days else len(days), 'total': sum(days),
            'contact': r.contact, 'note': r.note, 'contacted_at': r.contacted_at,
            'contacted_by': r.contacted_by and (r.contacted_by.get_full_name() or r.contacted_by.username),
        })
    return sorted(rows, key=lambda r: (-r['in_a_row'], r['class_name'], r['name']))


def summary_of(enrollment):
    """One student's year so far, or None when nothing is recorded (their page and the parent portal)."""
    records = Attendance.objects.filter(enrollment=enrollment)
    counts = records.aggregate(**COUNTS)
    if not counts['recorded']:
        return None
    today = records.filter(date=timezone.localdate()).first()
    return {
        **counts, 'today': today and today.status,
        'last': list(records.exclude(status=Attendance.PRESENT).order_by('-date').values('date', 'status')[:10]),
    }


class RowSerializer(serializers.Serializer):
    """`status` null removes the record; `was` is the status the device showed before the change."""
    enrollment = serializers.IntegerField()
    status = serializers.ChoiceField(Attendance.STATUSES, allow_null=True)
    was = serializers.ChoiceField(Attendance.STATUSES, allow_null=True, required=False)


class FollowUpSerializer(serializers.ModelSerializer):
    status = serializers.ChoiceField([s for s in Attendance.STATUSES if s[0] in AWAY], required=False)

    class Meta:
        model = Attendance
        fields = ['contact', 'note', 'status']


@transaction.atomic
def save(user, date, rows):
    """
    Record a day for some students. Where a colleague recorded something
    else since the device last looked (`was`), theirs stays and the name is
    returned in `kept`: a register sent late, after hours without a
    connection, never undoes what the office wrote meanwhile.
    """
    year = _year_of(date)
    if get_role(user) == TEACHER and (timezone.localdate() - date).days > TEACHER_DAYS:
        raise ValidationError({'error': f'مضى على هذا اليوم أكثر من {TEACHER_DAYS} أيام. اطلب من الإدارة تعديله.'})
    ids = [r['enrollment'] for r in rows]
    if len(set(ids)) != len(ids):
        raise ValidationError({'error': 'الطالب نفسه مكرر في الكشف.'})
    found = {e.pk: e for e in _enrollments(user, year).filter(pk__in=ids).select_related('student')}
    if not found:
        raise ValidationError({'error': 'هؤلاء الطلاب ليسوا في صفوفك. حدّث الصفحة ثم سجّل من جديد.'})
    # Two people saving the same class wait for each other.
    list(GradeLevel.objects.select_for_update().filter(
        pk__in={e.grade_level_id for e in found.values()}).order_by('pk'))
    existing = {a.enrollment_id: a for a in Attendance.objects.filter(date=date, enrollment__in=list(found))}
    new, changed, removed, kept = [], [], [], []
    now = timezone.now()
    for row in rows:
        enrollment = found.get(row['enrollment'])
        if enrollment is None:
            continue
        record = existing.get(enrollment.pk)
        current = record.status if record else None
        if current == row['status']:
            continue
        if 'was' in row and row['was'] != current:
            kept.append(enrollment.student.name)
        elif row['status'] is None:
            removed.append(record.pk)
        elif record is None:
            new.append(Attendance(enrollment=enrollment, date=date, status=row['status'],
                                  recorded_by=user, recorded_at=now))
        else:
            record.status, record.recorded_by, record.recorded_at = row['status'], user, now
            changed.append(record)
    Attendance.objects.bulk_create(new)
    Attendance.objects.bulk_update(changed, ['status', 'recorded_by', 'recorded_at'])
    Attendance.objects.filter(pk__in=removed).delete()
    # Students who left the class since the device last looked are not recorded.
    return {'saved': len(found) - len(kept), 'kept': kept, 'left_out': len(rows) - len(found)}


class AttendanceViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': (*OFFICE, TEACHER), 'sheet': (*OFFICE, TEACHER), 'save': (*OFFICE, TEACHER), '*': OFFICE}

    def list(self, request):
        date = _date(request.query_params.get('date'))
        year = _year_of(date)
        return Response({
            'date': date, 'year': year.name, 'year_start': year.start_date, 'classes': classes(request.user, year, date),
            # Guardians' phones are for the office.
            'absent': None if get_role(request.user) == TEACHER else absent(request.user, year, date),
        })

    @action(detail=False)
    def sheet(self, request):
        """One class on one day: `section` is its id, or empty for the grade's students without a class."""
        params = request.query_params
        date = _date(params.get('date'))
        year = _year_of(date)
        grade = _get(GradeLevel, params.get('grade'), 'اختر الصف.')
        section = params.get('section') or None
        if section and not section.isdecimal():
            raise ValidationError({'error': 'اختر الفصل.'})
        students = list(_enrollments(request.user, year).filter(grade_level=grade, section=section).select_related(
            'student', 'section', 'grade_level').order_by('student__name', 'pk'))
        if not students:
            raise ValidationError({'error': 'لا يوجد طلاب في هذا الفصل ضمن صفوفك.'})
        records = {a.enrollment_id: a for a in Attendance.objects.filter(
            date=date, enrollment__in=students).select_related('recorded_by')}
        last = max(records.values(), key=lambda a: a.recorded_at, default=None)
        return Response({
            'date': date, 'class_name': students[0].class_name,
            'can_edit': get_role(request.user) != TEACHER or (timezone.localdate() - date).days <= TEACHER_DAYS,
            'recorded_at': last and last.recorded_at,
            'recorded_by': last and (last.recorded_by.get_full_name() or last.recorded_by.username),
            'students': [{
                'enrollment': e.pk, 'name': e.student.name, 'code': e.student.student_code,
                'status': records[e.pk].status if e.pk in records else None,
            } for e in students],
        })

    @action(detail=False, methods=['post'])
    def save(self, request):
        """{date, students: [{enrollment, status, was?}]}"""
        rows = RowSerializer(data=request.data.get('students'), many=True, allow_empty=False)
        rows.is_valid(raise_exception=True)
        if not request.data.get('date'):
            raise ValidationError({'error': 'اختر اليوم.'})
        return Response(save(request.user, _date(request.data['date']), rows.validated_data))

    @action(detail=True, methods=['post'])
    def follow_up(self, request, pk=None):
        """What came of calling the family: {contact, note, status?}."""
        record = _get(Attendance, pk, 'لم يعد هذا الغياب مسجلاً. حدّث الصفحة.')
        if record.status not in AWAY:
            raise ValidationError({'error': 'لم يعد الطالب مسجلاً غائباً في هذا اليوم. حدّث الصفحة.'})
        serializer = FollowUpSerializer(record, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        contacted = serializer.validated_data.get('contact', record.contact)
        serializer.save(contacted_by=request.user if contacted else None,
                        contacted_at=timezone.now() if contacted else None)
        return Response(serializer.data)

    @action(detail=False)
    def export(self, request):
        """A period's totals per student, and each absence with its reason."""
        params = request.query_params
        end = _date(params.get('to'))
        year = AcademicYear.get_current()
        start = _date(params.get('from'), default=year.start_date if year else end - datetime.timedelta(days=30))
        if start > end:
            raise ValidationError({'error': 'تاريخ البداية بعد تاريخ النهاية.'})
        records = Attendance.objects.filter(date__range=(start, end))
        totals = {row['enrollment']: row for row in records.values('enrollment').annotate(**COUNTS)}
        students = Enrollment.objects.filter(pk__in=records.values('enrollment')).select_related(
            'student', 'grade_level', 'section').order_by('grade_level__order', 'section__name', 'student__name')
        away = records.exclude(status=Attendance.PRESENT).select_related(
            'enrollment__student', 'enrollment__grade_level', 'enrollment__section').order_by(
            'date', 'enrollment__grade_level__order', 'enrollment__student__name')
        return exports.attendance(((e, totals[e.pk]) for e in students), away, (start, end))
