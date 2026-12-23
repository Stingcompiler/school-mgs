"""
Expenses, salary advances, monthly payroll and the cash summary.
"""

import datetime
from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import ExpressionWrapper, F, Q, Sum
from django.db.models.functions import TruncMonth
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from . import salary_payments, services
from .models import (
    EXAM_FEE, Charge, Employee, Enrollment, ExamRemittance, Expense, Payment, PaymentAllocation, PayrollLine,
    PayrollRun, SalaryAdvance, SalaryPayment, Stage,
)
from .tenancy import current_stages, viewing_stages

ZERO = Decimal('0')
COUNTED = (PayrollRun.STATUS_APPROVED, PayrollRun.STATUS_PAID)


# ------------------------------------------------------------- advances

def repaid(employee, exclude_run=None):
    """Advance deductions taken in approved or paid payrolls."""
    lines = PayrollLine.objects.filter(employee=employee, run__status__in=COUNTED)
    if exclude_run is not None:
        lines = lines.exclude(run=exclude_run)
    return lines.aggregate(s=Sum('advance_deduction'))['s'] or ZERO


def advance_balance(employee, exclude_run=None):
    given = employee.advances.aggregate(s=Sum('amount'))['s'] or ZERO
    return given - repaid(employee, exclude_run)


def suggested_deduction(employee):
    """
    Repayments go to the oldest advances first; each advance still open
    asks for its monthly installment (or what is left of it).
    """
    paid = repaid(employee)
    total = ZERO
    for advance in employee.advances.all():
        covered = min(paid, advance.amount)
        paid -= covered
        remaining = advance.amount - covered
        if remaining > 0:
            total += min(remaining, advance.monthly_deduction)
    return total


@transaction.atomic
def delete_advance(advance):
    """An advance entered by mistake can go only if repayments don't exceed what is left."""
    employee = Employee.objects.select_for_update().get(pk=advance.employee_id)
    if advance_balance(employee) - advance.amount < 0:
        raise ValidationError('بدأ خصم هذه السلفة من الرواتب؛ لا يمكن حذفها.')
    advance.delete()


# -------------------------------------------------------------- payroll

def _line_for(run, employee):
    return PayrollLine(
        run=run, employee=employee, base_salary=employee.base_salary, lesson_rate=employee.lesson_rate,
        advance_deduction=suggested_deduction(employee),
    )


@transaction.atomic
def create_run(year, month, user):
    if not 1 <= month <= 12:
        raise ValidationError({'month': 'شهر غير صالح.'})
    if not 2000 <= year <= 2100:
        raise ValidationError({'year': 'سنة غير صالحة. اكتبها بأربعة أرقام، مثل 2026.'})
    if PayrollRun.objects.filter(year=year, month=month).exists():
        raise ValidationError({'month': 'يوجد كشف رواتب لهذا الشهر.'})
    run = PayrollRun.objects.create(year=year, month=month, created_by=user)
    employees = Employee.objects.filter(is_active=True)
    if not employees.exists():
        raise ValidationError('لا يوجد موظفون نشطون. أضفهم أولاً.')
    PayrollLine.objects.bulk_create([_line_for(run, e) for e in employees])
    return run


def _require_draft(run):
    if run.status != PayrollRun.STATUS_DRAFT:
        raise ValidationError('لا يُعدَّل الكشف إلا وهو مسودة.')


def validate_line(line):
    if line.net < 0:
        raise ValidationError(f'{line.employee.name}: الخصومات أكبر من الراتب.')
    balance = advance_balance(line.employee, exclude_run=line.run)
    if line.advance_deduction > balance:
        raise ValidationError(
            f'{line.employee.name}: خصم السلفة أكبر من رصيدها المتبقي ({balance:,.0f}).'
        )


@transaction.atomic
def update_line(line, data):
    run = PayrollRun.objects.select_for_update().get(pk=line.run_id)
    _require_draft(run)
    for field in ('base_salary', 'lessons', 'lesson_rate', 'allowances', 'deductions', 'advance_deduction', 'notes'):
        if field in data:
            setattr(line, field, data[field])
    validate_line(line)
    line.save()
    return line


@transaction.atomic
def add_employee(run, employee):
    run = PayrollRun.objects.select_for_update().get(pk=run.pk)
    _require_draft(run)
    if run.lines.filter(employee=employee).exists():
        raise ValidationError('الموظف موجود في الكشف.')
    line = _line_for(run, employee)
    line.save()
    return line


