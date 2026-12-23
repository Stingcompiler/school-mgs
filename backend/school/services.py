"""
Business operations that touch several models at once. Each runs in a
single transaction so a failure never leaves half an operation behind.
"""

import datetime
from decimal import Decimal

from django.db import transaction
from django.db.models import F, Max, Sum
from django.utils import timezone

from . import joining
from .arabic import latin_digits
from rest_framework.exceptions import ValidationError

from .models import (
    EXAM_FEE, AcademicYear, CertificateCandidate, Charge, Enrollment, Exam, FeePlan, GradeLevel, Payment,
    PaymentAllocation, PendingTransfer, Receipt, School, Section,
)


KEEP = object()  # an argument left out, where None means «no class»


# ---------------------------------------------------------------- charges

def generate_charges(enrollment, user=None):
    """
    Create the enrollment's charges from the fee plan of its year and grade.
    Returns the number of charges created (0 when no plan exists).
    """
    plan = FeePlan.objects.filter(
        academic_year=enrollment.academic_year, grade_level=enrollment.grade_level
    ).prefetch_related('items').first()
    if plan is None:
        return 0
    created = 0
    for item in plan.items.all():
        Charge.objects.create(
            enrollment=enrollment,
            kind=item.kind,
            description=item.description,
            installment_number=item.installment_number,
            created_by=user,
            **joining.terms_of(enrollment, item.kind, item.amount, item.due_date),
        )
        created += 1
    return created


def charge_paid(charge):
    return charge.allocations.aggregate(s=Sum('amount'))['s'] or Decimal('0')


def exam_part(payments):
    """How much of these payments went to exam fees: held for the authority, not the school's income."""
    return PaymentAllocation.objects.filter(payment__in=payments.order_by(), charge__kind=EXAM_FEE).aggregate(
        s=Sum('amount'))['s'] or Decimal('0')


# ------------------------------------------------------------- enrollment

def validate_specialization(grade_level, specialization):
    if not grade_level.has_specialization and specialization not in (None, '', 'Gen'):
        raise ValidationError({'specialization': 'هذا الصف لا يتضمن تخصصاً.'})
    return specialization or 'Gen'


def validate_section(grade_level, section):
    if section is not None and (section.grade_level_id != grade_level.pk or not section.is_active):
        raise ValidationError({'section': f'هذا الفصل ليس من فصول {grade_level.name}. اختر فصلاً آخر.'})
    return section


@transaction.atomic
def enroll(student, academic_year, grade_level, specialization='Gen', user=None, section=None, joined_on=None):
    """
    Register a student for a year and create that year's charges. `joined_on`:
    the student came after the year began.
    """
    if not grade_level.is_active:
        raise ValidationError({'grade_level': 'هذا الصف غير مفعّل في المدرسة.'})
    if Enrollment.objects.filter(student=student, academic_year=academic_year).exists():
        raise ValidationError({'academic_year': 'الطالب مقيد بالفعل في هذا العام.'})
    enrollment = Enrollment(
        student=student,
        academic_year=academic_year,
        grade_level=grade_level,
        specialization=validate_specialization(grade_level, specialization),
        section=validate_section(grade_level, section),
    )
    if joined_on:
        joining.set_terms(enrollment, joined_on, joining.AUTO if student.school.late_joiners_by_month else None)
    enrollment.save()
    generate_charges(enrollment, user)
    return enrollment


