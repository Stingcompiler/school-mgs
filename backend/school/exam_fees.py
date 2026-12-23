"""
Certificate exam fees: money the school collects from families and hands on
to the authority that runs the exam. It is owed and receipted like any other
charge, but it is neither the school's income nor, when handed on, spending.

For each grade: what families owe and paid, what was handed on, and what the
school still holds. Below zero, the school paid from its own money, as when
the authority's deadline comes before the last families pay.
"""

import datetime
from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Sum
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import cash, changes, exports, joining
from .finance_views import user_name
from .models import EXAM_FEE, AcademicYear, Charge, Enrollment, ExamRemittance, GradeLevel
from .permissions import ADMIN, FINANCE, RolePermission
from .section_views import _get
from .serializers import money

ZERO = Decimal('0')
DESCRIPTION = 'رسوم امتحان الشهادة'
WORD = 'امتحان'  # in the description of a fee entered before this kind existed


def students(grade, year):
    """Each student of the grade with an exam fee, and the enrolled ones still without."""
    rows = {}
    charges = Charge.objects.filter(kind=EXAM_FEE, enrollment__academic_year=year, enrollment__grade_level=grade)
    for c in charges.select_related('enrollment__student', 'enrollment__section', 'enrollment__grade_level') \
            .prefetch_related('allocations'):
        row = rows.setdefault(c.enrollment_id, _row(c.enrollment, fee=ZERO, paid=ZERO))
        row['fee'] += c.net_amount
        row['paid'] += sum((a.amount for a in c.allocations.all()), ZERO)
    for e in Enrollment.objects.filter(academic_year=year, grade_level=grade, status=Enrollment.STATUS_ACTIVE) \
            .exclude(pk__in=rows).select_related('student', 'section', 'grade_level'):
        rows[e.pk] = _row(e, fee=None, paid=ZERO)
    for row in rows.values():
        row['remaining'] = None if row['fee'] is None else row['fee'] - row['paid']
    return sorted(rows.values(), key=lambda r: r['name'])


def _row(enrollment, **money_fields):
    s = enrollment.student
    return {'enrollment': enrollment.pk, 'student': s.pk, 'name': s.name, 'code': s.student_code,
            'class_name': enrollment.class_name, 'parent_phone': s.parent_phone, **money_fields}


def by_grade(year):
    """The figures of each grade that has an exam fee or a remittance this year."""
    figures = defaultdict(lambda: {'students': 0, 'settled': 0, 'billed': ZERO, 'collected': ZERO, 'remitted': ZERO})
    charges = Charge.objects.filter(kind=EXAM_FEE, enrollment__academic_year=year).select_related('enrollment')
    owed = defaultdict(lambda: [None, ZERO])
    for c in charges.prefetch_related('allocations'):
        paid = sum((a.amount for a in c.allocations.all()), ZERO)
        grade = c.enrollment.grade_level_id
        figures[grade]['billed'] += c.net_amount
        figures[grade]['collected'] += paid
        owed[c.enrollment_id][0] = grade
        owed[c.enrollment_id][1] += c.net_amount - paid
    for grade, left in owed.values():
        figures[grade]['students'] += 1
        figures[grade]['settled'] += left <= 0
    for grade, total in ExamRemittance.objects.filter(academic_year=year, voided_at__isnull=True).order_by() \
            .values_list('grade_level').annotate(s=Sum('amount')):
        figures[grade]['remitted'] = total
    rows = []
    for g in GradeLevel.objects.filter(pk__in=figures).order_by('order', 'pk'):
        f = figures[g.pk]
        rows.append({'grade': g.pk, 'name': g.name, **f, 'held': f['collected'] - f['remitted']})
    return rows


def _misfiled(grade, year):
    # An instalment that names the exam too is still mostly the school's: never moved whole.
    return Charge.objects.filter(
        enrollment__in=Enrollment.objects.filter(academic_year=year, grade_level=grade), description__contains=WORD,
    ).exclude(kind__in=(EXAM_FEE, 'tuition'))


def lookalikes(grade, year):
    """Charges of another kind that read like an exam fee, by description."""
    return list(_misfiled(grade, year).order_by().values('description').annotate(students=Count('enrollment', distinct=True)))


# ------------------------------------------------------------ operations

def _lock(grade):
    GradeLevel.objects.select_for_update().get(pk=grade.pk)


@transaction.atomic
def issue(grade, year, amount, due_date, user):
    """The fee for every enrolled student of the grade who has none; returns how many."""
    _lock(grade)  # a second press waits, then finds nobody left
    enrollments = Enrollment.objects.filter(
        academic_year=year, grade_level=grade, status=Enrollment.STATUS_ACTIVE).exclude(charges__kind=EXAM_FEE)
    return len(Charge.objects.bulk_create([
        Charge(enrollment=e, kind=EXAM_FEE, description=DESCRIPTION, created_by=user,
               **joining.terms_of(e, EXAM_FEE, amount, due_date)) for e in enrollments]))


@transaction.atomic
def withdraw(grade, year):
    """Take back the fees nobody has paid on or been excused from, as when the amount was wrong."""
    _lock(grade)
    # The lock payments take, so none lands on a charge while it is removed.
    enrollments = list(Enrollment.objects.select_for_update().filter(
        academic_year=year, grade_level=grade).order_by('pk').values_list('pk', flat=True))
    charges = Charge.objects.filter(
        enrollment__in=enrollments, kind=EXAM_FEE, allocations__isnull=True, discount=0)
    count = charges.count()
    Charge.objects.filter(pk__in=list(charges.values_list('pk', flat=True))).delete()
    return count