@transaction.atomic
def remove_line(line):
    run = PayrollRun.objects.select_for_update().get(pk=line.run_id)
    _require_draft(run)
    if line.payments.exists():  # voided ones: kept on record
        raise ValidationError('سُجّل لهذا الموظف صرف ثم أُلغي، فلا يُزال من الكشف. اجعل راتبه صفراً إن لم يستحق شيئاً.')
    line.delete()


@transaction.atomic
def approve(run, user):
    run = PayrollRun.objects.select_for_update().get(pk=run.pk)
    _require_draft(run)
    if not run.lines.exists():
        raise ValidationError('الكشف فارغ.')
    # Balances may have changed since the lines were edited.
    for line in run.lines.select_related('employee'):
        Employee.objects.select_for_update().get(pk=line.employee_id)
        validate_line(line)
    run.status = PayrollRun.STATUS_APPROVED
    run.approved_by = user
    run.approved_at = timezone.now()
    run.save()
    return run


@transaction.atomic
def reopen(run):
    run = PayrollRun.objects.select_for_update().get(pk=run.pk)
    if run.status != PayrollRun.STATUS_APPROVED:
        raise ValidationError('يُعاد للمسودة الكشف المعتمد غير المصروف فقط.')
    if SalaryPayment.objects.filter(line__run=run, voided_at=None).exists():
        raise ValidationError('صُرف جزء من هذا الكشف. ألغِ ما صُرف أولاً ثم أعده لمسودة.')
    run.status = PayrollRun.STATUS_DRAFT
    run.approved_by = None
    run.approved_at = None
    run.save()
    return run


def run_totals(run):
    lines = list(run.lines.all())
    return {
        'employees': len(lines),
        'base_salary': sum((l.base_salary for l in lines), ZERO),
        'lesson_pay': sum((l.lesson_pay for l in lines), ZERO),
        'allowances': sum((l.allowances for l in lines), ZERO),
        'deductions': sum((l.deductions for l in lines), ZERO),
        'advance_deduction': sum((l.advance_deduction for l in lines), ZERO),
        'net': sum((l.net for l in lines), ZERO),
        'paid': sum((salary_payments.paid(l) for l in lines), ZERO),
    }


# --------------------------------------------------------------- summary

def cash_summary(start, end):
    """
    Money in and out per month between two dates (inclusive), on a cash
    basis: fee payments in; expenses, advances given and salaries handed
    over out. Salaries are counted in the month they were paid.
    Exam fees collected for the authority and handed on to it are apart.
    """
    months = defaultdict(lambda: {'income': ZERO, 'expenses': ZERO, 'salaries': ZERO, 'advances': ZERO})

    def key(d):
        return f'{d.year:04d}-{d.month:02d}'

    start_dt = timezone.make_aware(datetime.datetime.combine(start, datetime.time.min))
    end_dt = timezone.make_aware(datetime.datetime.combine(end, datetime.time.max))
    for row in Payment.objects.filter(paid_at__range=(start_dt, end_dt), voided_at__isnull=True).annotate(
            m=TruncMonth('paid_at')).values('m').annotate(s=Sum('amount')):
        months[key(row['m'])]['income'] += row['s']
    exam_in = ZERO
    for row in PaymentAllocation.objects.filter(
            charge__kind=EXAM_FEE, payment__paid_at__range=(start_dt, end_dt), payment__voided_at__isnull=True,
    ).order_by().annotate(m=TruncMonth('payment__paid_at')).values('m').annotate(s=Sum('amount')):
        months[key(row['m'])]['income'] -= row['s']
        exam_in += row['s']
    exam_out = _sum(ExamRemittance.objects.filter(paid_on__range=(start, end), voided_at__isnull=True))

    expenses = Expense.objects.filter(spent_on__range=(start, end), voided_at__isnull=True)
    for row in expenses.annotate(m=TruncMonth('spent_on')).values('m').annotate(s=Sum('amount')):
        months[key(row['m'])]['expenses'] += row['s']

    for row in SalaryAdvance.objects.filter(given_on__range=(start, end)).annotate(
            m=TruncMonth('given_on')).values('m').annotate(s=Sum('amount')):
        months[key(row['m'])]['advances'] += row['s']

    for row in SalaryPayment.objects.filter(voided_at__isnull=True, paid_on__range=(start, end)).order_by().annotate(
            m=TruncMonth('paid_on')).values('m').annotate(s=Sum('amount')):
        months[key(row['m'])]['salaries'] += row['s']

    rows = []
    for month in sorted(months):
        m = months[month]
        out = m['expenses'] + m['salaries'] + m['advances']
        rows.append({'month': month, **m, 'total_out': out, 'net': m['income'] - out})

    by_category = list(
        expenses.values('category__name').annotate(total=Sum('amount')).order_by('-total')
    )
    totals = {k: sum((r[k] for r in rows), ZERO)
              for k in ('income', 'expenses', 'salaries', 'advances', 'total_out', 'net')}
    return {
        'start': start, 'end': end, 'months': rows, 'totals': totals,
        'exam': {'collected': exam_in, 'remitted': exam_out, 'held': exam_in - exam_out},
        'by_category': [{'name': c['category__name'], 'total': c['total']} for c in by_category],
    }