@transaction.atomic
def change_enrollment_grade(enrollment, grade_level, specialization, user=None, section=KEEP):
    """
    Correct the grade, class or specialization of an enrollment. A student
    moved to another grade leaves their class. When the grade
    changes, its charges are rebuilt from the new grade's plan, which is
    only allowed while nothing has been paid on them.
    """
    specialization = validate_specialization(grade_level, specialization)
    moved = grade_level.pk != enrollment.grade_level_id
    if section is KEEP:
        section = None if moved else enrollment.section
    elif moved or section != enrollment.section:
        validate_section(grade_level, section)
    if moved:
        if not grade_level.is_active:
            raise ValidationError({'grade_level': 'هذا الصف غير مفعّل في المدرسة.'})
        if enrollment.payments.exists():
            raise ValidationError({
                'grade_level': 'لا يمكن تغيير الصف بعد تسجيل مدفوعات لهذا العام. '
                               'عدّل المطالبات المالية من شاشة الطالب بدلاً من ذلك.'
            })
        if CertificateCandidate.objects.filter(enrollment=enrollment).exists():
            raise ValidationError({
                'grade_level': 'سُجّل الطالب لامتحان الشهادة في صفه الحالي. ألغِ تسجيله من «مرشحو الشهادات» أولاً.'
            })
        enrollment.charges.filter(transport_month=None).delete()  # a month on the bus is owed in any grade
        enrollment.grade_level = grade_level
        enrollment.specialization = specialization
        enrollment.section = section
        enrollment.save()
        generate_charges(enrollment, user)
    elif specialization != enrollment.specialization or section != enrollment.section:
        enrollment.specialization = specialization
        enrollment.section = section
        enrollment.save(update_fields=['specialization', 'section', 'updated_at'])
    return enrollment


@transaction.atomic
def assign_sections(wanted):
    """Put enrollments in classes ({enrollment id: section id or None}); returns how many changed."""
    enrollments = {e.pk: e for e in Enrollment.objects.select_for_update(of=('self',))
                   .select_related('grade_level').filter(pk__in=wanted)}
    sections = {s.pk: s for s in Section.objects.filter(pk__in=[s for s in wanted.values() if s])}
    if len(enrollments) != len(wanted) or any(s and s not in sections for s in wanted.values()):
        raise ValidationError({'error': 'تغيّرت القائمة بعد أن فتحتها. أعد تحميل الصفحة ثم وزّع من جديد.'})
    changed = 0
    for pk, enrollment in enrollments.items():
        if enrollment.section_id != wanted[pk]:
            enrollment.section = validate_section(enrollment.grade_level, sections.get(wanted[pk]))
            enrollment.save(update_fields=['section', 'updated_at'])
            changed += 1
    return changed


CLOSING_DECISIONS = {
    Enrollment.STATUS_PROMOTED, Enrollment.STATUS_REPEATED, Enrollment.STATUS_GRADUATED,
    Enrollment.STATUS_TRANSFERRED, Enrollment.STATUS_WITHDRAWN,
}


@transaction.atomic
def close_enrollment(enrollment, decision, next_year=None, grade_level=None,
                     specialization=None, notes='', user=None):
    """
    Record the end-of-year decision for an enrollment. For promotion or
    repetition a new enrollment is opened in `next_year`. The old
    enrollment keeps its charges, payments and receipts untouched.
    """
    enrollment = Enrollment.objects.select_for_update().get(pk=enrollment.pk)
    if decision not in CLOSING_DECISIONS:
        raise ValidationError({'decision': 'قرار غير معروف.'})
    if enrollment.status != Enrollment.STATUS_ACTIVE:
        raise ValidationError({'decision': 'تم اتخاذ قرار لهذا القيد مسبقاً.'})

    new_enrollment = None
    if decision in (Enrollment.STATUS_PROMOTED, Enrollment.STATUS_REPEATED):
        if next_year is None:
            raise ValidationError({'next_year': 'اختر العام الدراسي الجديد.'})
        if next_year.start_date <= enrollment.academic_year.start_date:
            raise ValidationError({'next_year': 'العام الجديد يجب أن يكون بعد عام القيد الحالي.'})
        if grade_level is None:
            if decision == Enrollment.STATUS_REPEATED:
                grade_level = enrollment.grade_level
            else:
                grade_level = enrollment.grade_level.next_level()
                if grade_level is None:
                    raise ValidationError({
                        'decision': 'لا يوجد صف أعلى مفعّل؛ اختر «متخرج» أو فعّل الصف التالي من الإعدادات.'
                    })
        if specialization is None:
            specialization = enrollment.specialization if grade_level.has_specialization else 'Gen'
        # «أ» goes on to «أ», when the next grade has a class of that name.
        # The next grade may be in a stage this account does not see.
        section = Section._base_manager.filter(
            grade_level=grade_level, name=enrollment.section.name, is_active=True).first() if enrollment.section else None
        new_enrollment = enroll(enrollment.student, next_year, grade_level, specialization, user, section)

    enrollment.status = decision
    if notes:
        enrollment.notes = (enrollment.notes + '\n' + notes).strip()
    enrollment.save(update_fields=['status', 'notes', 'updated_at'])
    return new_enrollment


