"""
Models for School Management System.
"""

import os
import uuid
from decimal import Decimal

from django.core.validators import MinValueValidator
from django.conf import settings
from django.core.files.storage import FileSystemStorage
from django.db import models
from django.utils import timezone

from .tenancy import SchoolOwned, SchoolScopedManager


class School(models.Model):
    """One school (institution). All other data belongs to a school."""

    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=50, unique=True)
    address = models.CharField(max_length=300, blank=True)
    phone = models.CharField(max_length=50, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    # Parent portal choices, set by the school's admin.
    portal_student_fees = models.BooleanField(default=True)  # students see fees, not only parents
    portal_show_rank = models.BooleanField(default=False)  # class rank shown with results
    portal_timetable = models.BooleanField(default=False)  # the class's weekly timetable, once the school has finished it
    portal_messages = models.BooleanField(default=True)  # families may write to the school
    portal_messages_notice = models.CharField(max_length=300, blank=True)  # shown while messages are off
    portal_notify_email = models.BooleanField(default=False)  # email admins on each new conversation
    # Tuition of a student who joins late covers only the months left (joining.py).
    late_joiners_by_month = models.BooleanField(default=False)
    school_week = models.JSONField(default=dict, blank=True)  # {days, periods}; empty: timetable.DEFAULT_WEEK
    setup = models.JSONField(default=dict, blank=True)  # the new owner's guide: {marked, hidden} (school_setup.py)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class Student(SchoolOwned):
    """
    The permanent student file. Grade, specialization and fees live on the
    yearly Enrollment so that past years stay intact.
    """
    
    SPECIALIZATIONS = [
        ('Gen', 'عام'),
        ('Sci', 'علمي'),
        ('Lit', 'أدبي'),
    ]

    ID_NATIONAL = 'national'
    # Students without a national number are registered for the certificate
    # exams by one of the others.
    ID_DOCUMENTS = [
        (ID_NATIONAL, 'الرقم الوطني'),
        ('passport', 'جواز سفر'),
        ('nationality', 'وثيقة جنسية'),
        ('refugee', 'بطاقة لاجئ'),
    ]
    GENDERS = [('m', 'ذكر'), ('f', 'أنثى')]

    student_code = models.CharField(max_length=20)
    name = models.CharField(max_length=200)
    phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)
    parent_name = models.CharField(max_length=200)
    parent_phone = models.CharField(max_length=20)
    # A second person to call, often the mother or an uncle when the father is
    # away. Both or neither. What a family owes is still grouped by the first.
    parent2_name = models.CharField(max_length=200, blank=True)
    parent2_phone = models.CharField(max_length=20, blank=True)
    # Asked for by the certificate exams (see student_identity.py). Optional:
    # a child whose papers are missing is still enrolled.
    id_document = models.CharField(max_length=20, choices=ID_DOCUMENTS, default=ID_NATIONAL)
    id_number = models.CharField(max_length=40, blank=True)
    birth_date = models.DateField(null=True, blank=True)
    gender = models.CharField(max_length=1, choices=GENDERS, blank=True)
    previous_school = models.CharField(max_length=200, blank=True)
    # Name, guardians, code and phones in one normalised string (see arabic.py),
    # so a search ignores hamza/ة/ى variants, spaces and Arabic digits.
    search_key = models.CharField(max_length=700, blank=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['school', 'student_code'], name='student_code_unique_per_school'),
            models.UniqueConstraint(fields=['school', 'id_document', 'id_number'], condition=~models.Q(id_number=''),
                                    name='student_id_number_unique_per_school'),
        ]

    def __str__(self):
        return f"{self.student_code} - {self.name}"

    def build_search_key(self):
        from .arabic import digits_only, normalize
        return '|'.join([normalize(self.name), normalize(self.parent_name), normalize(self.student_code),
                         digits_only(self.parent_phone), digits_only(self.phone),
                         digits_only(self.parent2_phone), normalize(self.parent2_name)])[:700]

    def save(self, *args, **kwargs):
        from .arabic import latin_digits
        # Phones and codes typed on an Arabic keyboard are kept as 0912…, so
        # links, WhatsApp and printouts read the same everywhere.
        self.phone, self.parent_phone = latin_digits(self.phone).strip(), latin_digits(self.parent_phone).strip()
        self.parent2_phone = latin_digits(self.parent2_phone).strip()
        self.student_code = latin_digits(self.student_code).strip()
        self.search_key = self.build_search_key()
        if kwargs.get('update_fields') is not None:
            kwargs['update_fields'] = {*kwargs['update_fields'], 'search_key'}
        super().save(*args, **kwargs)
    
    def enrollment_for(self, year=None):
        """The enrollment in `year` (default: the current academic year)."""
        year = year or AcademicYear.get_current()
        if year is None:
            return None
        return self.enrollments.filter(academic_year=year).select_related(
            'academic_year', 'grade_level'
        ).first()

    @property
    def latest_enrollment(self):
        return self.enrollments.select_related('academic_year', 'grade_level').order_by(
            '-academic_year__start_date'
        ).first()


class StaffProfile(models.Model):
    """Role and school of a staff user. Superusers without a profile are platform admins."""

    ROLE_ADMIN = 'admin'
    ROLE_STAGE_MANAGER = 'stage_manager'
    ROLE_REGISTRAR = 'registrar'
    ROLE_FINANCE = 'finance'
    ROLE_ACADEMIC = 'academic'
    ROLE_TEACHER = 'teacher'
    ROLES = [
        (ROLE_ADMIN, 'المالك (المدير العام)'),
        (ROLE_STAGE_MANAGER, 'مدير المرحلة'),
        (ROLE_REGISTRAR, 'التسجيل'),
        (ROLE_FINANCE, 'المالية'),
        (ROLE_ACADEMIC, 'الشؤون الأكاديمية'),
        (ROLE_TEACHER, 'معلم'),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='staff_profile'
    )
    role = models.CharField(max_length=20, choices=ROLES)
    school = models.ForeignKey(School, on_delete=models.PROTECT, related_name='staff')
    # The stages this account works in. A stage manager always has some;
    # registration, finance and academic staff with none work school-wide.
    # The owner and teachers are never limited by stage.
    stages = models.ManyToManyField('Stage', blank=True, related_name='staff')
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True,
                                   on_delete=models.SET_NULL, related_name='+')

    STAGE_LIMITED_ROLES = (ROLE_STAGE_MANAGER, ROLE_REGISTRAR, ROLE_FINANCE, ROLE_ACADEMIC)

    def __str__(self):
        return f"{self.user.username} ({self.get_role_display()})"

    def stage_scope(self):
        """The stage ids this account is limited to, or None for the whole school."""
        if self.role not in self.STAGE_LIMITED_ROLES:
            return None
        ids = frozenset(self.stages.values_list('id', flat=True))
        if self.role == self.ROLE_STAGE_MANAGER:
            return ids  # none assigned yet: sees nothing, never everything
        return ids or None


class SchoolOwnership(models.Model):
    """
    Another school an owner (المالك) runs from the same account. Their
    first school stays StaffProfile.school. A school joins an owner only
    when it is created: from their own request, or chosen at creation.
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='school_ownerships')
    school = models.ForeignKey(School, on_delete=models.CASCADE, related_name='extra_owners')
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                 related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ['user', 'school']

    def __str__(self):
        return f'{self.user} - {self.school}'


class AcademicYear(SchoolOwned):
    """A school year, e.g. 2025-2026. Exactly one may be marked current."""

    name = models.CharField(max_length=20)
    start_date = models.DateField()
    end_date = models.DateField()
    is_current = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-start_date']
        constraints = [
            models.UniqueConstraint(
                fields=['school'], condition=models.Q(is_current=True),
                name='single_current_academic_year',
            ),
            models.UniqueConstraint(fields=['school', 'name'], name='academic_year_name_unique_per_school'),
            models.CheckConstraint(
                condition=models.Q(end_date__gt=models.F('start_date')),
                name='academic_year_end_after_start',
            ),
        ]

    def __str__(self):
        return self.name

    @classmethod
    def get_current(cls):
        return cls.objects.filter(is_current=True).first()


STAGE_KINDS = [
    ('kg', 'رياض الأطفال'),
    ('primary', 'الابتدائي'),
    ('intermediate', 'المتوسط'),
    ('secondary', 'الثانوي'),
]


class Stage(SchoolOwned):
    """
    One of the school's stages, as its owner names them: a school may have
    one stage, or رياض / أساس / متوسط / ثانوي. Grades belong to a stage;
    later, staff (stage managers, finance, registration) are tied to stages.
    `kind` remembers which built-in template a stage came from, if any.
    """

    name = models.CharField(max_length=100)
    order = models.PositiveIntegerField(default=0)
    kind = models.CharField(max_length=20, choices=STAGE_KINDS, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['order', 'id']
        constraints = [
            models.UniqueConstraint(fields=['school', 'name'], name='stage_name_unique_per_school'),
        ]

    def __str__(self):
        return self.name

    @classmethod
    def for_kind(cls, school, kind):
        """The school's stage made from a built-in template, created on first use."""
        labels = dict(STAGE_KINDS)
        order = [k for k, _ in STAGE_KINDS].index(kind) + 1
        stage = cls._base_manager.filter(school=school, kind=kind).first()
        if stage is None:
            stage = cls._base_manager.create(school=school, kind=kind, name=labels[kind], order=order * 10)
        return stage


