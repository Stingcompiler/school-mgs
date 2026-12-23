"""
School transport (الترحيل): the routes, who rides each one, and the month's
charge for every rider.

A rider is a student, so the list carries on into the next year; one who
left the school is no longer counted. The month's charge is an ordinary
charge on the student's year, made once for each month, and only when
someone at the school asks for it.
"""

import calendar
import datetime
from collections import Counter

from django.db import transaction
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import changes
from .exams import EXCLUDED_STATUSES
from .models import AcademicYear, Charge, Enrollment, Rider, School, Student, TransportMonth, TransportRoute
from .permissions import ADMIN, FINANCE, REGISTRAR, RolePermission
from .section_views import _get
from .serializers import money
from .tenancy import current_school, viewing_stages

MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']


def _year():
    year = AcademicYear.get_current()
    if year is None:
        raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
    return year


def riding(year):
    """[(rider, this year's enrollment)] of the students still at the school."""
    enrollments = {e.student_id: e for e in Enrollment.objects.filter(academic_year=year, student__rider__isnull=False)
                   .exclude(status__in=EXCLUDED_STATUSES).select_related('grade_level', 'section')}
    riders = Rider.objects.select_related('student', 'route').order_by('stop', 'student__name')
    return [(r, enrollments[r.student_id]) for r in riders if r.student_id in enrollments]


def fee(rider):
    return rider.route.monthly_fee if rider.monthly_fee is None else rider.monthly_fee


class RouteSerializer(serializers.ModelSerializer):
    class Meta:
        model = TransportRoute
        fields = ['id', 'name', 'driver_name', 'driver_phone', 'vehicle', 'seats', 'monthly_fee', 'notes']
        validators = []

    def validate_name(self, value):
        value = ' '.join(value.split())
        others = TransportRoute.objects.filter(name=value)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise ValidationError('يوجد خط بهذا الاسم.')
        return value


class RiderSerializer(serializers.ModelSerializer):
    class Meta:
        model = Rider
        fields = ['route', 'stop', 'monthly_fee']

    def get_fields(self):
        fields = super().get_fields()
        fields['route'].queryset = TransportRoute.objects.all()
        return fields


def overview():
    year = _year()
    rows = riding(year)
    with viewing_stages(None):  # a bus is full whichever stage its riders are in
        taken = Counter(r.route_id for r, _ in riding(year))
    routes = []
    for route in TransportRoute.objects.order_by('name'):
        routes.append({
            **RouteSerializer(route).data, 'monthly_fee': money(route.monthly_fee), 'taken': taken[route.pk],
            'riders': [{
                'id': r.pk, 'student': r.student_id, 'name': r.student.name, 'code': r.student.student_code, 'class_name': e.class_name,
                'parent_name': r.student.parent_name, 'parent_phone': r.student.parent_phone,
                'parent2_name': r.student.parent2_name, 'parent2_phone': r.student.parent2_phone, 'stop': r.stop,
                'fee': money(fee(r)), 'own_fee': None if r.monthly_fee is None else money(r.monthly_fee),
            } for r, e in rows if r.route_id == route.pk]})
    return {'year': {'name': year.name, 'start': year.start_date, 'end': year.end_date}, 'routes': routes}


# ------------------------------------------------------ the month's charge

def _month(value):
    year = _year()
    try:
        month = datetime.date.fromisoformat(f'{value}-01')
    except ValueError:
        raise ValidationError({'error': 'اختر الشهر.'})
    if not year.start_date.replace(day=1) <= month <= year.end_date:
        raise ValidationError({'error': f'هذا الشهر خارج العام الدراسي {year.name}.'})
    return year, month


def month_plan(year, month):
    """Who gets the month's charge now, and who is left out and why."""
    rows = riding(year)
    done = set(TransportMonth.objects.filter(month=month, enrollment__in=[e.pk for _, e in rows]).values_list('enrollment', flat=True))
    by_hand = set(Charge.objects.filter(kind='transport', transport_month=None, enrollment__in=[e.pk for _, e in rows])
                  .values_list('enrollment', flat=True))
    to_charge = [(r, e) for r, e in rows if e.pk not in done and fee(r) > 0]
    return to_charge, {
        'riders': len(to_charge), 'total': money(sum(fee(r) for r, _ in to_charge)), 'done': len(done),
        'free': [r.student.name for r, e in rows if e.pk not in done and fee(r) <= 0],
        # A transport fee from the grade's plan or typed in by hand: this month's might be the same money twice.
        'also': [r.student.name for r, e in to_charge if e.pk in by_hand],
    }