def promotion_review(year):
    """
    What the final exams say about the students still to be moved from `year`:
    who failed, and how many have no approved final result. Each student is
    judged by the latest approved or published final exam that is complete for
    them, so a second-round exam replaces the first.
    """
    from .exams import compute_results
    waiting = list(Enrollment.objects.filter(academic_year=year, status=Enrollment.STATUS_ACTIVE)
                   .select_related('grade_level', 'section', 'student').order_by('grade_level__order', 'student__name'))
    by_grade = {}
    for enrollment in waiting:
        by_grade.setdefault(enrollment.grade_level_id, []).append(enrollment)
    results = {}
    finals = (Exam.objects.filter(academic_year=year, kind='final', grade_level__in=by_grade,
                                  status__in=(Exam.STATUS_APPROVED, Exam.STATUS_PUBLISHED))
              .select_related('grade_level').order_by(F('exam_date').desc(nulls_last=True), '-created_at'))
    for exam in finals:
        undecided = [e for e in by_grade[exam.grade_level_id] if e.pk not in results]
        for row in compute_results(exam, undecided)[1] if undecided else ():
            if row['outcome'] != 'incomplete' and row['percentage'] is not None:
                results[row['enrollment']] = (exam, row)
    failed = []
    for enrollment in waiting:
        exam, row = results.get(enrollment.pk, (None, None))
        if row and row['outcome'] == 'failed':
            failed.append({
                'enrollment': enrollment.pk, 'student': enrollment.student_id,
                'student_name': enrollment.student.name, 'student_code': enrollment.student.student_code,
                'grade': enrollment.class_name, 'exam': exam.name,
                'failed_subjects': row['failed_subjects'],
            })
    # Entering a grade split into tracks with none chosen: they get no track subjects.
    next_grades = {e.grade_level_id: e.grade_level for e in waiting}
    next_grades = {pk: grade.next_level() for pk, grade in next_grades.items()}
    without_track = sum(1 for e in waiting if e.specialization == 'Gen'
                        and next_grades[e.grade_level_id] and next_grades[e.grade_level_id].has_specialization)
    return {'waiting': len(waiting), 'without_result': len(waiting) - len(results),
            'without_track': without_track, 'failed': failed}


@transaction.atomic
def promote_all(from_year, to_year, user=None, decisions=None):
    """
    Year-end rollover: every still-active enrollment of `from_year` moves
    to the next grade in `to_year`, or graduates from the top grade.
    Students already decided individually (repeat, withdraw...) are left
    as they are. A student who failed the final exam is held back, undecided,
    unless `decisions` ({enrollment id: 'promoted' or 'repeated'}) says
    what the school chose.
    """
    decisions = decisions or {}
    if to_year.start_date <= from_year.start_date:
        raise ValidationError({'to_year': 'العام الجديد يجب أن يكون بعد العام الحالي.'})
    counts = {'promoted': 0, 'graduated': 0, 'repeated': 0, 'held': 0, 'skipped': 0}
    failed = {row['enrollment'] for row in promotion_review(from_year)['failed']}
    active = Enrollment.objects.filter(
        academic_year=from_year, status=Enrollment.STATUS_ACTIVE
    ).select_related('grade_level', 'section', 'student')
    for enrollment in active:
        if Enrollment.objects.filter(student=enrollment.student, academic_year=to_year).exists():
            counts['skipped'] += 1
            continue
        decision = decisions.get(enrollment.pk)
        if decision == Enrollment.STATUS_REPEATED:
            close_enrollment(enrollment, Enrollment.STATUS_REPEATED, next_year=to_year, user=user)
            counts['repeated'] += 1
        elif enrollment.pk in failed and decision != Enrollment.STATUS_PROMOTED:
            counts['held'] += 1
        elif enrollment.grade_level.next_level() is None:
            close_enrollment(enrollment, Enrollment.STATUS_GRADUATED, user=user)
            counts['graduated'] += 1
        else:
            close_enrollment(enrollment, Enrollment.STATUS_PROMOTED, next_year=to_year, user=user)
            counts['promoted'] += 1
    return counts