class GradeLevel(SchoolOwned):
    """
    A grade in the school's ladder, inside one of its stages.
    `order` defines promotion: the next active grade by order.
    """

    STAGES = STAGE_KINDS

    # The built-in template key (kept for grades made from it); the stage itself is school_stage.
    stage = models.CharField(max_length=20, choices=STAGES, blank=True, default='')
    school_stage = models.ForeignKey(Stage, on_delete=models.PROTECT, related_name='grades', null=True)
    name = models.CharField(max_length=100)
    order = models.PositiveIntegerField()
    has_specialization = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['order']
        constraints = [
            models.UniqueConstraint(fields=['school', 'name'], name='grade_name_unique_per_school'),
            models.UniqueConstraint(fields=['school', 'order'], name='grade_order_unique_per_school'),
        ]

    def __str__(self):
        return self.name

    def save(self, *args, **kwargs):
        if self.school_stage_id is None and self.stage:
            if self.school_id is None:
                from .tenancy import current_school
                self.school = current_school()
            if self.school_id is not None:
                self.school_stage = Stage.for_kind(self.school, self.stage)
        super().save(*args, **kwargs)

    def next_level(self):
        # The whole school's ladder: the next grade may be in the next stage.
        return GradeLevel._base_manager.filter(
            school=self.school_id, is_active=True, order__gt=self.order,
        ).order_by('order').first()


class Section(models.Model):
    """
    A class (فصل) inside a grade, such as أ or ب. It stays from year to year;
    who sits in it is on each year's enrollment. A class no longer opened is
    kept, inactive, for the earlier years' students.
    """

    SCHOOL_PATH = 'grade_level__school'
    objects = SchoolScopedManager()

    grade_level = models.ForeignKey(GradeLevel, on_delete=models.CASCADE, related_name='sections')
    name = models.CharField(max_length=30)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['grade_level__order', 'name']
        constraints = [
            models.UniqueConstraint(fields=['grade_level', 'name'], name='section_name_unique_per_grade'),
        ]

    def __str__(self):
        return f'{self.grade_level} ({self.name})'


class Enrollment(models.Model):
    """A student's registration for one academic year in one grade."""

    SCHOOL_PATH = 'student__school'
    objects = SchoolScopedManager()

    STATUS_ACTIVE = 'active'
    STATUS_PROMOTED = 'promoted'
    STATUS_REPEATED = 'repeated'
    STATUS_GRADUATED = 'graduated'
    STATUS_TRANSFERRED = 'transferred'
    STATUS_WITHDRAWN = 'withdrawn'
    STATUSES = [
        (STATUS_ACTIVE, 'مقيد'),
        (STATUS_PROMOTED, 'منقول للصف التالي'),
        (STATUS_REPEATED, 'معيد'),
        (STATUS_GRADUATED, 'متخرج'),
        (STATUS_TRANSFERRED, 'محوَّل لمدرسة أخرى'),
        (STATUS_WITHDRAWN, 'منسحب'),
    ]

    student = models.ForeignKey(Student, on_delete=models.PROTECT, related_name='enrollments')
    academic_year = models.ForeignKey(AcademicYear, on_delete=models.PROTECT, related_name='enrollments')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.PROTECT, related_name='enrollments')
    # Empty: the grade has one class, or the student was not put in one yet.
    section = models.ForeignKey(Section, on_delete=models.PROTECT, null=True, blank=True, related_name='enrollments')
    specialization = models.CharField(max_length=3, choices=Student.SPECIALIZATIONS, default='Gen')
    status = models.CharField(max_length=20, choices=STATUSES, default=STATUS_ACTIVE)
    notes = models.TextField(blank=True)
    # For a student who joined after the year began (joining.py); empty: from its start, or not recorded.
    joined_on = models.DateField(null=True, blank=True)
    # Tuition is for `fee_months` of `year_months`; both empty: the whole year.
    fee_months = models.PositiveSmallIntegerField(null=True, blank=True)
    year_months = models.PositiveSmallIntegerField(null=True, blank=True)
    # Uniform and books are handed out every year, once that year's first
    # tuition installment is paid in full (services.release_uniform_and_books).
    uniform_delivered_at = models.DateTimeField(null=True, blank=True)
    books_delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-academic_year__start_date']
        unique_together = ['student', 'academic_year']

    def __str__(self):
        return f"{self.student} - {self.academic_year} - {self.grade_level}"

    @property
    def class_name(self):
        """The grade with its class: «الأول المتوسط (أ)»."""
        return f'{self.grade_level.name} ({self.section.name})' if self.section_id else self.grade_level.name

    def totals(self):
        """Net charges, amount paid, amount allocated, remaining and credit."""
        net = self.charges.aggregate(
            s=models.Sum(models.F('amount') - models.F('discount'))
        )['s'] or Decimal('0')
        paid = self.payments.filter(voided_at__isnull=True).aggregate(s=models.Sum('amount'))['s'] or Decimal('0')
        allocated = PaymentAllocation.objects.filter(charge__enrollment=self).aggregate(
            s=models.Sum('amount')
        )['s'] or Decimal('0')
        return {
            'total_charges': net,
            'total_paid': paid,
            'remaining': net - allocated,
            'credit': paid - allocated,
        }


class StudentLetter(SchoolOwned):
    """
    A paper the school issued for a student, with its own copy of what it
    says (letters.py). Numbered 1, 2, 3… per school; never edited or
    deleted, only voided with a reason.
    """

    TRANSFER, ENROLMENT = 'transfer', 'enrolment'
    KINDS = [(TRANSFER, 'شهادة نقل'), (ENROLMENT, 'خطاب قيد')]

    enrollment = models.ForeignKey(Enrollment, on_delete=models.PROTECT, related_name='letters')
    kind = models.CharField(max_length=10, choices=KINDS)
    number = models.PositiveIntegerField(editable=False)
    code = models.CharField(max_length=10, unique=True, null=True, editable=False)  # printed on it (verify.py)
    addressed_to = models.CharField(max_length=200, blank=True)  # the new school, or who asked for the letter
    note = models.CharField(max_length=300, blank=True)  # why the student leaves, or what the letter is for
    left_on = models.DateField(null=True, blank=True)
    # This paper recorded the transfer, so voiding it puts the student back.
    closed_enrollment = models.BooleanField(default=False)
    data = models.JSONField()
    issued_at = models.DateTimeField(auto_now_add=True)
    issued_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    void_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['school', 'number'], name='letter_number_per_school'),
            models.UniqueConstraint(fields=['enrollment'], condition=models.Q(kind='transfer', voided_at=None),
                                    name='one_live_transfer_letter'),
        ]

    def __str__(self):
        return f'{self.get_kind_display()} {self.number}'


class CertificateCandidate(models.Model):
    """
    A student's entry for their grade's certificate exam: the day the school
    registered them with the authority, then the seat number and centre it
    sent back (certificates.py). No row: nothing recorded yet.
    """

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    enrollment = models.OneToOneField(Enrollment, on_delete=models.PROTECT, related_name='certificate')
    registered_on = models.DateField(null=True, blank=True)
    seat_number = models.CharField(max_length=30, blank=True)
    center = models.CharField(max_length=150, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.enrollment} - {self.seat_number}'


class Attendance(models.Model):
    """
    One student on one school day (attendance.py). No row: that day was not
    recorded for them. For an absence, the office adds whether it reached
    the family and the reason they gave.
    """

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    PRESENT, ABSENT, EXCUSED, LATE = 'present', 'absent', 'excused', 'late'
    STATUSES = [(PRESENT, 'حاضر'), (ABSENT, 'غائب'), (EXCUSED, 'غائب بعذر'), (LATE, 'متأخر')]
    CONTACTS = [('reached', 'رد ولي الأمر'), ('no_answer', 'لم يرد'), ('message', 'أُرسلت رسالة')]

    enrollment = models.ForeignKey(Enrollment, on_delete=models.CASCADE, related_name='attendance')
    date = models.DateField(db_index=True)
    status = models.CharField(max_length=10, choices=STATUSES)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    recorded_at = models.DateTimeField()
    contact = models.CharField(max_length=10, choices=CONTACTS, blank=True)
    note = models.CharField(max_length=200, blank=True)
    contacted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    contacted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['enrollment', 'date'], name='attendance_once_per_day'),
        ]

    def __str__(self):
        return f'{self.enrollment} - {self.date} - {self.status}'