# ---------------------------------------------------------- stage report

def _sum(qs, field='amount'):
    return qs.aggregate(s=Sum(field))['s'] or ZERO


def _salaries(start, end, **of):
    return _sum(SalaryPayment.objects.filter(voided_at__isnull=True, paid_on__range=(start, end), **of))


def _stage_figures(year, start, end):
    """The figures of what the current stage scope shows, without exam fees (not the school's money)."""
    enrollments = Enrollment.objects.filter(academic_year=year)
    billed = _sum(Charge.objects.filter(enrollment__academic_year=year).exclude(kind=EXAM_FEE).annotate(
        net=ExpressionWrapper(F('amount') - F('discount'), output_field=Charge._meta.get_field('amount'))), 'net')
    allocated = _sum(PaymentAllocation.objects.filter(charge__enrollment__academic_year=year)
                     .exclude(charge__kind=EXAM_FEE))
    payments = Payment.objects.filter(enrollment__academic_year=year, voided_at__isnull=True)
    collected = _sum(payments) - services.exam_part(payments)
    expenses = _sum(Expense.objects.filter(spent_on__range=(start, end), voided_at__isnull=True))
    salaries = _salaries(start, end)
    advances = _sum(SalaryAdvance.objects.filter(given_on__range=(start, end)))
    return {
        'students': enrollments.exclude(
            status__in=[Enrollment.STATUS_WITHDRAWN, Enrollment.STATUS_TRANSFERRED]).count(),
        'billed': billed, 'collected': collected, 'outstanding': billed - allocated,
        'expenses': expenses, 'salaries': salaries, 'advances': advances,
        'net': collected - expenses - salaries - advances,
    }


def stage_report(year):
    """
    The school year by stage: students, fees and money out for each stage
    the viewer sees, then (for a whole-school view) what was spent for the
    school as a whole, kept apart and not shared out between stages.
    """
    start, end = year.start_date, year.end_date
    whole_school = current_stages() is None
    rows = []
    stages = Stage.objects.filter(  # the open stages, and closed ones that still had students that year
        Q(is_active=True) | Q(grades__enrollments__academic_year=year)).distinct().order_by('order', 'id')
    for stage in stages:
        with viewing_stages({stage.id}):
            rows.append({'id': stage.id, 'name': stage.name, **_stage_figures(year, start, end)})
    general = None
    if whole_school:
        expenses = _sum(Expense.objects.filter(stage__isnull=True, spent_on__range=(start, end),
                                               voided_at__isnull=True))
        salaries = _salaries(start, end, line__employee__stage__isnull=True)
        advances = _sum(SalaryAdvance.objects.filter(employee__stage__isnull=True, given_on__range=(start, end)))
        general = {'expenses': expenses, 'salaries': salaries, 'advances': advances,
                   'net': -(expenses + salaries + advances)}
    keys = ('students', 'billed', 'collected', 'outstanding', 'expenses', 'salaries', 'advances', 'net')
    totals = {k: sum((r[k] for r in rows), ZERO if k != 'students' else 0) for k in keys}
    if general:
        for k in ('expenses', 'salaries', 'advances', 'net'):
            totals[k] += general[k]
    return {'start': start, 'end': end, 'stages': rows, 'general': general, 'totals': totals}
