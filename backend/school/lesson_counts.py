"""
How many lessons a teacher gave in a month, from the timetable: their
lessons on every school day, less the days they were absent, plus those
they took for others. The payroll sheet copies the number when asked to.

The system does not know the school's holidays, so whoever prepares the
sheet names the days off. It counts with the timetable as it is now, not as
it may have been earlier in the month.
"""

import calendar
import datetime
from collections import Counter, defaultdict

from django.db import transaction
from rest_framework.exceptions import ValidationError

from . import payroll, timetable
from .models import AcademicYear, Lesson, LessonCover, PayrollRun, TeacherAbsence
from .tenancy import viewing_stages


def _dates(values):
    try:
        return {datetime.date.fromisoformat(str(v)) for v in values}
    except ValueError:
        raise ValidationError({'error': 'تاريخ يوم العطلة غير صحيح.'})


def count(run, off=()):
    """`off`: the dates (ISO) on which the school did not teach."""
    off = _dates(off)
    first = datetime.date(run.year, run.month, 1)
    last = first.replace(day=calendar.monthrange(run.year, run.month)[1])
    year = AcademicYear.objects.filter(start_date__lte=last, end_date__gte=first).order_by('-start_date').first()
    lines = [l for l in run.lines.select_related('employee').order_by('employee__name') if l.lesson_rate > 0]
    linked = [l for l in lines if l.employee.account_id]
    school_days, boxes, absent, taken = [], defaultdict(lambda: defaultdict(set)), defaultdict(set), Counter()
    if year:
        taught = timetable.week()['days']
        month = (first + datetime.timedelta(days=n) for n in range(last.day))
        school_days = [d for d in month if d.weekday() in taught and year.start_date <= d <= year.end_date]
        users = [l.employee.account_id for l in linked]
        with viewing_stages(None):
            # Two classes taught together are one lesson of the teacher's.
            for user, day, period in Lesson.objects.filter(academic_year=year, teacher__in=users).values_list('teacher', 'day', 'period'):
                boxes[user][day].add(period)
            for user, date in TeacherAbsence.objects.filter(user__in=users, date__range=(first, last)).values_list('user', 'date'):
                absent[user].add(date)
            covers = LessonCover.objects.filter(substitute__in=users, absence__date__range=(first, last))
            taken.update(user for user, date, _ in set(covers.values_list('substitute', 'absence__date', 'period')) if date not in off)
    rows = []
    for line in linked:
        user = line.employee.account_id
        per_day = {d: len(boxes[user][d.weekday()]) for d in school_days if d not in off}
        scheduled, missed = sum(per_day.values()), sum(n for d, n in per_day.items() if d in absent[user])
        rows.append({'line': line.pk, 'name': line.employee.name, 'now': line.lessons, 'scheduled': scheduled, 'missed': missed,
                     'taken': taken[user], 'total': scheduled - missed + taken[user]})
    return {'days': school_days, 'rows': rows, 'unlinked': [l.employee.name for l in lines if not l.employee.account_id]}


@transaction.atomic
def fill(run, off):
    run = PayrollRun.objects.select_for_update().get(pk=run.pk)
    totals = {r['line']: r['total'] for r in count(run, off)['rows']}
    if not any(totals.values()):
        raise ValidationError({'error': 'لا توجد في الجدول حصص لهذا الشهر.'})
    for line in run.lines.select_related('employee', 'run').filter(pk__in=totals):
        payroll.update_line(line, {'lessons': totals[line.pk]})
