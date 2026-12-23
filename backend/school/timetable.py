"""
The weekly timetable of each class, the teachers absent on a day, and who
takes their lessons.

A lesson belongs to a class: a grade, or one of its sections. A teacher
serves every stage, so whether they are free is asked of the whole school,
also for an account that sees only some stages. The lessons given in an
absent teacher's place are kept as they were that day, whatever happens to
the timetable later.
"""

import datetime
from collections import Counter, defaultdict

from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Count
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .attendance import _date
from .exams import EXCLUDED_STATUSES
from .models import (
    AcademicYear, GradeLevel, GradeSubject, Lesson, LessonCover, School, Section, StaffProfile, Subject,
    TeacherAbsence, TeacherAssignment,
)
from .permissions import ACADEMIC, ADMIN, REGISTRAR, TEACHER, RolePermission
from .section_views import _get
from .tenancy import current_school, viewing_stages

DEFAULT_WEEK = {'days': [6, 0, 1, 2, 3], 'periods': 7}  # Sunday to Thursday, numbered as date.weekday()
WEEK_ORDER = [5, 6, 0, 1, 2, 3, 4]
DAY_NAMES = {5: 'السبت', 6: 'الأحد', 0: 'الاثنين', 1: 'الثلاثاء', 2: 'الأربعاء', 3: 'الخميس', 4: 'الجمعة'}
MAX_PERIODS = 12
DAYS_AHEAD = 30


def week():
    return {**DEFAULT_WEEK, **(School.objects.get(pk=current_school().pk).school_week or {})}


def _year():
    year = AcademicYear.get_current()
    if year is None:
        raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
    return year


def _name(user):
    return user and (user.get_full_name() or user.username)


def teachers():
    return User.objects.filter(is_active=True, staff_profile__school=current_school(),
                               staff_profile__role=StaffProfile.ROLE_TEACHER).order_by('first_name', 'last_name', 'username')


def _teacher(pk, message):
    found = teachers().filter(pk=pk).first() if str(pk or '').isdecimal() else None
    if found is None:
        raise ValidationError({'error': message})
    return found


def _class_name(item):
    return f'{item.grade_level.name} ({item.section.name})' if item.section_id else item.grade_level.name


def _lesson(item):
    return {
        'id': item.pk, 'grade': item.grade_level_id, 'section': item.section_id, 'class_name': _class_name(item),
        'day': item.day, 'period': item.period, 'subject': item.subject_id, 'subject_name': item.subject.name,
        'teacher': item.teacher_id, 'teacher_name': _name(item.teacher),
    }


def lessons_of(year):
    return Lesson.objects.filter(academic_year=year).select_related('grade_level', 'section', 'subject', 'teacher')


def lessons_for(enrollment):
    """The week a student of this year attends: their class's, else the undivided grade's."""
    lessons = lessons_of(enrollment.academic_year).filter(grade_level=enrollment.grade_level)
    if not enrollment.academic_year.is_current or enrollment.status in EXCLUDED_STATUSES:
        return lessons.none()
    own = lessons.filter(section=enrollment.section_id) if enrollment.section_id else lessons.none()
    return own if own.exists() else lessons.filter(section=None)


def classes(year):
    """Every class that can have a timetable, with its lessons and those without a teacher."""
    counts, vacant = Counter(), Counter()
    for grade, section, teacher, active in Lesson.objects.filter(academic_year=year).values_list(
            'grade_level', 'section', 'teacher', 'teacher__is_active'):
        counts[grade, section] += 1
        vacant[grade, section] += not (teacher and active)
    rows = []
    for grade in GradeLevel.objects.filter(is_active=True).prefetch_related('sections'):
        sections = [s for s in grade.sections.all() if s.is_active]
        # Once a grade is split, its undivided timetable shows only while something is still in it.
        for section in ([] if sections and not counts[grade.pk, None] else [None]) + sections:
            key = grade.pk, section and section.pk
            rows.append({'grade': key[0], 'section': key[1], 'name': f'{grade.name} ({section.name})' if section else grade.name,
                         'lessons': counts[key], 'vacant': vacant[key]})
    return rows


# ------------------------------------------------------------- the week

def _class_of(data):
    grade = _get(GradeLevel, data.get('grade'), 'اختر الصف.')
    section = _get(Section, data.get('section'), 'اختر الفصل.') if data.get('section') else None
    if section and section.grade_level_id != grade.pk:
        raise ValidationError({'error': 'هذا الفصل ليس من فصول الصف.'})
    return grade, section


def _whole_number(value, allowed, message):
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = None
    if number not in allowed:
        raise ValidationError({'error': message})
    return number


