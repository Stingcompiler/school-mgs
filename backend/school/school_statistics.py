"""
The school's figures for one year: students by grade, gender and age, who is
new, repeating or gone, their papers, attendance and staff.

Schools are asked for figures like these by the education authorities. The
official form was not available when this was written, so this is the
school's own statement of what it recorded, and it shows how much is missing
rather than guessing it.
"""

from collections import Counter

from django.db.models import Count
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import exports
from .attendance import COUNTS
from .models import AcademicYear, Attendance, Employee, Enrollment, Student
from .permissions import ADMIN, REGISTRAR, RolePermission, effective_role
from .section_views import _get
from .tenancy import viewing_stages

GENDER = {'m': 'boys', 'f': 'girls', '': 'unknown'}
COLUMNS = ('classes', 'boys', 'girls', 'unknown', 'total', 'new', 'repeating', 'transferred', 'withdrawn')
LEFT = {Enrollment.STATUS_TRANSFERRED: 'transferred', Enrollment.STATUS_WITHDRAWN: 'withdrawn'}


def age_on(day, born):
    return day.year - born.year - ((day.month, day.day) < (born.month, born.day))


def _earlier(year):
    """{student: grades they were in before `year`}, whichever stage: moving up a stage is not joining the school."""
    found = {}
    with viewing_stages(None):
        for student, grade in Enrollment.objects.filter(academic_year__start_date__lt=year.start_date).order_by().values_list(
                'student', 'grade_level'):
            found.setdefault(student, set()).add(grade)
    return found


def report(year, with_staff):
    earlier = _earlier(year)
    grades, ages, papers = {}, {}, Counter()
    rows = Enrollment.objects.filter(academic_year=year).select_related(
        'student', 'grade_level__school_stage').order_by('grade_level__order')
    for e in rows:
        grade, student = e.grade_level, e.student
        if grade.pk not in grades:
            grades[grade.pk] = {'id': grade.pk, 'name': grade.name, 'stage': grade.school_stage.name if grade.school_stage else '',
                                **dict.fromkeys(COLUMNS, 0), 'sections': set(), 'no_section': 0}
        row = grades[grade.pk]
        if e.status in LEFT:  # counted apart: they are not among the year's students
            row[LEFT[e.status]] += 1
            continue
        gender = GENDER[student.gender]
        row[gender] += 1
        row['total'] += 1
        row['new'] += student.pk not in earlier
        row['repeating'] += grade.pk in earlier.get(student.pk, ())
        if e.section_id:
            row['sections'].add(e.section_id)
        else:
            row['no_section'] += 1
        age = age_on(year.start_date, student.birth_date) if student.birth_date else None
        ages.setdefault(grade.pk, {}).setdefault(age, Counter())[gender] += 1
        papers[student.id_document if student.id_number else ''] += 1

    lines = []
    for row in grades.values():
        sections, loose = row.pop('sections'), row.pop('no_section')
        # A grade that was never divided is one class.
        row['classes'] = len(sections) or int(row['total'] > 0)
        row['without_class'] = loose if sections else 0
        if not earlier:  # nothing to compare with: every student would read as new
            row['new'] = row['repeating'] = None
        row['ages'] = [{'age': age, **{g: n[g] for g in GENDER.values()}, 'total': sum(n.values())}
                       for age, n in sorted(ages.get(row['id'], {}).items(), key=lambda x: (x[0] is None, x[0]))]
        lines.append(row)

    def total(of):
        return {c: None if any(r[c] is None for r in of) else sum(r[c] for r in of) for c in COLUMNS}

    stages = []
    for row in lines:
        if not stages or stages[-1]['name'] != row['stage']:
            stages.append({'name': row['stage'], 'grades': []})
        stages[-1]['grades'].append(row)
    for stage in stages:
        stage['total'] = total(stage['grades'])
    everyone = total(lines)

    days = Attendance.objects.filter(enrollment__academic_year=year).aggregate(**COUNTS)
    came = days[Attendance.PRESENT] + days[Attendance.LATE]
    staff = None
    if with_staff:
        staff = [{'title': title or 'بلا مسمى وظيفي', 'count': n} for title, n in Employee.objects.filter(is_active=True)
                 .order_by().values_list('job_title').annotate(n=Count('id')).order_by('-n', 'job_title')]
    names = dict(Student.ID_DOCUMENTS)
    return {
        'year': {'id': year.pk, 'name': year.name, 'start': year.start_date, 'is_current': year.is_current},
        'as_of': timezone.localdate(), 'stages': stages, 'total': everyone,
        'papers': [{'name': names[key], 'count': papers[key]} for key in names if papers[key]],
        'missing': {'gender': everyone['unknown'], 'birth_date': sum(n[None].total() for n in ages.values() if None in n),
                    'id_number': papers[''], 'class': sum(r['without_class'] for r in lines)},
        'attendance': {'recorded': days['recorded'],
                       'rate': round(came * 100 / days['recorded'], 1) if days['recorded'] else None},
        'staff': staff,
    }


class StatisticsViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, REGISTRAR)}

    def _report(self, request):
        wanted = request.query_params.get('year')
        year = _get(AcademicYear, wanted, 'اختر العام الدراسي.') if wanted else AcademicYear.get_current()
        if year is None:
            raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
        # Employees are the whole school's, kept as they are today and not by year.
        with_staff = effective_role(request.user) == ADMIN and request.stage_scope is None and year.is_current
        return report(year, with_staff)

    def list(self, request):
        return Response(self._report(request))

    @action(detail=False)
    def export(self, request):
        return exports.school_statistics(self._report(request))
