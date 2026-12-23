"""
The new owner's guide: what to set up, in order, before the school works.

A step is done when the school's own data shows it. The year's dates and
the grades are filled in for every new school (seed.py), so only the owner
can say they are right; they may also mark a step as not needed. The marks
and whether the guide is hidden are kept in School.setup.
"""

from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .arabic import as_bool
from .models import AcademicYear, Enrollment, FeePlan, GradeLevel, Payment, School
from .permissions import ADMIN, RolePermission
from .tenancy import viewing_stages

# In this order: a student's fees are made from the grade's plan on enrolment,
# within the year's dates.
STEPS = ('year', 'grades', 'fees', 'students', 'staff', 'payment')


def _dates_changed(year):
    """Whether someone has set the year's dates: a new school gets 1 July to 30 June."""
    return (year.start_date.month, year.start_date.day, year.end_date.month, year.end_date.day) != (7, 1, 6, 30)


def state(school, owner):
    year = AcademicYear.get_current()
    grades = list(GradeLevel.objects.filter(is_active=True).order_by('order'))
    planned = set(FeePlan.objects.filter(academic_year=year, items__isnull=False).values_list('grade_level', flat=True))
    enrolled = Enrollment.objects.filter(academic_year=year).exclude(
        status__in=[Enrollment.STATUS_WITHDRAWN, Enrollment.STATUS_TRANSFERRED])
    without_plan = [g.name for g in grades if g.pk not in planned]
    # Enrolled before their grade had a plan: the plan does not reach them until it is applied.
    unbilled = enrolled.filter(charges__isnull=True, grade_level__in=planned).count()
    students = enrolled.count()
    staff = get_user_model().objects.filter(staff_profile__school=school, is_active=True).exclude(pk=owner.pk).count()
    done = {
        'year': year is not None and _dates_changed(year),
        'grades': False,
        'fees': bool(grades) and not without_plan and not unbilled,
        'students': students > 0,
        'staff': staff > 0,
        'payment': Payment.objects.filter(voided_at__isnull=True).exists(),
    }
    marked = school.setup.get('marked', [])
    return {
        'hidden': school.setup.get('hidden', False),
        'steps': [{'key': key, 'done': done[key] or key in marked, 'marked': key in marked and not done[key]}
                  for key in STEPS],
        'year': year and {'name': year.name, 'start': year.start_date, 'end': year.end_date},
        'grades': len(grades), 'without_plan': without_plan, 'students': students, 'staff': staff,
        'unbilled': unbilled,
    }


class SchoolSetupView(views.APIView):
    """GET: the guide. POST {step, done} marks or unmarks a step; POST {hidden} hides it or brings it back."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN,)}
    owner_only = '*'

    def get(self, request):
        with viewing_stages(None):  # the whole school, whichever stage the owner is looking at
            return Response(state(request.school, request.user))

    def post(self, request):
        step = request.data.get('step')
        if step is None and 'hidden' not in request.data:
            raise ValidationError({'error': 'حدّد الخطوة.'})
        if step is not None and step not in STEPS:
            raise ValidationError({'step': 'خطوة غير معروفة.'})
        try:
            done, hidden = as_bool(request.data.get('done', True)), as_bool(request.data.get('hidden'))
        except ValueError:
            raise ValidationError({'error': 'قيمة غير صالحة.'})
        with transaction.atomic():
            school = School.objects.select_for_update().get(pk=request.school.pk)
            if step is not None:
                marked = set(school.setup.get('marked', [])) - {step} | ({step} if done else set())
                school.setup['marked'] = [key for key in STEPS if key in marked]
            if 'hidden' in request.data:
                school.setup['hidden'] = hidden
            school.save(update_fields=['setup'])
        request.school.setup = school.setup
        return self.get(request)
