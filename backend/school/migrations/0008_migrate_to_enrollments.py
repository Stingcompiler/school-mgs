"""
Moves the single-year data model into academic years and enrollments.

- Seeds the Sudanese grade ladder (KG 2, primary 6, intermediate 3,
  secondary 3). Only the three secondary grades the academy used so far
  are active; the others can be switched on from the settings screen.
- Creates one academic year for the existing data, named from the date
  of the earliest student or payment (July starts a new year), or today
  when there is no data. It is marked current and can be renamed later.
- Gives every student an enrollment in that year with their old grade and
  specialization, and a fee plan of 5 x 100,000 per grade (the amounts the
  code assumed until now) with the matching five charges.
- Converts each old installment into a payment allocated to the charge
  with the same number; anything above that charge spills over to the
  other charges, and anything above the 500,000 total stays as credit.
- Links every existing receipt to its new payment. Receipt numbers and
  printed figures are kept unchanged.
"""

import datetime
from decimal import Decimal

from django.db import migrations
from django.db.models import Min
from django.utils import timezone

OLD_INSTALLMENT_AMOUNT = Decimal('100000')
OLD_INSTALLMENT_COUNT = 5

GRADES = [
    # (stage, name, order, has_specialization, is_active, old academic_level)
    ('kg', 'الروضة الأولى', 1, False, False, None),
    ('kg', 'الروضة الثانية', 2, False, False, None),
    ('primary', 'الصف الأول الابتدائي', 11, False, False, None),
    ('primary', 'الصف الثاني الابتدائي', 12, False, False, None),
    ('primary', 'الصف الثالث الابتدائي', 13, False, False, None),
    ('primary', 'الصف الرابع الابتدائي', 14, False, False, None),
    ('primary', 'الصف الخامس الابتدائي', 15, False, False, None),
    ('primary', 'الصف السادس الابتدائي', 16, False, False, None),
    ('intermediate', 'الصف الأول المتوسط', 21, False, False, None),
    ('intermediate', 'الصف الثاني المتوسط', 22, False, False, None),
    ('intermediate', 'الصف الثالث المتوسط', 23, False, False, None),
    ('secondary', 'الصف الأول الثانوي', 31, False, True, 1),
    ('secondary', 'الصف الثاني الثانوي', 32, False, True, 2),
    ('secondary', 'الصف الثالث الثانوي', 33, True, True, 3),
]

INSTALLMENT_NAMES = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس']


def year_bounds(reference_date):
    start_year = reference_date.year if reference_date.month >= 7 else reference_date.year - 1
    return (
        f'{start_year}-{start_year + 1}',
        datetime.date(start_year, 7, 1),
        datetime.date(start_year + 1, 6, 30),
    )


def forwards(apps, schema_editor):
    Student = apps.get_model('school', 'Student')
    Installment = apps.get_model('school', 'Installment')
    Receipt = apps.get_model('school', 'Receipt')
    AcademicYear = apps.get_model('school', 'AcademicYear')
    GradeLevel = apps.get_model('school', 'GradeLevel')
    Enrollment = apps.get_model('school', 'Enrollment')
    FeePlan = apps.get_model('school', 'FeePlan')
    FeePlanItem = apps.get_model('school', 'FeePlanItem')
    Charge = apps.get_model('school', 'Charge')
    Payment = apps.get_model('school', 'Payment')
    PaymentAllocation = apps.get_model('school', 'PaymentAllocation')

    grade_by_old_level = {}
    for stage, name, order, has_spec, active, old_level in GRADES:
        grade = GradeLevel.objects.create(
            stage=stage, name=name, order=order,
            has_specialization=has_spec, is_active=active,
        )
        if old_level:
            grade_by_old_level[old_level] = grade

    dates = [
        d for d in (
            Student.objects.aggregate(m=Min('created_at'))['m'],
            Installment.objects.aggregate(m=Min('payment_date'))['m'],
        ) if d is not None
    ]
    reference = timezone.localtime(min(dates)).date() if dates else timezone.localdate()
    name, start, end = year_bounds(reference)
    year = AcademicYear.objects.create(name=name, start_date=start, end_date=end, is_current=True)

    for grade in grade_by_old_level.values():
        plan = FeePlan.objects.create(academic_year=year, grade_level=grade)
        for i in range(OLD_INSTALLMENT_COUNT):
            FeePlanItem.objects.create(
                plan=plan, kind='tuition', installment_number=i + 1,
                description=f'القسط {INSTALLMENT_NAMES[i]}', amount=OLD_INSTALLMENT_AMOUNT,
            )

    for student in Student.objects.all().iterator():
        enrollment = Enrollment.objects.create(
            student=student,
            academic_year=year,
            grade_level=grade_by_old_level.get(student.academic_level, grade_by_old_level[1]),
            specialization=student.specialization,
            status='active',
        )
        charges = {}
        for i in range(OLD_INSTALLMENT_COUNT):
            charges[i + 1] = Charge.objects.create(
                enrollment=enrollment, kind='tuition', installment_number=i + 1,
                description=f'القسط {INSTALLMENT_NAMES[i]}', amount=OLD_INSTALLMENT_AMOUNT,
            )
        outstanding = {n: c.amount for n, c in charges.items()}

        for inst in Installment.objects.filter(student=student).order_by('payment_date', 'id'):
            payment = Payment.objects.create(
                enrollment=enrollment, amount=inst.amount, method='cash',
                paid_at=inst.payment_date,
                notes=f'منقول من القسط رقم {inst.installment_number} في النظام السابق',
            )
            # Same-numbered charge first, then the others in order.
            order = [inst.installment_number] + [
                n for n in sorted(charges) if n != inst.installment_number
            ]
            left = inst.amount
            for n in order:
                if left <= 0:
                    break
                take = min(left, outstanding[n])
                if take > 0:
                    PaymentAllocation.objects.create(payment=payment, charge=charges[n], amount=take)
                    outstanding[n] -= take
                    left -= take
            Receipt.objects.filter(installment_id=inst.id).update(payment=payment)


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0007_enrollments_fees_roles'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