# Collected for the authority that runs the exam: never the school's income (exam_fees.py).
EXAM_FEE = 'exam'
FEE_KINDS = [
    ('tuition', 'رسوم دراسية'),
    ('registration', 'رسوم تسجيل'),
    ('books', 'كتب'),
    ('uniform', 'زي مدرسي'),
    ('transport', 'ترحيل'),
    (EXAM_FEE, 'رسوم امتحان الشهادة'),
    ('other', 'أخرى'),
]


class FeePlan(models.Model):
    """The fees for one grade in one academic year."""

    SCHOOL_PATH = 'academic_year__school'
    objects = SchoolScopedManager()

    academic_year = models.ForeignKey(AcademicYear, on_delete=models.PROTECT, related_name='fee_plans')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.PROTECT, related_name='fee_plans')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ['academic_year', 'grade_level']
        ordering = ['academic_year', 'grade_level__order']

    def __str__(self):
        return f"{self.academic_year} - {self.grade_level}"


class FeePlanItem(models.Model):

    SCHOOL_PATH = 'plan__academic_year__school'
    objects = SchoolScopedManager()
    plan = models.ForeignKey(FeePlan, on_delete=models.CASCADE, related_name='items')
    kind = models.CharField(max_length=20, choices=FEE_KINDS, default='tuition')
    description = models.CharField(max_length=200)
    installment_number = models.PositiveSmallIntegerField(null=True, blank=True)
    amount = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))]
    )
    due_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ['installment_number', 'id']


class Charge(models.Model):
    """An amount a student owes for an enrollment (an installment, books, ...)."""

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    enrollment = models.ForeignKey(Enrollment, on_delete=models.PROTECT, related_name='charges')
    kind = models.CharField(max_length=20, choices=FEE_KINDS, default='tuition')
    description = models.CharField(max_length=200)
    installment_number = models.PositiveSmallIntegerField(null=True, blank=True)
    amount = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))]
    )
    discount = models.DecimalField(
        max_digits=12, decimal_places=2, default=0, validators=[MinValueValidator(Decimal('0'))]
    )
    discount_reason = models.CharField(max_length=300, blank=True)
    due_date = models.DateField(null=True, blank=True)
    # What the fee plan says, when a late joining changed it (joining.py).
    plan_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    plan_due_date = models.DateField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = [models.F('due_date').asc(nulls_last=True), 'installment_number', 'id']
        constraints = [
            models.CheckConstraint(
                condition=models.Q(discount__lte=models.F('amount')),
                name='charge_discount_not_above_amount',
            ),
        ]

    def __str__(self):
        return f"{self.enrollment.student} - {self.description}"

    @property
    def net_amount(self):
        return self.amount - self.discount


class Payment(models.Model):
    """Money received for an enrollment, split across its charges."""

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    METHODS = [
        ('cash', 'نقداً'),
        ('bankak', 'بنكك'),
        ('bank_transfer', 'تحويل بنكي'),
        ('other', 'أخرى'),
    ]

    enrollment = models.ForeignKey(Enrollment, on_delete=models.PROTECT, related_name='payments')
    amount = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))]
    )
    method = models.CharField(max_length=20, choices=METHODS, default='cash')
    reference = models.CharField(max_length=100, blank=True)
    notes = models.CharField(max_length=300, blank=True)
    paid_at = models.DateTimeField(default=timezone.now)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # The cashier's key for one attempt: repeated after a lost reply, it finds
    # this payment instead of recording the money twice.
    attempt = models.UUIDField(null=True, blank=True, editable=False)
    # The number on the temporary slip given when there was no connection (offline.py).
    slip = models.CharField(max_length=20, blank=True, editable=False)
    # Shared by the payments one sum was split into for brothers and sisters (families.py).
    family = models.UUIDField(null=True, blank=True, editable=False, db_index=True)
    # A voided payment stays on record with its numbered receipt; its
    # allocations are released (kept here as they were) so the charges
    # are owed again, and it no longer counts as collected.
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    void_reason = models.CharField(max_length=300, blank=True)
    voided_allocations = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ['-paid_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['enrollment', 'attempt'], name='payment_once_per_attempt'),
        ]

    def __str__(self):
        return f"{self.enrollment.student} - {self.amount}"


class PaymentAllocation(models.Model):

    SCHOOL_PATH = 'payment__enrollment__student__school'
    objects = SchoolScopedManager()
    payment = models.ForeignKey(Payment, on_delete=models.PROTECT, related_name='allocations')
    charge = models.ForeignKey(Charge, on_delete=models.PROTECT, related_name='allocations')
    amount = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))]
    )

    class Meta:
        unique_together = ['payment', 'charge']


class Receipt(models.Model):
    """
    Issued once per payment and never edited. `amount` is this payment;
    `total_paid` and `remaining_amount` are the enrollment's figures at the
    moment the receipt was issued.
    """

    SCHOOL_PATH = 'student__school'
    objects = SchoolScopedManager()
    
    school = models.ForeignKey('School', on_delete=models.PROTECT, related_name='+')
    student = models.ForeignKey(Student, on_delete=models.PROTECT, related_name='receipts')
    payment = models.OneToOneField(Payment, on_delete=models.PROTECT, related_name='receipt')
    # The number printed on the receipt: 1, 2, 3… per school, given by
    # services.record_payment and never reused (a voided receipt keeps it).
    number = models.PositiveIntegerField(editable=False)
    # Internal identifier only; the visible number is `number`.
    receipt_number = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    # Amount of this transaction; total_paid/remaining_amount are the
    # student's cumulative figures at the moment the receipt was issued.
    amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    total_paid = models.DecimalField(max_digits=10, decimal_places=2)
    remaining_amount = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(fields=['school', 'number'], name='receipt_number_per_school'),
        ]

    def __str__(self):
        return f"Receipt {self.number} - {self.student.name}"


class PendingTransfer(models.Model):
    """
    A Bankak or bank transfer the family says it sent, before the school has
    seen the money in its account. It is not a payment: it has no receipt,
    counts nowhere as collected and leaves the balance as it was. Confirming
    it records the payment and its receipt; rejecting it keeps it here with
    the reason (transfers.py).
    """

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    METHODS = [m for m in Payment.METHODS if m[0] != 'cash']

    enrollment = models.ForeignKey(Enrollment, on_delete=models.PROTECT, related_name='pending_transfers')
    # What the family asked to pay first; the oldest due when empty or since settled.
    charge = models.ForeignKey(Charge, null=True, blank=True, on_delete=models.SET_NULL, related_name='+')
    amount = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))]
    )
    method = models.CharField(max_length=20, choices=METHODS)
    reference = models.CharField(max_length=100)
    notes = models.CharField(max_length=300, blank=True)
    sent_on = models.DateField(default=timezone.localdate)
    attempt = models.UUIDField(null=True, blank=True, editable=False)  # as Payment.attempt
    slip = models.CharField(max_length=20, blank=True, editable=False)  # as Payment.slip
    family = models.UUIDField(null=True, blank=True, editable=False, db_index=True)  # as Payment.family
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Waiting until decided: confirmed when it has a payment, otherwise rejected.
    decided_at = models.DateTimeField(null=True, blank=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    payment = models.OneToOneField(
        Payment, null=True, blank=True, on_delete=models.PROTECT, related_name='pending_transfer'
    )
    reject_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['sent_on', 'id']
        constraints = [
            models.UniqueConstraint(fields=['enrollment', 'attempt'], name='transfer_once_per_attempt'),
        ]

    def __str__(self):
        return f'{self.enrollment.student} - {self.amount}'


class UniformStatus(models.Model):
    """
    History only: uniform delivery from when it was recorded once per
    student. Each year's delivery is now on Enrollment; migration 0044 copied
    these there. Nothing writes here any more.
    """

    SCHOOL_PATH = 'student__school'
    objects = SchoolScopedManager()
    
    student = models.OneToOneField(Student, on_delete=models.CASCADE, related_name='uniform_status')
    is_delivered = models.BooleanField(default=False)
    delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name_plural = 'Uniform Statuses'
    
    def __str__(self):
        status = "Delivered" if self.is_delivered else "Not Delivered"
        return f"{self.student.name} - Uniform: {status}"


class BookStatus(models.Model):
    """
    History only: book delivery from when it was recorded once per
    student. Each year's delivery is now on Enrollment; migration 0044 copied
    these there. Nothing writes here any more.
    """

    SCHOOL_PATH = 'student__school'
    objects = SchoolScopedManager()
    
    student = models.OneToOneField(Student, on_delete=models.CASCADE, related_name='book_status')
    is_delivered = models.BooleanField(default=False)
    delivered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name_plural = 'Book Statuses'
    
    def __str__(self):
        status = "Delivered" if self.is_delivered else "Not Delivered"
        return f"{self.student.name} - Books: {status}"


class Result(models.Model):
    """
    Legacy single-total result from before exams existed. Kept read-only
    as history; new results come from Exam scores.
    """

    SCHOOL_PATH = 'student__school'
    objects = SchoolScopedManager()
    
    student = models.OneToOneField(Student, on_delete=models.PROTECT, related_name='result')
    total_score = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    def update_total_score(self):
        """Recalculate total score from subjects."""
        total = self.subjects.aggregate(total=models.Sum('score'))['total'] or 0
        self.total_score = total
        self.save()
    
    def __str__(self):
        return f"{self.student.name} - Total Score: {self.total_score}"


class SubjectResult(models.Model):
    """Individual subject result."""

    SCHOOL_PATH = 'result__student__school'
    objects = SchoolScopedManager()
    
    result = models.ForeignKey(Result, on_delete=models.CASCADE, related_name='subjects')
    subject_name = models.CharField(max_length=100)
    score = models.DecimalField(
        max_digits=5, decimal_places=2,
        validators=[MinValueValidator(Decimal('0'))],
    )
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        unique_together = ['result', 'subject_name']
    
    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        self.result.update_total_score()
        
    def delete(self, *args, **kwargs):
        super().delete(*args, **kwargs)
        self.result.update_total_score()

    def __str__(self):
        return f"{self.subject_name}: {self.score}"


class ContactMessage(SchoolOwned):
    """Contact message from public visitors."""
    
    name = models.CharField(max_length=200)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=20, blank=True)
    subject = models.CharField(max_length=300)
    message = models.TextField()
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['-created_at']
        verbose_name = 'رسالة تواصل'
        verbose_name_plural = 'رسائل التواصل'
    
    def __str__(self):
        return f"{self.name} - {self.subject[:50]}"