# ---------------------------------------------------------------- payment

@transaction.atomic
def discount_tuition(enrollment, percent, reason, user=None):
    """
    Set a percentage discount on each tuition charge of the enrollment
    (replacing any earlier discount on them). A charge already partly paid
    keeps at least what was paid: its discount is limited, and the result
    says how many were limited.
    """
    if not (Decimal('0') < percent <= Decimal('100')):
        raise ValidationError({'percent': 'النسبة أكبر من صفر وحتى 100.'})
    if not (reason or '').strip():
        raise ValidationError({'reason': 'اذكر سبب الخصم (مثلاً: منحة أخوة).'})
    # Same lock as record_payment, so a payment cannot land between reading
    # what was paid and saving the discount.
    enrollment = Enrollment.objects.select_for_update().get(pk=enrollment.pk)
    charges = list(Charge.objects.select_for_update().filter(enrollment=enrollment, kind='tuition'))
    if not charges:
        raise ValidationError({'percent': 'لا توجد أقساط دراسية على هذا القيد.'})
    paid = {row['charge_id']: row['s'] for row in PaymentAllocation.objects.filter(charge__in=charges)
            .values('charge_id').annotate(s=Sum('amount'))}
    limited, total = 0, Decimal('0')
    for c in charges:
        wanted = (c.amount * percent / 100).quantize(Decimal('0.01'))
        allowed = c.amount - (paid.get(c.pk) or Decimal('0'))
        c.discount = min(wanted, allowed)
        limited += c.discount < wanted
        c.discount_reason = f'{reason.strip()} ({percent.normalize():f}%)'[:300]
        c.save(update_fields=['discount', 'discount_reason'])
        total += c.discount
    release_uniform_and_books(enrollment)
    return {'charges': len(charges), 'limited': limited, 'total_discount': total}


def _outstanding_charges(enrollment):
    charges = list(
        enrollment.charges.annotate(
            paid_sum=Sum('allocations__amount')
        ).order_by(F('due_date').asc(nulls_last=True), 'installment_number', 'id')
    )
    result = []
    for c in charges:
        outstanding = c.amount - c.discount - (c.paid_sum or Decimal('0'))
        if outstanding > 0:
            result.append((c, outstanding))
    return result


def _reference_in_use(enrollment, reference):
    """
    Live payments of the whole school (every stage, whoever may see them)
    that already carry this Bankak/bank reference.
    """
    return (Payment._base_manager.filter(enrollment__student__school_id=enrollment.student.school_id,
                                         reference=reference, voided_at__isnull=True)
            .exclude(method='cash').select_related('enrollment__student', 'receipt').order_by('paid_at'))


def refuse_used_reference(enrollment, reference):
    """
    The same transfer recorded twice is money counted twice, whether the
    first is a payment or still waiting for confirmation. One transfer can
    still pay for several brothers and sisters: the cashier confirms.
    """
    payment = _reference_in_use(enrollment, reference).first()
    if payment:
        number = getattr(getattr(payment, 'receipt', None), 'number', None)
        where = f' في الإيصال رقم {number}' if number else ''
        used, day = payment, timezone.localdate(payment.paid_at)
    else:
        used = (PendingTransfer._base_manager.filter(
            enrollment__student__school_id=enrollment.student.school_id, reference=reference,
            decided_at__isnull=True).select_related('enrollment__student').first())
        if used is None:
            return
        where, day = ' وينتظر التأكيد في المالية', used.sent_on
    raise ValidationError({
        'reference': (f'رقم العملية {reference} مسجّل من قبل{where} للطالب {used.enrollment.student.name}'
                      f' ({used.amount:,.0f} ج.س، {day:%Y/%m/%d}). '
                      'إن كان التحويل نفسه يغطي أكثر من طالب فأكّد التسجيل، وإلا فراجع رقم العملية.'),
        'reference_used': True,
    })


def refuse_above_owed(enrollment, amount, waiting=Decimal('0')):
    """For a sum shared between students: name the one whose share is above what they owe."""
    room = max(enrollment.totals()['remaining'] - waiting, Decimal('0'))
    if amount > room:
        after = ' بعد التحويلات المنتظرة' if waiting else ''
        raise ValidationError({'amount': (
            f'نصيب {enrollment.student.name} ({amount:,.0f} ج.س) أكبر من المتبقي عليه لعام '
            f'{enrollment.academic_year.name}{after} ({room:,.0f} ج.س).')})