def charge_month(year, month, due_date, user, expected):
    with transaction.atomic():
        School.objects.select_for_update().get(pk=current_school().pk)
        students = [r.student_id for r, _ in month_plan(year, month)[0]]
        with changes.recorded('transport', user, students):
            rows, plan = month_plan(year, month)
            if str(plan['total']) != str(expected):
                raise ValidationError({'error': 'تغيّر الركاب أو الرسوم بعد عرض المجموع. راجعه من جديد.', 'changed': True})
            if not rows:
                raise ValidationError({'error': 'لا يوجد راكب ينتظر مطالبة هذا الشهر.'})
            for rider, enrollment in rows:
                charge = Charge.objects.create(
                    enrollment=enrollment, kind='transport', amount=fee(rider), due_date=due_date, created_by=user,
                    description=f'ترحيل {MONTHS[month.month - 1]} {month.year}، {rider.route.name}'[:200])
                TransportMonth.objects.create(enrollment=enrollment, month=month, charge=charge)
    return plan


class ChargeInput(serializers.Serializer):
    month = serializers.CharField()
    due_date = serializers.DateField(required=False, allow_null=True)
    total = serializers.CharField()


class TransportViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'month': (ADMIN, FINANCE), 'charge': (ADMIN, FINANCE), '*': (ADMIN, REGISTRAR, FINANCE)}

    def list(self, request):
        return Response(overview())

    @action(detail=False, methods=['post'])
    def route(self, request):
        """Add a route, or change the one named by `id`; `remove` takes away one without riders."""
        if request.stage_scope is not None:
            raise ValidationError({'error': 'الخطوط تخدم المدرسة كلها، فيعدّلها من يرى المراحل كلها.'})
        route = _get(TransportRoute, request.data['id'], 'حُذف هذا الخط. حدّث الصفحة.') if request.data.get('id') else None
        if route and request.data.get('remove'):
            if any(r.route_id == route.pk for r, _ in riding(_year())):
                raise ValidationError({'error': 'في هذا الخط ركاب. انقلهم إلى خط آخر أو أخرجهم منه أولاً.'})
            route.delete()  # with it, only the places of students who left the school
        else:
            serializer = RouteSerializer(route, data=request.data, partial=route is not None)
            serializer.is_valid(raise_exception=True)
            serializer.save()
        return Response(overview())

    @action(detail=False, methods=['post'])
    def rider(self, request):
        """Put `student` on a route, or change their stop or fee; `remove` takes them off."""
        student = _get(Student, request.data.get('student'), 'اختر الطالب.')
        rider = Rider.objects.filter(student=student).first()
        if request.data.get('remove'):
            if rider:
                rider.delete()
            return Response(overview())
        if not Enrollment.objects.filter(student=student, academic_year=_year()).exclude(status__in=EXCLUDED_STATUSES).exists():
            raise ValidationError({'error': 'هذا الطالب غير مقيد في العام الحالي.'})
        serializer = RiderSerializer(rider, data=request.data, partial=rider is not None)
        serializer.is_valid(raise_exception=True)
        if rider is None:
            Rider.objects.get_or_create(student=student, defaults=serializer.validated_data)
        else:
            serializer.save()
        return Response(overview())

    @action(detail=False)
    def month(self, request):
        return Response(month_plan(*_month(request.query_params.get('month')))[1])

    @action(detail=False, methods=['post'])
    def charge(self, request):
        data = ChargeInput(data=request.data)
        data.is_valid(raise_exception=True)
        year, month = _month(data.validated_data['month'])
        due = data.validated_data.get('due_date') or month.replace(day=calendar.monthrange(month.year, month.month)[1])
        return Response(charge_month(year, month, due, request.user, data.validated_data['total']))