# ------------------------------------------------------------------ exams

class Subject(SchoolOwned):
    """A subject in the school's catalog (Arabic, Mathematics, ...)."""

    name = models.CharField(max_length=100)
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['order', 'name']
        constraints = [
            models.UniqueConstraint(fields=['school', 'name'], name='subject_name_unique_per_school'),
        ]

    def __str__(self):
        return self.name


SUBJECT_TRACKS = [('', 'كل الطلاب')] + list(Student.SPECIALIZATIONS[1:])


class GradeSubject(models.Model):
    """
    A subject taught in a grade, with its default marks. `specialization`
    limits it to one track ('' means every student of the grade).
    """

    SCHOOL_PATH = 'grade_level__school'
    objects = SchoolScopedManager()

    grade_level = models.ForeignKey(GradeLevel, on_delete=models.CASCADE, related_name='subjects')
    subject = models.ForeignKey(Subject, on_delete=models.PROTECT, related_name='grade_subjects')
    specialization = models.CharField(max_length=3, choices=SUBJECT_TRACKS, blank=True, default='')
    max_score = models.DecimalField(
        max_digits=6, decimal_places=2, default=100, validators=[MinValueValidator(Decimal('1'))]
    )
    pass_score = models.DecimalField(
        max_digits=6, decimal_places=2, default=50, validators=[MinValueValidator(Decimal('0'))]
    )

    class Meta:
        ordering = ['grade_level__order', 'subject__order', 'subject__name']
        unique_together = ['grade_level', 'subject', 'specialization']
        constraints = [
            models.CheckConstraint(
                condition=models.Q(pass_score__lte=models.F('max_score')),
                name='grade_subject_pass_not_above_max',
            ),
        ]

    def __str__(self):
        return f"{self.grade_level} - {self.subject}"


class TeacherAssignment(models.Model):
    """A teacher may enter scores for this subject in this grade, or in one of its classes only."""

    SCHOOL_PATH = 'grade_level__school'
    objects = SchoolScopedManager()

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='teaching')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.CASCADE, related_name='teachers')
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE, related_name='teachers')
    # Empty: every class of the grade.
    section = models.ForeignKey(Section, on_delete=models.CASCADE, null=True, blank=True, related_name='teachers')

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'grade_level', 'subject'], condition=models.Q(section__isnull=True),
                                    name='teaching_unique_per_grade'),
            models.UniqueConstraint(fields=['user', 'subject', 'section'], name='teaching_unique_per_section'),
        ]

    def __str__(self):
        return f"{self.user} - {self.grade_level} - {self.subject}"


class Lesson(models.Model):
    """One box of a class's weekly timetable (timetable.py). `day` is numbered as date.weekday()."""

    SCHOOL_PATH = 'grade_level__school'
    objects = SchoolScopedManager()

    academic_year = models.ForeignKey(AcademicYear, on_delete=models.CASCADE, related_name='lessons')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.CASCADE, related_name='lessons')
    section = models.ForeignKey(Section, on_delete=models.CASCADE, null=True, blank=True, related_name='lessons')
    day = models.PositiveSmallIntegerField()
    period = models.PositiveSmallIntegerField()
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE, related_name='lessons')
    # Empty: nobody yet for this lesson.
    teacher = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name='lessons')

    class Meta:
        ordering = ['day', 'period']
        constraints = [
            models.UniqueConstraint(fields=['academic_year', 'grade_level', 'day', 'period'],
                                    condition=models.Q(section__isnull=True), name='lesson_box_unique_per_grade'),
            models.UniqueConstraint(fields=['academic_year', 'section', 'day', 'period'], name='lesson_box_unique_per_section'),
        ]


class TeacherAbsence(SchoolOwned):
    """A teacher away on one day."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='absences')
    date = models.DateField(db_index=True)
    reason = models.CharField(max_length=200, blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['user', 'date'], name='teacher_absent_once_per_day')]


class LessonCover(models.Model):
    """An absent teacher's lesson taken by another; a copy, so later timetable changes leave it as it was."""

    SCHOOL_PATH = 'absence__school'
    objects = SchoolScopedManager()

    absence = models.ForeignKey(TeacherAbsence, on_delete=models.CASCADE, related_name='covers')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.CASCADE, related_name='+')
    section = models.ForeignKey(Section, on_delete=models.CASCADE, null=True, blank=True, related_name='+')
    period = models.PositiveSmallIntegerField()
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE, related_name='+')
    substitute = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='covers')


class Exam(models.Model):
    """
    One assessment (monthly test, mid-year, final...) for one grade in one
    year. Its subjects copy the grade's marks when created, so later
    curriculum changes never alter an old exam.

    Workflow: draft (scores entered) -> submitted (under review) ->
    approved -> published. Scores can only change in draft; reopening an
    approved or published exam needs an admin and a recorded reason.
    """

    SCHOOL_PATH = 'academic_year__school'
    objects = SchoolScopedManager()

    KINDS = [
        ('monthly', 'اختبار شهري'),
        ('midterm', 'امتحان نصف العام'),
        ('final', 'امتحان نهاية العام'),
        ('other', 'أخرى'),
    ]
    STATUS_DRAFT = 'draft'
    STATUS_SUBMITTED = 'submitted'
    STATUS_APPROVED = 'approved'
    STATUS_PUBLISHED = 'published'
    STATUSES = [
        (STATUS_DRAFT, 'رصد الدرجات'),
        (STATUS_SUBMITTED, 'قيد المراجعة'),
        (STATUS_APPROVED, 'معتمد'),
        (STATUS_PUBLISHED, 'منشور'),
    ]

    academic_year = models.ForeignKey(AcademicYear, on_delete=models.PROTECT, related_name='exams')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.PROTECT, related_name='exams')
    name = models.CharField(max_length=100)
    kind = models.CharField(max_length=20, choices=KINDS, default='final')
    exam_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUSES, default=STATUS_DRAFT)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-academic_year__start_date', 'grade_level__order', '-created_at']
        unique_together = ['academic_year', 'grade_level', 'name']

    def __str__(self):
        return f"{self.name} - {self.grade_level} - {self.academic_year}"


class ExamSubject(models.Model):

    SCHOOL_PATH = 'exam__academic_year__school'
    objects = SchoolScopedManager()
    exam = models.ForeignKey(Exam, on_delete=models.CASCADE, related_name='subjects')
    subject = models.ForeignKey(Subject, on_delete=models.PROTECT, related_name='+')
    specialization = models.CharField(max_length=3, choices=SUBJECT_TRACKS, blank=True, default='')
    max_score = models.DecimalField(max_digits=6, decimal_places=2, validators=[MinValueValidator(Decimal('1'))])
    pass_score = models.DecimalField(max_digits=6, decimal_places=2, validators=[MinValueValidator(Decimal('0'))])

    class Meta:
        ordering = ['subject__order', 'subject__name']
        unique_together = ['exam', 'subject', 'specialization']

    def __str__(self):
        return f"{self.exam} - {self.subject}"

    def applies_to(self, enrollment):
        return not self.specialization or self.specialization == enrollment.specialization