def check_payment_day(paid_on):
    today = timezone.localdate()
    if paid_on and paid_on > today:
        raise ValidationError({'paid_on': 'تاريخ الدفع لا يكون في المستقبل.'})
    if paid_on and (today - paid_on).days > 366:
        raise ValidationError({'paid_on': 'تاريخ الدفع أقدم من سنة. راجع التاريخ.'})


def _payment_time(paid_on):
    """Now, or noon (school time) of an earlier day the money was received."""
    check_payment_day(paid_on)
    if paid_on is None or paid_on == timezone.localdate():
        return timezone.now()
    return timezone.make_aware(datetime.datetime.combine(paid_on, datetime.time(12)))


def _same_payment(earlier, amount, method, reference, paid_on):
    """The payment this attempt already recorded, unless the cashier has since changed it."""
    same = (earlier.amount == amount and earlier.method == method and earlier.reference == reference
            and timezone.localdate(earlier.paid_at) == (paid_on or timezone.localdate(earlier.created_at)))
    if not same or earlier.voided_at:
        raise ValidationError({
            'error': (f'سُجّلت دفعة من هذه النافذة قبل انقطاع الرد: {earlier.amount:,.0f} ج.س في الإيصال رقم '
                      f'{earlier.receipt.number}{" (ملغى)" if earlier.voided_at else ""}. راجع الإيصال أولاً. '
                      'إن كانت هذه دفعة أخرى فاضغط التسجيل مرة ثانية.'),
            'attempt_used': True,
        })
    earlier.already_recorded = True
    return earlier


@transaction.atomic
def record_payment(enrollment, amount, method='cash', reference='', notes='',
                   charge=None, user=None, paid_on=None, allow_reused_reference=False, attempt=None, slip=''):
    """
    Record a payment and allocate it to the enrollment's charges, the chosen
    charge first and then the oldest due. A payment may cover part of a
    charge or several charges; it may not exceed what is still owed.
    `paid_on` is the day the money was received, when it is entered later
    (paper receipts written during an outage). `attempt` is the cashier's
    key for this payment: sent again after a lost reply, it returns the
    payment already recorded, marked `already_recorded`, instead of a second.
    `slip` is the number of the temporary slip the family was given when the
    money was taken without a connection (offline.py).
    Returns (payment, receipt, unlocked) where `unlocked` tells whether the
    uniform and books were released by this payment.
    """
    # Lock the enrollment so concurrent payments see each other's effect.
    enrollment = Enrollment.objects.select_for_update().select_related('student').get(pk=enrollment.pk)
    amount = Decimal(amount)
    if amount <= 0:
        raise ValidationError({'amount': 'المبلغ يجب أن يكون أكبر من صفر.'})
    reference = latin_digits(reference).strip()
    if method == 'cash':
        # Cash has no transfer number: one left over from a switched method
        # must not be stored or used to accept a "same transfer" override.
        reference, allow_reused_reference = '', False
    if attempt:
        earlier = Payment.objects.filter(enrollment=enrollment, attempt=attempt).select_related('receipt').first()
        if earlier:
            _same_payment(earlier, amount, method, reference, paid_on)
            if slip and not earlier.slip:  # recorded, but the reply was lost and a slip was given
                earlier.slip = slip
                earlier.save(update_fields=['slip'])
            return earlier, earlier.receipt, False
    if method != 'cash' and not reference:
        raise ValidationError({'reference': 'أدخل رقم العملية أو المرجع لغير الدفع النقدي.'})
    if method != 'cash' and not allow_reused_reference:
        refuse_used_reference(enrollment, reference)
    if charge is not None and charge.enrollment_id != enrollment.pk:
        raise ValidationError({'charge_id': 'هذه المطالبة لا تخص هذا القيد.'})

    outstanding = _outstanding_charges(enrollment)
    total_outstanding = sum((o for _, o in outstanding), Decimal('0'))
    if total_outstanding <= 0:
        raise ValidationError({'amount': 'لا توجد مبالغ مستحقة على هذا القيد.'})
    if amount > total_outstanding:
        raise ValidationError({
            'amount': f'المبلغ أكبر من المتبقي على هذا القيد ({total_outstanding:,.2f}).'
        })
    if charge is not None:
        outstanding.sort(key=lambda pair: pair[0].pk != charge.pk)
        # Money already taken without a connection goes to the oldest due if
        # the charge it was meant for has been settled since.
        if outstanding[0][0].pk != charge.pk and not slip:
            raise ValidationError({'charge_id': 'هذه المطالبة مسددة بالكامل.'})

    payment = Payment.objects.create(
        enrollment=enrollment,
        amount=amount,
        method=method,
        reference=reference,
        notes=notes or '',
        paid_at=_payment_time(paid_on),
        attempt=attempt,
        slip=slip,
        received_by=user,
    )
    left = amount
    for c, owed in outstanding:
        if left <= 0:
            break
        take = min(left, owed)
        PaymentAllocation.objects.create(payment=payment, charge=c, amount=take)
        left -= take

    totals = enrollment.totals()
    receipt = Receipt.objects.create(
        school_id=enrollment.student.school_id,
        number=_next_receipt_number(enrollment.student.school_id),
        student=enrollment.student,
        payment=payment,
        amount=amount,
        total_paid=totals['total_paid'],
        remaining_amount=totals['remaining'],
    )
    unlocked = release_uniform_and_books(enrollment)
    return payment, receipt, unlocked


