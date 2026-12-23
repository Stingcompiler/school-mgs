"""
Paying an approved month's salaries: at once, or in parts as money comes in.

Each amount handed to an employee is a row of its own, never edited, only
voided with a reason. What an approved month still owes is the employee's
arrears; the month closes by itself once nothing is owed.
"""

from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from .models import Payment, PayrollRun, SalaryPayment
from .serializers import money

ZERO = Decimal('0')


def paid(line):
    """What the employee has received of this month (from prefetched `payments`)."""
    return sum((p.amount for p in line.payments.all() if p.voided_at is None), ZERO)


def owed(line):
    return line.net - paid(line)


def _lock(run):
    run = PayrollRun.objects.select_for_update().get(pk=run.pk)
    return run, list(run.lines.select_related('employee').prefetch_related('payments'))


def _settle(run, user):
    """Close the month when nothing is owed, open it again when something is."""
    lines = list(run.lines.prefetch_related('payments'))
    live = [p for line in lines for p in line.payments.all() if p.voided_at is None]
    if any(owed(line) > 0 for line in lines):
        run.status, run.paid_by, run.paid_on, run.paid_method = PayrollRun.STATUS_APPROVED, None, None, ''
    else:
        methods = {p.method for p in live}
        run.status, run.paid_by = PayrollRun.STATUS_PAID, user
        run.paid_on = max((p.paid_on for p in live), default=timezone.localdate())
        run.paid_method = methods.pop() if len(methods) == 1 else ''
    run.save()


@transaction.atomic
def pay(run, user, amounts=None, paid_on=None, method='cash', attempt=None):
    """`amounts`: {line id: amount}; None pays everyone what is left."""
    run, lines = _lock(run)
    # The same press sent twice over a slow connection.
    if attempt and SalaryPayment.objects.filter(attempt=attempt, line__run=run).exists():
        return run
    if run.status != PayrollRun.STATUS_APPROVED:
        raise ValidationError('يُصرف الكشف بعد اعتماده.' if run.status == PayrollRun.STATUS_DRAFT else 'صُرف هذا الكشف كاملاً.')
    if method not in dict(Payment.METHODS):
        raise ValidationError({'method': 'طريقة غير معروفة.'})
    if amounts is None:
        amounts = {line.pk: owed(line) for line in lines if owed(line) > 0}
    elif set(amounts) - {line.pk for line in lines}:
        raise ValidationError('تغيّر الكشف. حدّث الصفحة ثم أعد التسجيل.')
    elif not amounts:
        raise ValidationError('اكتب مبلغاً لموظف واحد على الأقل.')
    for line in lines:
        if amounts.get(line.pk, ZERO) > owed(line):
            raise ValidationError(f'{line.employee.name}: المبلغ أكبر من المتبقي له ({owed(line):,.0f}).')
    SalaryPayment.objects.bulk_create([
        SalaryPayment(line_id=pk, amount=amount, paid_on=paid_on or timezone.localdate(), method=method,
                      attempt=attempt, created_by=user) for pk, amount in amounts.items()])
    _settle(run, user)
    return run


@transaction.atomic
def void(run, payment_id, user, reason):
    reason = str(reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'اذكر سبب الإلغاء.'})
    run, _ = _lock(run)
    payment = SalaryPayment.objects.filter(line__run=run, pk=payment_id, voided_at=None).first()
    if payment is None:
        raise ValidationError('هذا الصرف غير موجود أو أُلغي من قبل. حدّث الصفحة.')
    payment.voided_at, payment.voided_by, payment.void_reason = timezone.now(), user, reason[:300]
    payment.save(update_fields=['voided_at', 'voided_by', 'void_reason'])
    _settle(run, user)
    return run


def arrears(before=None):
    """What approved months still owe, by employee; `before` a run: of the months earlier than it."""
    people = {}
    runs = PayrollRun.objects.filter(status=PayrollRun.STATUS_APPROVED).order_by('year', 'month')
    for run in runs.prefetch_related('lines__employee', 'lines__payments'):
        if before is not None and (run.year, run.month) >= (before.year, before.month):
            continue
        for line in run.lines.all():
            left = owed(line)
            if left > 0:
                person = people.setdefault(line.employee_id, {
                    'employee': line.employee_id, 'name': line.employee.name, 'total': ZERO, 'months': []})
                person['total'] += left
                person['months'].append({'run': run.pk, 'year': run.year, 'month': run.month, 'owed': money(left)})
    return people


class SalaryPaymentSerializer(serializers.ModelSerializer):
    employee_name = serializers.CharField(source='line.employee.name')
    method_display = serializers.CharField(source='get_method_display')
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = SalaryPayment
        fields = ['id', 'line', 'employee_name', 'amount', 'paid_on', 'method_display', 'created_by', 'voided_at', 'void_reason']

    def get_created_by(self, obj):
        from .finance_views import user_name
        return user_name(obj.created_by)


class PayInput(serializers.Serializer):
    class Amount(serializers.Serializer):
        line = serializers.IntegerField()
        amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))

    paid_on = serializers.DateField(required=False, allow_null=True)
    method = serializers.CharField(required=False, default='cash')
    attempt = serializers.UUIDField(required=False, allow_null=True)
    amounts = Amount(many=True, required=False, allow_null=True)

    def validate_paid_on(self, value):
        if value and value > timezone.localdate():
            raise ValidationError('تاريخ الصرف لا يكون بعد اليوم.')
        return value

    def validate_amounts(self, value):
        if value is None:
            return None
        amounts = {row['line']: row['amount'] for row in value}
        if len(amounts) != len(value):
            raise ValidationError('تكرر موظف في القائمة.')
        return amounts
