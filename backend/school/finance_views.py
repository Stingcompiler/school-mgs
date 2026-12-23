"""
API for expenses, employees, salary advances, payroll and the cash summary.
Salaries are visible to admins and finance only.
"""

import datetime

from django.db.models import Q
from django.utils import timezone
from rest_framework import mixins, serializers, status, views, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.validators import UniqueValidator

from . import exports, lesson_counts, payroll as svc, salary_payments, timetable
from .models import (
    AcademicYear, Employee, Expense, ExpenseCategory, Payment, PayrollLine, PayrollRun, SalaryAdvance, SalaryPayment, Stage,
)
from .permissions import ADMIN, FINANCE, RolePermission
from .serializers import money, unique_in_school

MONEY_ROLES = (ADMIN, FINANCE)
METHOD_LABELS = dict(Payment.METHODS)


def user_name(user):
    return (user.get_full_name() or user.username) if user else None


# ----------------------------------------------------------- serializers

class ExpenseCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseCategory
        fields = ['id', 'name', 'order', 'is_active']

    def validate_name(self, value):
        return unique_in_school(self, ExpenseCategory, 'name', value, 'يوجد بند بهذا الاسم.')


class ExpenseSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True)
    stage = serializers.PrimaryKeyRelatedField(queryset=Stage.objects.all(), required=False, allow_null=True)
    stage_name = serializers.CharField(source='stage.name', read_only=True, default='')
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    created_by_name = serializers.SerializerMethodField()
    voided_by_name = serializers.SerializerMethodField()
    is_void = serializers.SerializerMethodField()

    class Meta:
        model = Expense
        fields = ['id', 'category', 'category_name', 'stage', 'stage_name', 'amount', 'spent_on', 'description',
                  'payee', 'method', 'method_display', 'reference', 'created_by_name', 'created_at',
                  'is_void', 'voided_at', 'voided_by_name', 'void_reason']
        read_only_fields = ['id', 'created_at', 'voided_at', 'void_reason']

    def get_fields(self):
        fields = super().get_fields()
        fields['stage'].queryset = Stage.objects.all()  # the current school's (and the account's stages)
        return fields


    def get_created_by_name(self, obj):
        return user_name(obj.created_by)

    def get_voided_by_name(self, obj):
        return user_name(obj.voided_by)

    def get_is_void(self, obj):
        return obj.voided_at is not None

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data['amount'] = money(obj.amount)
        return data

    def validate(self, attrs):
        if attrs.get('method', 'cash') != 'cash' and not attrs.get('reference', '').strip():
            raise ValidationError({'reference': 'أدخل رقم العملية للدفع غير النقدي.'})
        category = attrs.get('category')
        if category is not None and not category.is_active:
            raise ValidationError({'category': 'هذا البند موقوف.'})
        if attrs.get('spent_on') and attrs['spent_on'] > timezone.localdate():
            raise ValidationError({'spent_on': 'لا يمكن تسجيل مصروف بتاريخ لاحق.'})
        request = self.context.get('request')
        if request is not None and getattr(request, 'stage_scope', None) is not None and not attrs.get('stage'):
            raise ValidationError({'stage': 'اختر المرحلة؛ المصروفات العامة للمدرسة يسجّلها المالك.'})
        return attrs


class EmployeeSerializer(serializers.ModelSerializer):
    advance_balance = serializers.SerializerMethodField()
    stage = serializers.PrimaryKeyRelatedField(queryset=Stage.objects.all(), required=False, allow_null=True)
    stage_name = serializers.CharField(source='stage.name', read_only=True, default='')

    def get_fields(self):
        fields = super().get_fields()
        fields['stage'].queryset = Stage.objects.all()
        fields['account'].queryset = timetable.teachers()
        return fields

    class Meta:
        model = Employee
        extra_kwargs = {'account': {'validators': [UniqueValidator(
            queryset=Employee.objects.all(), message='هذا الحساب مرتبط بموظف آخر.')]}}
        fields = ['id', 'name', 'job_title', 'phone', 'base_salary', 'lesson_rate', 'stage', 'stage_name', 'hired_on', 'is_active',
                  'notes', 'advance_balance', 'account']

    def get_advance_balance(self, obj):
        return money(svc.advance_balance(obj))

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data['base_salary'] = money(obj.base_salary)
        data['lesson_rate'] = money(obj.lesson_rate)
        return data


class SalaryAdvanceSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.name', read_only=True)
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = SalaryAdvance
        fields = ['id', 'employee', 'employee_name', 'amount', 'monthly_deduction', 'given_on', 'method',
                  'method_display', 'notes', 'created_by_name', 'created_at']
        read_only_fields = ['id', 'created_at']

    def get_created_by_name(self, obj):
        return user_name(obj.created_by)

    def to_representation(self, obj):
        data = super().to_representation(obj)
        data['amount'] = money(obj.amount)
        data['monthly_deduction'] = money(obj.monthly_deduction)
        return data

    def validate(self, attrs):
        if attrs['monthly_deduction'] > attrs['amount']:
            raise ValidationError({'monthly_deduction': 'القسط الشهري لا يتجاوز مبلغ السلفة.'})
        if not attrs['employee'].is_active:
            raise ValidationError({'employee': 'الموظف غير نشط.'})
        return attrs


class PayrollLineSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='employee.name', read_only=True)
    job_title = serializers.CharField(source='employee.job_title', read_only=True)

    class Meta:
        model = PayrollLine
        fields = ['id', 'employee', 'employee_name', 'job_title', 'base_salary', 'lessons', 'lesson_rate', 'allowances', 'deductions',
                  'advance_deduction', 'notes']
        read_only_fields = ['id', 'employee']

    def to_representation(self, obj):
        data = super().to_representation(obj)
        for f in ('base_salary', 'lesson_rate', 'lesson_pay', 'allowances', 'deductions', 'advance_deduction'):
            data[f] = money(getattr(obj, f))
        data['net'] = money(obj.net)
        data['paid'] = money(salary_payments.paid(obj))
        data['owed'] = money(salary_payments.owed(obj))
        data['advance_balance'] = money(svc.advance_balance(obj.employee, exclude_run=obj.run))
        return data


class PayrollRunSerializer(serializers.ModelSerializer):
    status_display = serializers.SerializerMethodField()
    paid_method_display = serializers.CharField(source='get_paid_method_display', read_only=True)
    totals = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()
    paid_by_name = serializers.SerializerMethodField()

    class Meta:
        model = PayrollRun
        fields = ['id', 'year', 'month', 'status', 'status_display', 'notes', 'totals', 'created_at',
                  'approved_by_name', 'approved_at', 'paid_by_name', 'paid_on', 'paid_method',
                  'paid_method_display']
        read_only_fields = fields

    def get_status_display(self, obj):
        part = obj.status == PayrollRun.STATUS_APPROVED and any(salary_payments.paid(l) for l in obj.lines.all())
        return 'مصروف جزئياً' if part else obj.get_status_display()

    def get_totals(self, obj):
        return {k: money(v) if k != 'employees' else v for k, v in svc.run_totals(obj).items()}

    def get_approved_by_name(self, obj):
        return user_name(obj.approved_by)

    def get_paid_by_name(self, obj):
        return user_name(obj.paid_by)


# ----------------------------------------------------------------- views

class ExpenseCategoryViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                             viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': MONEY_ROLES, '*': (ADMIN,)}
    owner_only = 'writes'
    serializer_class = ExpenseCategorySerializer

    def get_queryset(self):
        return ExpenseCategory.objects.all()


class ExpenseViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                     viewsets.GenericViewSet):
    """Expenses are entered and listed; never edited or deleted, only voided."""
    permission_classes = [RolePermission]
    role_map = {'void': (ADMIN,), '*': MONEY_ROLES}
    serializer_class = ExpenseSerializer

    def get_queryset(self):
        qs = Expense.objects.select_related('category', 'stage', 'created_by', 'voided_by')
        p = self.request.query_params
        if p.get('from'):
            qs = qs.filter(spent_on__gte=p['from'])
        if p.get('to'):
            qs = qs.filter(spent_on__lte=p['to'])
        if p.get('category'):
            qs = qs.filter(category_id=p['category'])
        if p.get('search'):
            qs = qs.filter(Q(description__icontains=p['search']) | Q(payee__icontains=p['search'])
                           | Q(reference__icontains=p['search']))
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=False)
    def export(self, request):
        """The filtered expenses as an Excel file."""
        params = request.query_params
        return exports.expenses(self.get_queryset(), (params.get('from'), params.get('to')))

    @action(detail=True, methods=['post'])
    def void(self, request, pk=None):
        expense = self.get_object()
        reason = (request.data.get('reason') or '').strip()
        if expense.voided_at:
            raise ValidationError('المصروف ملغى مسبقاً.')
        if not reason:
            raise ValidationError({'reason': 'اذكر سبب الإلغاء.'})
        expense.voided_at = timezone.now()
        expense.voided_by = request.user
        expense.void_reason = reason[:300]
        expense.save()
        return Response(ExpenseSerializer(expense).data)


class EmployeeViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                      mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Employees are deactivated, not deleted, to keep payroll history."""
    permission_classes = [RolePermission]
    role_map = {'*': MONEY_ROLES}
    school_wide = True
    serializer_class = EmployeeSerializer

    def get_queryset(self):
        qs = Employee.objects.prefetch_related('advances')
        if self.request.query_params.get('active') == 'true':
            qs = qs.filter(is_active=True)
        return qs

    @action(detail=False)
    def accounts(self, request):
        """The teachers' accounts an employee can be linked to."""
        return Response([{'id': u.pk, 'name': u.get_full_name() or u.username} for u in timetable.teachers()])


class SalaryAdvanceViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin,
                           viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'destroy': (ADMIN,), '*': MONEY_ROLES}
    school_wide = True
    serializer_class = SalaryAdvanceSerializer

    def get_queryset(self):
        qs = SalaryAdvance.objects.select_related('employee', 'created_by').order_by('-given_on', '-id')
        if self.request.query_params.get('employee'):
            qs = qs.filter(employee_id=self.request.query_params['employee'])
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def destroy(self, request, *args, **kwargs):
        svc.delete_advance(self.get_object())
        return Response(status=status.HTTP_204_NO_CONTENT)


class PayrollRunViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                        mixins.DestroyModelMixin, viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'approve': (ADMIN,), 'reopen': (ADMIN,), 'destroy': (ADMIN,), 'void_payment': (ADMIN,), '*': MONEY_ROLES}
    school_wide = True
    serializer_class = PayrollRunSerializer

    def get_queryset(self):
        return PayrollRun.objects.select_related('approved_by', 'paid_by').prefetch_related('lines__payments')

    def create(self, request, *args, **kwargs):
        try:
            year, month = int(request.data.get('year')), int(request.data.get('month'))
        except (TypeError, ValueError):
            raise ValidationError({'month': 'حدد الشهر والسنة.'})
        run = svc.create_run(year, month, request.user)
        return Response(PayrollRunSerializer(run).data, status=status.HTTP_201_CREATED)

    def retrieve(self, request, *args, **kwargs):
        run = self.get_object()
        lines = run.lines.select_related('employee').prefetch_related('employee__advances', 'payments')
        earlier = salary_payments.arrears(before=run)
        data = PayrollRunSerializer(run).data
        data['lines'] = [
            {**row, 'arrears': money(earlier[row['employee']]['total']) if row['employee'] in earlier else None}
            for row in PayrollLineSerializer(lines, many=True).data]
        payments = SalaryPayment.objects.filter(line__run=run).select_related('line__employee', 'created_by')
        data['payments'] = salary_payments.SalaryPaymentSerializer(payments, many=True).data
        return Response(data)

    def destroy(self, request, *args, **kwargs):
        run = self.get_object()
        if run.status != PayrollRun.STATUS_DRAFT:
            raise ValidationError('لا يُحذف إلا كشف في حالة مسودة.')
        if SalaryPayment.objects.filter(line__run=run).exists():
            raise ValidationError('في هذا الكشف صرف مسجّل ثم أُلغي، فيبقى محفوظاً. عدّل مبالغه بدل حذفه.')
        run.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['patch'], url_path=r'lines/(?P<line_id>\d+)')
    def line(self, request, pk=None, line_id=None):
        line = self._line(line_id)
        serializer = PayrollLineSerializer(line, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        svc.update_line(line, serializer.validated_data)
        return Response(PayrollLineSerializer(line).data)

    @line.mapping.delete
    def delete_line(self, request, pk=None, line_id=None):
        svc.remove_line(self._line(line_id))
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _line(self, line_id):
        try:
            return self.get_object().lines.select_related('employee', 'run').get(pk=line_id)
        except PayrollLine.DoesNotExist:
            raise ValidationError('السطر غير موجود في هذا الكشف.')

    @action(detail=True, methods=['post'])
    def add_employee(self, request, pk=None):
        try:
            employee = Employee.objects.get(pk=request.data.get('employee'), is_active=True)
        except (Employee.DoesNotExist, ValueError, TypeError):
            raise ValidationError({'employee': 'اختر موظفاً نشطاً.'})
        line = svc.add_employee(self.get_object(), employee)
        return Response(PayrollLineSerializer(line).data, status=status.HTTP_201_CREATED)

    @action(detail=True)
    def lessons(self, request, pk=None):
        """The month's lessons of those paid by the lesson; ?off= the days without school, comma-separated."""
        off = [d for d in request.query_params.get('off', '').split(',') if d]
        return Response(lesson_counts.count(self.get_object(), off))

    @lessons.mapping.post
    def fill_lessons(self, request, pk=None):
        off = request.data.get('off') or []
        if not isinstance(off, list):
            raise ValidationError({'error': 'تاريخ يوم العطلة غير صحيح.'})
        run = self.get_object()
        lesson_counts.fill(run, off)
        return Response(lesson_counts.count(run, off))

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        return Response(PayrollRunSerializer(svc.approve(self.get_object(), request.user)).data)

    @action(detail=True, methods=['post'])
    def reopen(self, request, pk=None):
        return Response(PayrollRunSerializer(svc.reopen(self.get_object())).data)

    @action(detail=True, methods=['post'])
    def pay(self, request, pk=None):
        """`amounts` ([{line, amount}]) for part of the salaries; without it everyone gets what is left."""
        data = salary_payments.PayInput(data=request.data)
        data.is_valid(raise_exception=True)
        return self._state(salary_payments.pay(self.get_object(), request.user, **data.validated_data))

    @action(detail=True, methods=['post'], url_path=r'payments/(?P<payment_id>\d+)/void')
    def void_payment(self, request, pk=None, payment_id=None):
        return self._state(salary_payments.void(self.get_object(), payment_id, request.user, request.data.get('reason')))

    @action(detail=False)
    def arrears(self, request):
        people = sorted(salary_payments.arrears().values(), key=lambda p: -p['total'])
        return Response([{**p, 'total': money(p['total'])} for p in people])

    def _state(self, run):
        return Response(PayrollRunSerializer(self.get_queryset().get(pk=run.pk)).data)


class StageReportView(views.APIView):
    """?year=<id> (default current): each stage's figures, school-wide costs and the totals."""
    permission_classes = [RolePermission]
    role_map = {'*': MONEY_ROLES}

    def get(self, request):
        p = request.query_params
        year = AcademicYear.objects.filter(pk=p['year']).first() if p.get('year') else AcademicYear.get_current()
        if year is None:
            raise ValidationError('لا يوجد عام دراسي.')
        data = svc.stage_report(year)

        def fmt(row):
            return {k: (money(v) if k not in ('id', 'name', 'students') else v) for k, v in row.items()}
        data['stages'] = [fmt(r) for r in data['stages']]
        data['general'] = data['general'] and fmt(data['general'])
        data['totals'] = fmt(data['totals'])
        data['year'] = year.name
        return Response(data)


class CashSummaryView(views.APIView):
    """?year=<id> (default current) or ?from=YYYY-MM-DD&to=YYYY-MM-DD."""
    permission_classes = [RolePermission]
    role_map = {'*': MONEY_ROLES}

    def get(self, request):
        p = request.query_params
        try:
            if p.get('from') and p.get('to'):
                start = datetime.date.fromisoformat(p['from'])
                end = datetime.date.fromisoformat(p['to'])
            else:
                year = AcademicYear.objects.filter(pk=p['year']).first() if p.get('year') else AcademicYear.get_current()
                if year is None:
                    raise ValidationError('لا يوجد عام دراسي.')
                start, end = year.start_date, year.end_date
        except ValueError:
            raise ValidationError('تاريخ غير صالح.')
        if end < start:
            raise ValidationError('تاريخ النهاية قبل البداية.')
        data = svc.cash_summary(start, end)

        def m(v):
            return money(v)
        data['months'] = [{k: (m(v) if k != 'month' else v) for k, v in row.items()} for row in data['months']]
        data['totals'] = {k: m(v) for k, v in data['totals'].items()}
        data['exam'] = {k: m(v) for k, v in data['exam'].items()}
        data['by_category'] = [{'name': c['name'], 'total': m(c['total'])} for c in data['by_category']]
        return Response(data)