@transaction.atomic
def set_lesson(data):
    """Put a subject and its teacher in one box of a class's week; without a subject the box is emptied."""
    School.objects.select_for_update().get(pk=current_school().pk)
    year, shape = _year(), week()
    grade, section = _class_of(data)
    day = _whole_number(data.get('day'), shape['days'], 'هذا اليوم ليس من أيام الدراسة.')
    period = _whole_number(data.get('period'), range(1, shape['periods'] + 1), 'رقم الحصة غير صحيح.')
    box = {'academic_year': year, 'grade_level': grade, 'section': section, 'day': day, 'period': period}
    if not data.get('subject'):
        Lesson.objects.filter(**box).delete()
        return None
    subject = _get(Subject, data['subject'], 'اختر المادة.')
    if not GradeSubject.objects.filter(grade_level=grade, subject=subject).exists():
        raise ValidationError({'error': 'هذه المادة ليست من مواد الصف. أضفها من الامتحانات ← المواد والمعلمون أولاً.'})
    teacher = _teacher(data['teacher'], 'اختر معلماً نشطاً.') if data.get('teacher') else None
    if teacher and not data.get('joined'):
        with viewing_stages(None):
            other = lessons_of(year).filter(teacher=teacher, day=day, period=period).exclude(
                grade_level=grade, section=section).first()
        if other:
            raise ValidationError({'error': f'{_name(teacher)} في {_class_name(other)} في هذه الحصة.', 'busy': True})
    lesson, _ = Lesson.objects.update_or_create(**box, defaults={'subject': subject, 'teacher': teacher})
    return lesson


@transaction.atomic
def set_week(days, periods):
    School.objects.select_for_update().get(pk=current_school().pk)
    if not isinstance(days, list) or not days or set(map(str, days)) - {str(d) for d in WEEK_ORDER}:
        raise ValidationError({'error': 'اختر أيام الدراسة.'})
    days = [d for d in WEEK_ORDER if str(d) in set(map(str, days))]
    periods = _whole_number(periods, range(1, MAX_PERIODS + 1), f'عدد الحصص من 1 إلى {MAX_PERIODS}.')
    year = _year()
    with viewing_stages(None):
        left_out = lessons_of(year).exclude(day__in=days, period__lte=periods).first()
    if left_out:
        raise ValidationError({'error': f'في {_class_name(left_out)} حصة يوم {DAY_NAMES[left_out.day]} رقم {left_out.period}. أفرغها أولاً.'})
    School.objects.filter(pk=current_school().pk).update(school_week={'days': days, 'periods': periods})


@transaction.atomic
def copy_last_year():
    """Start this year from the latest earlier timetable: only while this year's is empty."""
    School.objects.select_for_update().get(pk=current_school().pk)
    year = _year()
    if Lesson.objects.filter(academic_year=year).exists():
        raise ValidationError({'error': 'في جدول هذا العام حصص. يُنسخ جدول العام السابق إلى جدول فارغ فقط.'})
    last = Lesson.objects.filter(academic_year__start_date__lt=year.start_date).order_by('-academic_year__start_date').first()
    if last is None:
        raise ValidationError({'error': 'لا يوجد جدول في عام سابق.'})
    shape, active = week(), set(teachers().values_list('pk', flat=True))
    return len(Lesson.objects.bulk_create([
        Lesson(academic_year=year, grade_level_id=l.grade_level_id, section_id=l.section_id, day=l.day, period=l.period,
               subject_id=l.subject_id, teacher_id=l.teacher_id if l.teacher_id in active else None)
        for l in Lesson.objects.filter(academic_year=last.academic_year, grade_level__is_active=True, day__in=shape['days'],
                                       period__lte=shape['periods']).exclude(section__is_active=False)]))


# --------------------------------------------------- absence and covers

def _day(value):
    date, year = _date(value), _year()
    if not year.start_date <= date <= timezone.localdate() + datetime.timedelta(days=DAYS_AHEAD):
        raise ValidationError({'error': f'اختر يوماً من العام الدراسي {year.name}، لا يزيد على {DAYS_AHEAD} يوماً من اليوم.'})
    return date, year