def _next_receipt_number(school_id):
    """
    The school's next receipt number. Locking the school row makes two
    cashiers saving at once take turns, so neither reads the same maximum.
    Receipts are never deleted, so the maximum only grows. The base manager
    is used because a stage-limited cashier's scoped view would miss the
    other stages' receipts.
    """
    School.objects.select_for_update().only('pk').get(pk=school_id)
    last = Receipt._base_manager.filter(school_id=school_id).aggregate(n=Max('number'))['n']
    return (last or 0) + 1


@transaction.atomic
def void_payment(payment, user, reason):
    """
    Void a payment: it stays on record (and its receipt keeps its number)
    marked void with who, when and why. Its allocations are released so the
    charges are owed again; their breakdown is kept on the payment.
    Uniform and books already handed over are not taken back.
    """
    reason = (reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'اذكر سبب الإلغاء.'})
    Enrollment.objects.select_for_update().get(pk=payment.enrollment_id)
    payment = Payment.objects.select_for_update().get(pk=payment.pk)
    if payment.voided_at:
        raise ValidationError({'error': 'هذا الإيصال ملغى مسبقاً.'})
    allocations = list(payment.allocations.select_related('charge'))
    payment.voided_allocations = [
        {'charge': a.charge_id, 'description': a.charge.description, 'amount': f'{a.amount:.2f}'}
        for a in allocations
    ]
    PaymentAllocation.objects.filter(pk__in=[a.pk for a in allocations]).delete()
    payment.voided_at = timezone.now()
    payment.voided_by = user
    payment.void_reason = reason[:300]
    payment.save()
    return payment


def release_uniform_and_books(enrollment):
    """
    Uniform and books are handed over every year, once nothing is left to pay
    on that year's first tuition installment: paid, discounted, or both.
    Called after a payment and after a discount. Returns True if this call
    released them.
    """
    first = enrollment.charges.filter(kind='tuition', installment_number=1).first()
    if first is None or charge_paid(first) < first.net_amount:
        return False
    fields = [f for f in ('uniform_delivered_at', 'books_delivered_at') if getattr(enrollment, f) is None]
    if not fields:
        return False
    now = timezone.now()
    for field in fields:
        setattr(enrollment, field, now)
    enrollment.save(update_fields=fields + ['updated_at'])
    return True


# --------------------------------------------------------------- years

@transaction.atomic
def set_current_year(year):
    AcademicYear.objects.filter(school=year.school_id, is_current=True).exclude(pk=year.pk).update(is_current=False)
    if not year.is_current:
        year.is_current = True
        year.save(update_fields=['is_current'])
    return year


def default_grade_level():
    return GradeLevel.objects.filter(is_active=True).order_by('order').first()