class Score(models.Model):
    """
    One student's mark in one exam subject. Absent and exempt are kept
    apart from a zero: absent counts as not passed, exempt is left out of
    the totals.
    """

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    PRESENT = 'present'
    ABSENT = 'absent'
    EXEMPT = 'exempt'
    STATUSES = [(PRESENT, 'حاضر'), (ABSENT, 'غائب'), (EXEMPT, 'معفى')]

    exam_subject = models.ForeignKey(ExamSubject, on_delete=models.PROTECT, related_name='scores')
    enrollment = models.ForeignKey(Enrollment, on_delete=models.PROTECT, related_name='scores')
    status = models.CharField(max_length=10, choices=STATUSES, default=PRESENT)
    score = models.DecimalField(
        max_digits=6, decimal_places=2, null=True, blank=True,
        validators=[MinValueValidator(Decimal('0'))],
    )
    entered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+'
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ['exam_subject', 'enrollment']

    def __str__(self):
        return f"{self.enrollment.student} - {self.exam_subject.subject}: {self.score}"


class ScoreChange(models.Model):
    """Every change to an already entered score, with who and why."""

    SCHOOL_PATH = 'score__enrollment__student__school'
    objects = SchoolScopedManager()

    score = models.ForeignKey(Score, on_delete=models.CASCADE, related_name='changes')
    old_status = models.CharField(max_length=10)
    old_score = models.DecimalField(max_digits=6, decimal_places=2, null=True)
    new_status = models.CharField(max_length=10)
    new_score = models.DecimalField(max_digits=6, decimal_places=2, null=True)
    reason = models.CharField(max_length=300, blank=True)
    changed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+'
    )
    changed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-changed_at']


class ExamEvent(models.Model):
    """Workflow history of an exam (submitted, approved, reopened...)."""

    SCHOOL_PATH = 'exam__academic_year__school'
    objects = SchoolScopedManager()

    ACTIONS = [
        ('created', 'إنشاء'),
        ('submitted', 'إرسال للمراجعة'),
        ('returned', 'إعادة للرصد'),
        ('approved', 'اعتماد'),
        ('published', 'نشر'),
        ('reopened', 'إعادة فتح'),
    ]

    exam = models.ForeignKey(Exam, on_delete=models.CASCADE, related_name='events')
    action = models.CharField(max_length=20, choices=ACTIONS)
    reason = models.CharField(max_length=300, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']


# ----------------------------------------------------------------- transport

class TransportRoute(SchoolOwned):
    """A bus and the way it goes (transport.py)."""

    name = models.CharField(max_length=100)
    driver_name = models.CharField(max_length=100, blank=True)
    driver_phone = models.CharField(max_length=20, blank=True)
    vehicle = models.CharField(max_length=60, blank=True)
    seats = models.PositiveSmallIntegerField(null=True, blank=True)
    monthly_fee = models.DecimalField(max_digits=12, decimal_places=2, default=0,
                                      validators=[MinValueValidator(Decimal('0'))])
    notes = models.CharField(max_length=300, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['school', 'name'], name='route_name_unique_per_school')]


class Rider(models.Model):
    """A student's place on a route."""

    SCHOOL_PATH = 'student__school'
    objects = SchoolScopedManager()

    student = models.OneToOneField(Student, on_delete=models.CASCADE, related_name='rider')
    route = models.ForeignKey(TransportRoute, on_delete=models.CASCADE, related_name='riders')
    stop = models.CharField(max_length=100, blank=True)
    # Empty: the route's fee.
    monthly_fee = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True,
                                      validators=[MinValueValidator(Decimal('0'))])


class TransportMonth(models.Model):
    """The charge made for a rider's month, so it is made once; deleting the charge allows it again."""

    SCHOOL_PATH = 'enrollment__student__school'
    objects = SchoolScopedManager()

    enrollment = models.ForeignKey(Enrollment, on_delete=models.CASCADE, related_name='transport_months')
    month = models.DateField()  # its first day
    charge = models.OneToOneField(Charge, on_delete=models.CASCADE, related_name='transport_month')

    class Meta:
        constraints = [models.UniqueConstraint(fields=['enrollment', 'month'], name='transport_charged_once_a_month')]


# ------------------------------------------------------ expenses & payroll

class ExpenseCategory(SchoolOwned):
    name = models.CharField(max_length=100)
    order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['order', 'name']
        constraints = [
            models.UniqueConstraint(fields=['school', 'name'], name='expense_category_unique_per_school'),
        ]

    def __str__(self):
        return self.name


class Expense(SchoolOwned):
    """
    Money spent (rent, electricity, maintenance...). Never deleted: a
    mistake is voided by an admin with a reason and stays visible.
    Salaries and advances are recorded through payroll, not here.
    """

    category = models.ForeignKey(ExpenseCategory, on_delete=models.PROTECT, related_name='expenses')
    # The stage it was spent for; empty: the whole school (rent, electricity, guards...).
    stage = models.ForeignKey('Stage', null=True, blank=True, on_delete=models.PROTECT, related_name='expenses')
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))])
    spent_on = models.DateField(default=timezone.localdate)
    description = models.CharField(max_length=300)
    payee = models.CharField(max_length=150, blank=True)
    method = models.CharField(max_length=20, choices=Payment.METHODS, default='cash')
    reference = models.CharField(max_length=100, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    void_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['-spent_on', '-id']

    def __str__(self):
        return f"{self.category} - {self.amount}"


class Employee(SchoolOwned):
    """Anyone the school pays a salary to (teachers, staff, workers)."""

    name = models.CharField(max_length=150)
    job_title = models.CharField(max_length=100, blank=True)
    phone = models.CharField(max_length=20, blank=True)
    base_salary = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0'))])
    # For those paid by the lesson, alone or beside a base salary.
    lesson_rate = models.DecimalField(max_digits=12, decimal_places=2, default=0, validators=[MinValueValidator(Decimal('0'))])
    # The stage whose report their salary counts in; empty: the whole school.
    stage = models.ForeignKey('Stage', null=True, blank=True, on_delete=models.PROTECT, related_name='employees')
    # The teacher's own account, whose timetable tells how many lessons they gave (lesson_counts.py).
    account = models.OneToOneField(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='employee')
    hired_on = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    notes = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-is_active', 'name']

    def __str__(self):
        return self.name


class SalaryAdvance(models.Model):
    """
    Money advanced to an employee (سلفة), repaid by deductions from the
    following payrolls, `monthly_deduction` at a time.
    """

    SCHOOL_PATH = 'employee__school'
    objects = SchoolScopedManager()

    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name='advances')
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))])
    monthly_deduction = models.DecimalField(
        max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))]
    )
    given_on = models.DateField(default=timezone.localdate)
    method = models.CharField(max_length=20, choices=Payment.METHODS, default='cash')
    notes = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['given_on', 'id']
        constraints = [
            models.CheckConstraint(
                condition=models.Q(monthly_deduction__lte=models.F('amount')),
                name='advance_installment_not_above_amount',
            ),
        ]


class CashMove(SchoolOwned):
    """
    Cash put in the box or taken out of it that is neither income nor
    spending: a bank deposit, money handed to the owner (cash.py). Never
    deleted, only voided with a reason.
    """

    IN = ('bank_in', 'owner_in', 'other_in')
    KINDS = [
        ('bank_out', 'إيداع في البنك'), ('owner_out', 'تسليم للمالك'), ('other_out', 'إخراج آخر'),
        ('bank_in', 'سحب من البنك'), ('owner_in', 'استلام من المالك'), ('other_in', 'إدخال آخر'),
    ]

    kind = models.CharField(max_length=10, choices=KINDS)
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))])
    note = models.CharField(max_length=300, blank=True)
    attempt = models.UUIDField(null=True, blank=True)  # as Payment.attempt
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    void_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['school', 'attempt'], name='cash_move_once_per_attempt'),
        ]

    def __str__(self):
        return f'{self.get_kind_display()} - {self.amount}'


class ExamRemittance(SchoolOwned):
    """Exam fees handed on to the authority (exam_fees.py). Never deleted, only voided with a reason."""

    academic_year = models.ForeignKey(AcademicYear, on_delete=models.PROTECT, related_name='+')
    grade_level = models.ForeignKey(GradeLevel, on_delete=models.PROTECT, related_name='+')
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))])
    paid_to = models.CharField(max_length=150)
    receipt_number = models.CharField(max_length=60, blank=True)  # on the paper the authority gave
    method = models.CharField(max_length=20, choices=Payment.METHODS, default='cash')
    reference = models.CharField(max_length=100, blank=True)
    paid_on = models.DateField()
    note = models.CharField(max_length=300, blank=True)
    attempt = models.UUIDField(null=True, blank=True)  # as Payment.attempt
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    void_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['school', 'attempt'], name='exam_remittance_once_per_attempt'),
        ]

    def __str__(self):
        return f'{self.grade_level} - {self.amount}'