def convert(grade, year, description):
    """Exam fees entered under another kind become exam fees, with what was paid on them."""
    return _misfiled(grade, year).filter(description=description).update(kind=EXAM_FEE, installment_number=None)


@transaction.atomic
def remit(user, attempt=None, **data):
    cash.lock()
    earlier = ExamRemittance.objects.filter(attempt=attempt).first() if attempt else None
    return earlier or ExamRemittance.objects.create(created_by=user, attempt=attempt, **data)


# ------------------------------------------------------------------- API

class RemittanceSerializer(serializers.ModelSerializer):
    grade_level = serializers.PrimaryKeyRelatedField(queryset=GradeLevel.objects)
    grade_name = serializers.CharField(source='grade_level.name', read_only=True)
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = ExamRemittance
        fields = ['id', 'grade_level', 'grade_name', 'amount', 'paid_to', 'receipt_number', 'method', 'method_display',
                  'reference', 'paid_on', 'note', 'attempt', 'created_by', 'created_at', 'voided_at', 'void_reason']
        read_only_fields = ['created_at', 'voided_at', 'void_reason']
        extra_kwargs = {'attempt': {'write_only': True}}

    def get_created_by(self, obj):
        return user_name(obj.created_by)

    def validate_paid_on(self, value):
        today = timezone.localdate()
        if value > today:
            raise ValidationError('تاريخ التوريد لا يكون بعد اليوم.')
        if value < today - datetime.timedelta(days=366):
            raise ValidationError('تاريخ التوريد أقدم من عام. راجعه.')
        return value

    def validate(self, attrs):
        if attrs.get('method', 'cash') == 'cash':
            attrs['reference'] = ''
        elif not attrs.get('reference'):
            raise ValidationError({'reference': 'أدخل رقم العملية للدفع غير النقدي.'})
        return attrs


class IssueInput(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    due_date = serializers.DateField(required=False, allow_null=True, default=None)


def _amounts(row):
    return {key: money(value) if isinstance(value, Decimal) else value for key, value in row.items()}


class ExamFeeViewSet(viewsets.GenericViewSet):
    """?year=<id> (default current); most actions also take a grade."""
    permission_classes = [RolePermission]
    role_map = {'convert': (ADMIN,), 'withdraw': (ADMIN,), 'void': (ADMIN,), '*': (ADMIN, FINANCE)}

    def _year(self, request):
        chosen = request.query_params.get('year') or request.data.get('year')
        year = _get(AcademicYear, chosen, 'اختر العام الدراسي.') if chosen else AcademicYear.get_current()
        if year is None:
            raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
        return year

    def _grade(self, request):
        return _get(GradeLevel, request.query_params.get('grade') or request.data.get('grade'), 'اختر الصف.')

    def _recorded(self, act, grade, year):
        return changes.recorded(act, self.request.user, Enrollment.objects.filter(
            academic_year=year, grade_level=grade).values_list('student', flat=True))

    def _remittances(self, year):
        return ExamRemittance.objects.filter(academic_year=year).select_related(
            'grade_level', 'created_by', 'voided_by').order_by('-paid_on', '-pk')

    def list(self, request):
        year = self._year(request)
        return Response({'grades': [_amounts(r) for r in by_grade(year)],
                         'remittances': RemittanceSerializer(self._remittances(year), many=True).data})

    @action(detail=False)
    def students(self, request):
        grade, year = self._grade(request), self._year(request)
        return Response({'students': [_amounts(r) for r in students(grade, year)],
                         'lookalikes': lookalikes(grade, year)})

    @action(detail=False, methods=['post'])
    def issue(self, request):
        data = IssueInput(data=request.data)
        data.is_valid(raise_exception=True)
        grade, year = self._grade(request), self._year(request)
        with self._recorded('exam_issue', grade, year):
            return Response({'issued': issue(grade, year, user=request.user, **data.validated_data)})

    @action(detail=False, methods=['post'])
    def withdraw(self, request):
        grade, year = self._grade(request), self._year(request)
        with self._recorded('exam_withdraw', grade, year):
            return Response({'withdrawn': withdraw(grade, year)})

    @action(detail=False, methods=['post'])
    def convert(self, request):
        description = str(request.data.get('description') or '')
        grade, year = self._grade(request), self._year(request)
        with self._recorded('exam_convert', grade, year):
            return Response({'converted': convert(grade, year, description)})

    @action(detail=False, methods=['post'])
    def remit(self, request):
        data = RemittanceSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        record = remit(request.user, academic_year=self._year(request), **data.validated_data)
        return Response(RemittanceSerializer(record).data, status=201)

    @action(detail=True, methods=['post'])
    def void(self, request, pk=None):
        record = cash.void(_get(ExamRemittance, pk, 'هذا التوريد غير موجود.'), request.user, request.data.get('reason'))
        return Response(RemittanceSerializer(record).data)

    @action(detail=False)
    def export(self, request):
        """The year's figures, every student's fee and every remittance as an Excel file."""
        year = self._year(request)
        grades = by_grade(year)
        lists = [(row['name'], students(GradeLevel.objects.get(pk=row['grade']), year)) for row in grades]
        return exports.exam_fees(year, grades, lists, self._remittances(year))