def free(date, year):
    """{period: the teachers who can take a lesson then}, fewest lessons taken this month first."""
    with viewing_stages(None):
        busy = defaultdict(set)
        for period, user in [
                *Lesson.objects.filter(academic_year=year, day=date.weekday()).values_list('period', 'teacher'),
                *LessonCover.objects.filter(absence__date=date).values_list('period', 'substitute')]:
            busy[period].add(user)
        away = set(TeacherAbsence.objects.filter(date=date).values_list('user', flat=True))
        taken = dict(LessonCover.objects.filter(absence__date__year=date.year, absence__date__month=date.month)
                     .order_by().values_list('substitute').annotate(n=Count('id')))
        subjects = defaultdict(set)
        for user, subject in TeacherAssignment.objects.values_list('user', 'subject'):
            subjects[user].add(subject)
    people = sorted(({'id': t.pk, 'name': _name(t), 'covers': taken.get(t.pk, 0), 'subjects': sorted(subjects[t.pk])}
                     for t in teachers() if t.pk not in away), key=lambda t: t['covers'])
    return {period: [t for t in people if t['id'] not in busy[period]] for period in range(1, week()['periods'] + 1)}


def day_view(date, year):
    absences = list(TeacherAbsence.objects.filter(date=date).select_related('user').order_by('pk'))
    lessons, covers = defaultdict(dict), LessonCover.objects.filter(absence__in=absences)
    of = {a.user_id: a.pk for a in absences}
    for item in lessons_of(year).filter(day=date.weekday(), teacher__in=of):
        lessons[of[item.teacher_id]][item.grade_level_id, item.section_id, item.period] = {
            'grade': item.grade_level_id, 'section': item.section_id, 'class_name': _class_name(item), 'period': item.period,
            'subject': item.subject_id, 'subject_name': item.subject.name, 'cover': None}
    for c in covers.select_related('grade_level', 'section', 'subject', 'substitute'):
        lessons[c.absence_id][c.grade_level_id, c.section_id, c.period] = {
            'grade': c.grade_level_id, 'section': c.section_id, 'class_name': _class_name(c), 'period': c.period,
            'subject': c.subject_id, 'subject_name': c.subject.name, 'cover': {'id': c.substitute_id, 'name': _name(c.substitute)}}
    return {
        'date': date, 'school_day': date.weekday() in week()['days'], 'free': free(date, year),
        'teachers': [{'id': t.pk, 'name': _name(t)} for t in teachers()],
        'absences': [{'id': a.pk, 'user': a.user_id, 'name': _name(a.user), 'reason': a.reason,
                      'lessons': sorted(lessons[a.pk].values(), key=lambda l: (l['period'], l['class_name']))} for a in absences],
    }


@transaction.atomic
def set_cover(absence, data):
    """`substitute` empty: the lesson is left without a teacher."""
    School.objects.select_for_update().get(pk=current_school().pk)
    grade, section = _class_of(data)
    year = _year()
    period = _whole_number(data.get('period'), range(1, MAX_PERIODS + 1), 'رقم الحصة غير صحيح.')
    now = LessonCover.objects.filter(absence=absence, grade_level=grade, section=section, period=period).first()
    if not data.get('substitute'):
        if now:
            now.delete()
        return
    if now and str(now.substitute_id) == str(data['substitute']):
        return
    lesson = Lesson.objects.filter(academic_year=year, teacher=absence.user_id, day=absence.date.weekday(), period=period,
                                   grade_level=grade, section=section).first()
    if not (now or lesson):
        raise ValidationError({'error': 'تغيّر الجدول. حدّث الصفحة.'})
    if str(data['substitute']) not in {str(t['id']) for t in free(absence.date, year).get(period, [])}:
        raise ValidationError({'error': 'هذا المعلم مشغول أو غائب في هذه الحصة. حدّث الصفحة واختر غيره.'})
    if now:
        now.delete()
    LessonCover.objects.create(absence=absence, grade_level=grade, section=section, period=period,
                               subject_id=now.subject_id if now else lesson.subject_id, substitute_id=int(data['substitute']))


def loads(start, end, year):
    """Each teacher's lessons in the week, days away and lessons taken for others between two dates."""
    absences = TeacherAbsence.objects.filter(date__range=(start, end)).order_by()
    covers = LessonCover.objects.filter(absence__date__range=(start, end)).order_by()
    weekly = dict(Lesson.objects.filter(academic_year=year).order_by().values_list('teacher').annotate(n=Count('id')))
    away = dict(absences.values_list('user').annotate(n=Count('id')))
    given = dict(covers.values_list('absence__user').annotate(n=Count('id')))
    taken = dict(covers.values_list('substitute').annotate(n=Count('id')))
    return [{'id': t.pk, 'name': _name(t), 'weekly': weekly.get(t.pk, 0), 'away': away.get(t.pk, 0),
             'given': given.get(t.pk, 0), 'taken': taken.get(t.pk, 0)} for t in teachers()]


class AbsenceInput(serializers.Serializer):
    user = serializers.IntegerField()
    date = serializers.DateField()
    reason = serializers.CharField(max_length=200, required=False, allow_blank=True, default='')


class TimetableViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'mine': (TEACHER,), 'list': (ADMIN, ACADEMIC, REGISTRAR), 'teacher': (ADMIN, ACADEMIC, REGISTRAR),
                'day': (ADMIN, ACADEMIC, REGISTRAR), 'loads': (ADMIN, ACADEMIC, REGISTRAR), '*': (ADMIN, ACADEMIC)}

    def list(self, request):
        """The classes; with ?grade= (&section=) that class's week, its subjects and who is assigned to them."""
        year = _year()
        data = {'week': week(), 'year': year.name, 'classes': classes(year)}
        if request.query_params.get('grade'):
            grade, section = _class_of(request.query_params)
            assigned = defaultdict(list)
            for user, subject, of in TeacherAssignment.objects.filter(grade_level=grade).values_list('user', 'subject', 'section'):
                if of is None or of == (section and section.pk):
                    assigned[subject].append(user)
            subjects = GradeSubject.objects.filter(grade_level=grade).select_related('subject')
            data.update(
                lessons=[_lesson(l) for l in lessons_of(year).filter(grade_level=grade, section=section)],
                subjects=list({s.subject_id: {'id': s.subject_id, 'name': s.subject.name, 'teachers': assigned[s.subject_id]}
                               for s in subjects}.values()),
                teachers=[{'id': t.pk, 'name': _name(t)} for t in teachers()])
        else:
            data['can_copy'] = not any(c['lessons'] for c in data['classes']) and Lesson.objects.filter(
                academic_year__start_date__lt=year.start_date).exists()
        return Response(data)

    @action(detail=False, methods=['post'])
    def lesson(self, request):
        lesson = set_lesson(request.data)
        return Response(_lesson(lesson) if lesson else None)

    @action(detail=False, methods=['post'])
    def week(self, request):
        if request.stage_scope is not None:
            raise ValidationError({'error': 'أيام الدراسة وعدد الحصص للمدرسة كلها، يغيّرها من يرى المراحل كلها.'})
        set_week(request.data.get('days'), request.data.get('periods'))
        return Response(week())

    @action(detail=False, methods=['post'])
    def copy(self, request):
        return Response({'copied': copy_last_year()})

    def _of(self, user):
        return {'week': week(), 'name': _name(user), 'lessons': [_lesson(l) for l in lessons_of(_year()).filter(teacher=user)]}

    @action(detail=False)
    def mine(self, request):
        covers = LessonCover.objects.filter(substitute=request.user, absence__date__gte=timezone.localdate())
        return Response({**self._of(request.user), 'covers': [
            {'id': c.pk, 'date': c.absence.date, 'period': c.period, 'class_name': _class_name(c), 'subject_name': c.subject.name,
             'instead_of': _name(c.absence.user)}
            for c in covers.select_related('absence__user', 'grade_level', 'section', 'subject').order_by('absence__date', 'period')]})

    @action(detail=False)
    def teacher(self, request):
        return Response(self._of(_teacher(request.query_params.get('user'), 'اختر معلماً.')))

    @action(detail=False)
    def day(self, request):
        return Response(day_view(*_day(request.query_params.get('date'))))

    @action(detail=False, methods=['post'])
    def absent(self, request):
        data = AbsenceInput(data=request.data)
        data.is_valid(raise_exception=True)
        date, year = _day(str(data.validated_data['date']))
        user = _teacher(data.validated_data['user'], 'اختر معلماً نشطاً.')
        with transaction.atomic():
            School.objects.select_for_update().get(pk=current_school().pk)
            TeacherAbsence.objects.update_or_create(user=user, date=date, defaults={
                'reason': data.validated_data['reason'], 'recorded_by': request.user})
            # What they were to take for others that day needs someone else.
            with viewing_stages(None):
                LessonCover.objects.filter(absence__date=date, substitute=user).delete()
        return Response(day_view(date, year))

    @action(detail=False, methods=['post'], url_path=r'absent/(?P<absence_id>\d+)/(?P<what>cover|remove)')
    def absence(self, request, absence_id=None, what=None):
        absence = _get(TeacherAbsence, absence_id, 'حُذف هذا الغياب. حدّث الصفحة.')
        if what == 'cover':
            set_cover(absence, request.data)
        else:
            absence.delete()
        return Response(day_view(absence.date, _year()))

    @action(detail=False)
    def loads(self, request):
        today = timezone.localdate()
        start, end = _date(request.query_params.get('from'), today.replace(day=1)), _date(request.query_params.get('to'), today)
        return Response({'from': start, 'to': end, 'teachers': loads(start, end, _year())})