class CashCount(SchoolOwned):
    """The cash found in the box at one moment, against what the books say it should hold (cash.py)."""

    counted_at = models.DateTimeField(auto_now_add=True)
    counted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='+')
    # What the count before it found; empty, with `expected` and `moved`, for the first.
    opening = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    expected = models.DecimalField(max_digits=16, decimal_places=2, null=True, blank=True)
    counted = models.DecimalField(max_digits=14, decimal_places=2, validators=[MinValueValidator(Decimal('0'))])
    note = models.CharField(max_length=300, blank=True)
    moved = models.JSONField(null=True, blank=True)  # what went in and out since the count before it
    book = models.JSONField()  # the books' running totals, for the count after it
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    void_reason = models.CharField(max_length=300, blank=True)

    @property
    def difference(self):
        """Below zero: money is missing."""
        return None if self.expected is None else self.counted - self.expected

    def __str__(self):
        return f'{self.counted_at:%Y-%m-%d} - {self.counted}'


class PayrollRun(SchoolOwned):
    """
    Salaries of one month. Draft lines can be edited; an admin approves;
    then it is paid, whole or in parts (SalaryPayment), and becomes `paid`
    once nothing is owed. Approved and paid runs count toward advance repayments.
    """

    STATUS_DRAFT = 'draft'
    STATUS_APPROVED = 'approved'
    STATUS_PAID = 'paid'
    STATUSES = [(STATUS_DRAFT, 'مسودة'), (STATUS_APPROVED, 'معتمد'), (STATUS_PAID, 'مصروف')]

    year = models.PositiveIntegerField()
    month = models.PositiveSmallIntegerField()
    status = models.CharField(max_length=10, choices=STATUSES, default=STATUS_DRAFT)
    notes = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    paid_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+'
    )
    paid_on = models.DateField(null=True, blank=True)
    paid_method = models.CharField(max_length=20, choices=Payment.METHODS, blank=True)

    class Meta:
        ordering = ['-year', '-month']
        unique_together = ['school', 'year', 'month']
        constraints = [
            models.CheckConstraint(condition=models.Q(month__gte=1, month__lte=12), name='payroll_month_valid'),
        ]

    def __str__(self):
        return f"{self.month}/{self.year}"


class PayrollLine(models.Model):

    SCHOOL_PATH = 'run__school'
    objects = SchoolScopedManager()
    run = models.ForeignKey(PayrollRun, on_delete=models.CASCADE, related_name='lines')
    employee = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name='payroll_lines')
    base_salary = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0'))])
    lessons = models.PositiveSmallIntegerField(default=0)
    lesson_rate = models.DecimalField(max_digits=12, decimal_places=2, default=0, validators=[MinValueValidator(Decimal('0'))])
    allowances = models.DecimalField(max_digits=12, decimal_places=2, default=0,
                                     validators=[MinValueValidator(Decimal('0'))])
    deductions = models.DecimalField(max_digits=12, decimal_places=2, default=0,
                                     validators=[MinValueValidator(Decimal('0'))])
    advance_deduction = models.DecimalField(max_digits=12, decimal_places=2, default=0,
                                            validators=[MinValueValidator(Decimal('0'))])
    notes = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ['employee__name']
        unique_together = ['run', 'employee']

    @property
    def lesson_pay(self):
        return self.lessons * self.lesson_rate

    @property
    def net(self):
        return self.base_salary + self.lesson_pay + self.allowances - self.deductions - self.advance_deduction


class SalaryPayment(models.Model):
    """An amount handed to an employee of one month's salary (salary_payments.py)."""

    SCHOOL_PATH = 'line__run__school'
    objects = SchoolScopedManager()

    line = models.ForeignKey(PayrollLine, on_delete=models.PROTECT, related_name='payments')
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal('0.01'))])
    paid_on = models.DateField()
    method = models.CharField(max_length=20, choices=Payment.METHODS, default='cash')
    attempt = models.UUIDField(null=True, blank=True, db_index=True)  # shared by the amounts of one press
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    voided_at = models.DateTimeField(null=True, blank=True)
    voided_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    void_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['-paid_on', '-id']


# ------------------------------------------------------------ platform / SaaS

class Plan(models.Model):
    """A subscription tier. Limits are null when unlimited."""

    name = models.CharField(max_length=100, unique=True)
    monthly_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    max_students = models.PositiveIntegerField(null=True, blank=True)
    max_staff = models.PositiveIntegerField(null=True, blank=True)
    description = models.CharField(max_length=300, blank=True)
    # The school's public profile page on the platform comes with the plan.
    includes_page = models.BooleanField(default=False)
    includes_portal = models.BooleanField(default=False)
    # Enterprise: the owner runs several schools from one account (each with its own subscription).
    includes_multi_school = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return self.name


class Subscription(models.Model):
    """
    A school's subscription. Paid time is a date: it runs until
    `period_end`, extended by each recorded payment. Complimentary
    subscriptions never expire (the platform owner's own school).
    """

    school = models.OneToOneField(School, on_delete=models.CASCADE, related_name='subscription')
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name='subscriptions')
    is_trial = models.BooleanField(default=True)
    period_end = models.DateField()
    complimentary = models.BooleanField(default=False)
    # The public profile page as an add-on, for plans that don't include it.
    page_addon = models.BooleanField(default=False)
    portal_addon = models.BooleanField(default=False)
    notes = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.school} - {self.plan}'


class SubscriptionPayment(models.Model):
    """Money a school paid the platform. Payments are voided, never deleted."""

    METHODS = [('bank', 'تحويل بنكي'), ('cash', 'نقداً'), ('other', 'أخرى')]

    school = models.ForeignKey(School, on_delete=models.PROTECT, related_name='subscription_payments')
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name='+')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    months = models.PositiveIntegerField()
    method = models.CharField(max_length=10, choices=METHODS, default='bank')
    reference = models.CharField(max_length=100, blank=True)
    period_start = models.DateField()
    period_end = models.DateField()
    previous_period_end = models.DateField()
    previous_is_trial = models.BooleanField(default=False)
    # The plan before this payment, put back if it is voided. Empty on
    # payments recorded before it was kept.
    previous_plan = models.ForeignKey(Plan, on_delete=models.PROTECT, null=True, blank=True, related_name='+')
    paid_at = models.DateTimeField(default=timezone.now)
    recorded_by = models.ForeignKey('auth.User', on_delete=models.PROTECT, related_name='+')
    voided_at = models.DateTimeField(null=True, blank=True)
    void_reason = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ['-paid_at', '-id']


class PlatformEvent(models.Model):
    """Audit trail of what platform admins did to schools and subscriptions."""

    school = models.ForeignKey(School, on_delete=models.CASCADE, null=True, blank=True, related_name='platform_events')
    user = models.ForeignKey('auth.User', on_delete=models.SET_NULL, null=True, related_name='+')
    action = models.CharField(max_length=50)
    details = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']


class Visit(models.Model):
    """
    One page view, for the platform's statistics. No IP address is stored:
    the visitor is a random id the browser keeps, and the country comes
    from a proxy header or the browser's time zone.
    """

    SECTIONS = [('public', 'الموقع العام'), ('dashboard', 'لوحة الإدارة')]
    DEVICES = [('mobile', 'هاتف'), ('tablet', 'جهاز لوحي'), ('desktop', 'حاسوب')]

    visitor_id = models.CharField(max_length=36, db_index=True)
    session_id = models.CharField(max_length=36)
    section = models.CharField(max_length=10, choices=SECTIONS)
    path = models.CharField(max_length=200)
    referrer = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=2, blank=True)
    device = models.CharField(max_length=10, choices=DEVICES)
    os = models.CharField(max_length=30, blank=True)
    brand = models.CharField(max_length=30, blank=True)
    model = models.CharField(max_length=50, blank=True)
    browser = models.CharField(max_length=30, blank=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ['-created_at']


class PlatformRequest(models.Model):
    """
    A request from the platform's public website: a free trial, a demo or
    a question. The requester follows it with its tracking code and phone.
    """

    KIND_TRIAL, KIND_DEMO, KIND_QUESTION, KIND_UPGRADE = 'trial', 'demo', 'question', 'upgrade'
    KINDS = [(KIND_TRIAL, 'تجربة مجانية'), (KIND_DEMO, 'عرض توضيحي'), (KIND_QUESTION, 'استفسار'),
             (KIND_UPGRADE, 'ترقية الباقة')]

    NEW, CONTACTED, SCHEDULED, TRIAL, DONE, CLOSED = 'new', 'contacted', 'scheduled', 'trial', 'done', 'closed'
    STATUSES = [
        (NEW, 'تم الاستلام'),
        (CONTACTED, 'تم التواصل'),
        (SCHEDULED, 'تم تحديد موعد'),
        (TRIAL, 'بدأت التجربة'),
        (DONE, 'مكتمل'),
        (CLOSED, 'مغلق'),
    ]

    code = models.CharField(max_length=12, unique=True)
    kind = models.CharField(max_length=10, choices=KINDS)
    status = models.CharField(max_length=10, choices=STATUSES, default=NEW)
    contact_name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20)
    email = models.EmailField(blank=True)
    school_name = models.CharField(max_length=150, blank=True)
    role = models.CharField(max_length=50, blank=True)
    city = models.CharField(max_length=50, blank=True)
    students_estimate = models.PositiveIntegerField(null=True, blank=True)
    plan = models.ForeignKey(Plan, on_delete=models.SET_NULL, null=True, blank=True, related_name='requests')
    preferred_time = models.CharField(max_length=50, blank=True)
    message = models.TextField(blank=True)
    internal_notes = models.TextField(blank=True)
    school = models.ForeignKey(School, on_delete=models.SET_NULL, null=True, blank=True, related_name='requests')
    # An owner asking for another school from their dashboard: it joins their account when created.
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
                              related_name='school_requests')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return self.code


class PlatformRequestUpdate(models.Model):
    """A step in a request's timeline. The note is shown to the requester."""

    request = models.ForeignKey(PlatformRequest, on_delete=models.CASCADE, related_name='updates')
    status = models.CharField(max_length=10, choices=PlatformRequest.STATUSES)
    note = models.CharField(max_length=500, blank=True)
    user = models.ForeignKey('auth.User', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']


def _page_upload(instance, filename):
    import os
    import secrets
    ext = os.path.splitext(filename)[1].lower()[:5] or '.jpg'
    return f'schools/{instance.school_id}/{secrets.token_hex(8)}{ext}'


class SchoolPage(models.Model):
    """
    A school's public profile page on the platform, at /s/<slug>. Shown
    only when published by the school and enabled by its subscription
    (included in the plan, or the add-on).
    """

    THEMES = [
        ('green', 'أخضر'), ('blue', 'أزرق'), ('teal', 'فيروزي'), ('indigo', 'نيلي'),
        ('maroon', 'عنابي'), ('orange', 'برتقالي'),
    ]
    # How the page is laid out; each school picks one (site/schoolPage/).
    LAYOUTS = [('classic', 'كلاسيكي'), ('modern', 'عصري'), ('formal', 'رسمي'),
               ('corporate', 'مؤسسي'), ('campus', 'مجمّع تعليمي')]

    school = models.OneToOneField(School, on_delete=models.CASCADE, related_name='page')
    is_published = models.BooleanField(default=False)
    tagline = models.CharField(max_length=200, blank=True)
    about = models.TextField(blank=True)
    founded_year = models.PositiveSmallIntegerField(null=True, blank=True)
    theme = models.CharField(max_length=10, choices=THEMES, default='green')
    layout = models.CharField(max_length=10, choices=LAYOUTS, default='classic')
    logo = models.ImageField(upload_to=_page_upload, blank=True)
    cover = models.ImageField(upload_to=_page_upload, blank=True)
    highlights = models.JSONField(default=list, blank=True)  # [{"title": ..., "text": ...}]
    show_stages = models.BooleanField(default=True)
    show_student_count = models.BooleanField(default=False)
    # Links to the owner's other schools with a live page (Enterprise groups). Off until the school turns it on.
    show_group = models.BooleanField(default=False)
    # Each grade's fees this year, from the dashboard's fee plans (never typed twice).
    show_fees = models.BooleanField(default=False)
    admissions_open = models.BooleanField(default=False)
    admissions_note = models.CharField(max_length=300, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    whatsapp = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=300, blank=True)
    map_url = models.URLField(max_length=500, blank=True)
    facebook_url = models.URLField(max_length=300, blank=True)
    accept_messages = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'page: {self.school}'


# ------------------------------------------------------------------ portal

class PortalAccount(SchoolOwned):
    """
    A parent or a student signing in to the school's portal (portal.py).
    Not a staff account: it has no StaffProfile, so the dashboard and its
    API refuse it. A guardian is identified by phone (last 9 digits) and
    sees every student of the school whose parent_phone or parent2_phone
    matches; a
    student account belongs to one student.

    The school hands out a one-time activation code; the account holder
    uses it to choose a password. A new code (for a forgotten password)
    works the same way.
    """

    KIND_GUARDIAN = 'guardian'
    KIND_STUDENT = 'student'
    KINDS = [(KIND_GUARDIAN, 'ولي أمر'), (KIND_STUDENT, 'طالب')]

    kind = models.CharField(max_length=10, choices=KINDS)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='portal_account')
    phone = models.CharField(max_length=9, blank=True)  # guardians: last 9 digits
    student = models.ForeignKey(Student, null=True, blank=True, on_delete=models.CASCADE,
                                related_name='portal_accounts')
    is_active = models.BooleanField(default=True)
    activated_at = models.DateTimeField(null=True, blank=True)
    code_hash = models.CharField(max_length=128, blank=True)
    code_expires_at = models.DateTimeField(null=True, blank=True)
    failed_attempts = models.PositiveSmallIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    # Bumped to sign the account out everywhere: tokens carry the version.
    token_version = models.PositiveIntegerField(default=0)
    last_login_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['school', 'phone'], condition=models.Q(kind='guardian'),
                                    name='portal_one_guardian_per_phone'),
            models.UniqueConstraint(fields=['student'], condition=models.Q(kind='student'),
                                    name='portal_one_account_per_student'),
        ]

    def __str__(self):
        return f'{self.get_kind_display()}: {self.phone or self.student_id}'


class PortalEvent(SchoolOwned):
    """Sign-ins, activations and codes issued, shown to the school."""

    ACTIONS = [
        ('code_issued', 'إصدار رمز دخول'),
        ('activated', 'تفعيل الحساب'),
        ('login', 'تسجيل دخول'),
        ('login_failed', 'محاولة دخول خاطئة'),
        ('locked', 'قفل مؤقت بعد محاولات خاطئة'),
        ('logout_all', 'خروج من كل الأجهزة'),
        ('disabled', 'إيقاف الحساب'),
        ('enabled', 'تفعيل الحساب من المدرسة'),
    ]

    account = models.ForeignKey(PortalAccount, on_delete=models.CASCADE, related_name='events')
    action = models.CharField(max_length=20, choices=ACTIONS)
    staff = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                              related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']


# ------------------------------------------------------------- family messages

class PrivateStorage(FileSystemStorage):
    """PRIVATE_MEDIA_ROOT, read when used so tests can point it elsewhere."""

    @property
    def base_location(self):
        return str(settings.PRIVATE_MEDIA_ROOT)

    @property
    def location(self):
        return os.path.abspath(self.base_location)

    @property
    def base_url(self):
        return None


def _private_storage():
    return PrivateStorage()


def _attachment_path(instance, filename):
    ext = filename.rsplit('.', 1)[-1].lower() if '.' in filename else 'bin'
    return f'messages/{instance.conversation.school_id}/{uuid.uuid4().hex}.{ext}'


class Conversation(SchoolOwned):
    """A thread between a family (portal account) and the school, about one student."""

    TOPIC_FEES = 'fees'
    TOPIC_RESULTS = 'results'
    TOPIC_REGISTRATION = 'registration'
    TOPIC_GENERAL = 'general'
    TOPICS = [
        (TOPIC_FEES, 'الرسوم'),
        (TOPIC_RESULTS, 'النتائج'),
        (TOPIC_REGISTRATION, 'التسجيل والبيانات'),
        (TOPIC_GENERAL, 'عام'),
    ]
    STATUS_OPEN = 'open'
    STATUS_ANSWERED = 'answered'
    STATUS_CLOSED = 'closed'
    STATUSES = [
        (STATUS_OPEN, 'بانتظار الرد'),
        (STATUS_ANSWERED, 'تم الرد'),
        (STATUS_CLOSED, 'مغلقة'),
    ]

    student = models.ForeignKey('Student', on_delete=models.CASCADE, related_name='conversations')
    account = models.ForeignKey(PortalAccount, null=True, on_delete=models.SET_NULL, related_name='conversations')
    topic = models.CharField(max_length=20, choices=TOPICS, default=TOPIC_GENERAL)
    subject = models.CharField(max_length=150)
    status = models.CharField(max_length=10, choices=STATUSES, default=STATUS_OPEN)
    unread_by_school = models.BooleanField(default=True)
    unread_by_family = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    last_message_at = models.DateTimeField(default=timezone.now)
    first_reply_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-last_message_at', '-id']
        indexes = [models.Index(fields=['school', 'status', 'topic'])]

    def __str__(self):
        return self.subject


class ConversationMessage(models.Model):
    FAMILY = 'family'
    STAFF = 'staff'
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='messages')
    sender_kind = models.CharField(max_length=10, choices=[(FAMILY, 'الأسرة'), (STAFF, 'المدرسة')])
    sender_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                    related_name='+')
    body = models.TextField(max_length=4000)
    attachment = models.FileField(upload_to=_attachment_path, storage=_private_storage, blank=True)
    attachment_name = models.CharField(max_length=150, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']


class CannedReply(SchoolOwned):
    """Ready answers the school writes once and picks when replying."""

    title = models.CharField(max_length=80)
    body = models.TextField(max_length=2000)

    class Meta:
        ordering = ['title']


class PushSubscription(SchoolOwned):
    """A browser that asked for portal notifications (Web Push)."""

    account = models.ForeignKey(PortalAccount, on_delete=models.CASCADE, related_name='push_subscriptions')
    endpoint = models.URLField(max_length=500, unique=True)
    p256dh = models.CharField(max_length=200)
    auth = models.CharField(max_length=100)
    key_id = models.CharField(max_length=16)  # which server key it was made for
    created_at = models.DateTimeField(auto_now_add=True)


class Announcement(SchoolOwned):
    """News from the school to the families of all its students, or of some grades and classes (announcements.py)."""

    title = models.CharField(max_length=120)
    body = models.TextField(max_length=2000)
    # Said outright: a grade that is later deleted must not leave an empty choice that reads as «everyone».
    whole_school = models.BooleanField(default=False)
    grades = models.ManyToManyField(GradeLevel, blank=True, related_name='announcements')
    sections = models.ManyToManyField(Section, blank=True, related_name='announcements')
    shown_until = models.DateField()
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    edited_at = models.DateTimeField(null=True, blank=True)
    withdrawn_at = models.DateTimeField(null=True, blank=True)
    seen_by = models.ManyToManyField(PortalAccount, blank=True, related_name='seen_announcements')
    attempt = models.UUIDField()  # one per publishing, so a retry on a weak connection publishes once

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['school', 'attempt'], name='announcement_attempt_unique'),
        ]

    def __str__(self):
        return self.title


class ChangeLog(SchoolOwned):
    """One student's (or one fee plan's) changes in one operation: written by changes.py, never edited or deleted."""

    ACTIONS = [
        ('create', 'إضافة طالب'), ('import', 'إضافة طلاب من ملف Excel'), ('edit', 'تعديل بيانات الطالب'),
        ('delete', 'حذف طالب'), ('enroll', 'قيد في عام'), ('close', 'قرار نهاية العام'),
        ('promote', 'نقل الطلاب إلى العام التالي'), ('sections', 'توزيع الفصول'), ('joining', 'تاريخ الالتحاق ورسومه'),
        ('charge_add', 'إضافة مطالبة'), ('charge_edit', 'تعديل مطالبة'), ('charge_delete', 'حذف مطالبة'),
        ('discount', 'خصم بالنسبة على الأقساط'), ('plan', 'خطة الرسوم'), ('plan_apply', 'إصدار رسوم الخطة'),
        ('exam_issue', 'إصدار رسوم الامتحان'), ('exam_withdraw', 'سحب رسوم الامتحان'),
        ('exam_convert', 'تحويل رسوم إلى رسوم امتحان'), ('letter', 'شهادة نقل'), ('letter_void', 'إلغاء شهادة نقل'),
        ('slip_drop', 'حذف سند مؤقت لم يُسجَّل'), ('transport', 'رسوم الترحيل الشهرية'),
    ]

    # Empty for a fee plan and for a student who was deleted: `subject` still says who or what it was.
    student = models.ForeignKey(Student, null=True, on_delete=models.SET_NULL, related_name='changes')
    subject = models.CharField(max_length=250)
    code = models.CharField(max_length=20, blank=True)
    # Where the student was at the time: a stage's manager sees what happened in their stage.
    stage = models.ForeignKey(Stage, null=True, on_delete=models.SET_NULL, related_name='+')
    action = models.CharField(max_length=20, choices=ACTIONS)
    batch = models.UUIDField(db_index=True)  # shared by the students of one operation
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='+')
    items = models.JSONField()  # [{field, of, old, new}]
    money = models.BooleanField()  # touches fees or discounts
    data = models.BooleanField()  # touches the student's details or enrollment
    created_at = models.DateTimeField()

    class Meta:
        ordering = ['-id']
        indexes = [models.Index(fields=['school', '-created_at'], name='changelog_school_time')]


# ------------------------------------------------------------------ sign-in security

class LoginFailure(models.Model):
    """A failed sign-in, kept for a day to slow down password guessing (see login_guard.py)."""
    key = models.CharField(max_length=200, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)


class TwoFactor(models.Model):
    """An authenticator-app secret (TOTP). Active once enabled_at is set."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='two_factor')
    secret = models.CharField(max_length=64)
    enabled_at = models.DateTimeField(null=True, blank=True)
    last_step = models.BigIntegerField(default=0)  # a code is accepted once


# ------------------------------------------------------------ stage scoping
#
# Like schools (tenancy.py), stages scope every query: when a request runs
# for an account limited to some stages, the default manager of each model
# below returns only those stages' rows. A record's stage is its grade's;
# a student's is the grade of their latest enrollment.

def students_in_stages(stages):
    from django.db.models import OuterRef, Subquery
    latest = (Enrollment._base_manager.filter(student=OuterRef('pk'))
              .order_by('-academic_year__start_date', '-id').values('grade_level__school_stage')[:1])
    return Student._base_manager.alias(_latest_stage=Subquery(latest)).filter(_latest_stage__in=stages).values('pk')


def _by_path(path):
    return staticmethod(lambda queryset, stages: queryset.filter(**{f'{path}__in': stages}))


def _by_student(path):
    return staticmethod(lambda queryset, stages: queryset.filter(**{f'{path}__in': students_in_stages(stages)}))


def _portal_accounts(queryset, stages):
    # Student accounts follow their student; a guardian's follows any of their children here.
    visible = Student._base_manager.filter(pk__in=students_in_stages(stages))
    from .arabic import digits_only
    phones = {digits_only(p)[-9:] for pair in visible.values_list('parent_phone', 'parent2_phone') for p in pair if p}
    return queryset.filter(models.Q(student__in=visible.values('pk'))
                           | models.Q(student__isnull=True, phone__in=phones))


def _announcements(queryset, stages):
    # Subqueries, not joins: one that names two grades of the stage is still one row.
    grades = Announcement.grades.through.objects.filter(gradelevel__school_stage__in=stages)
    sections = Announcement.sections.through.objects.filter(section__grade_level__school_stage__in=stages)
    return queryset.filter(models.Q(whole_school=True) | models.Q(pk__in=grades.values('announcement'))
                           | models.Q(pk__in=sections.values('announcement')))


for _model, _scope in {
    Stage: _by_path('pk'),
    GradeLevel: _by_path('school_stage'),
    Section: _by_path('grade_level__school_stage'),
    Enrollment: _by_path('grade_level__school_stage'),
    CertificateCandidate: _by_path('enrollment__grade_level__school_stage'),
    StudentLetter: _by_path('enrollment__grade_level__school_stage'),
    Attendance: _by_path('enrollment__grade_level__school_stage'),
    FeePlan: _by_path('grade_level__school_stage'),
    FeePlanItem: _by_path('plan__grade_level__school_stage'),
    Charge: _by_path('enrollment__grade_level__school_stage'),
    Payment: _by_path('enrollment__grade_level__school_stage'),
    PaymentAllocation: _by_path('payment__enrollment__grade_level__school_stage'),
    Receipt: _by_path('payment__enrollment__grade_level__school_stage'),
    PendingTransfer: _by_path('enrollment__grade_level__school_stage'),
    ExamRemittance: _by_path('grade_level__school_stage'),
    GradeSubject: _by_path('grade_level__school_stage'),
    TeacherAssignment: _by_path('grade_level__school_stage'),
    Exam: _by_path('grade_level__school_stage'),
    Lesson: _by_path('grade_level__school_stage'),
    LessonCover: _by_path('grade_level__school_stage'),
    ExamSubject: _by_path('exam__grade_level__school_stage'),
    ExamEvent: _by_path('exam__grade_level__school_stage'),
    Score: _by_path('enrollment__grade_level__school_stage'),
    ScoreChange: _by_path('score__enrollment__grade_level__school_stage'),
    Student: _by_student('pk'),
    UniformStatus: _by_student('student'),
    Rider: _by_student('student'),
    TransportMonth: _by_path('enrollment__grade_level__school_stage'),
    BookStatus: _by_student('student'),
    Result: _by_student('student'),
    SubjectResult: _by_student('result__student'),
    Conversation: _by_student('student'),
    PortalAccount: staticmethod(_portal_accounts),
    Announcement: staticmethod(_announcements),
    ChangeLog: _by_path('stage'),
    # Money out: a stage sees what was spent for it; school-wide items only in the whole school's view.
    Expense: _by_path('stage'),
    Employee: _by_path('stage'),
    SalaryAdvance: _by_path('employee__stage'),
    PayrollLine: _by_path('employee__stage'),
    SalaryPayment: _by_path('line__employee__stage'),
}.items():
    _model.scope_to_stages = _scope
