"""
Models for School Management System.
"""

import uuid
from decimal import Decimal

from django.core.validators import MinValueValidator
from django.conf import settings
from django.db import models
from django.utils import timezone


class Student(models.Model):
    """
    The permanent student file. Grade, specialization and fees live on the
    yearly Enrollment so that past years stay intact.
    """
    
    SPECIALIZATIONS = [
        ('Gen', 'عام'),
        ('Sci', 'علمي'),
        ('Lit', 'أدبي'),
    ]
    
    student_code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=200)
    phone = models.CharField(max_length=20, blank=True)
    address = models.TextField(blank=True)
    parent_name = models.CharField(max_length=200)
    parent_phone = models.CharField(max_length=20)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        ordering = ['-created_at']
    
    def __str__(self):
        return f"{self.student_code} - {self.name}"
    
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
    """Role of a staff user. Superusers without a profile act as admins."""

    ROLE_ADMIN = 'admin'
    ROLE_REGISTRAR = 'registrar'
    ROLE_FINANCE = 'finance'
    ROLE_ACADEMIC = 'academic'
    ROLES = [
        (ROLE_ADMIN, 'الإدارة'),
        (ROLE_REGISTRAR, 'التسجيل'),
        (ROLE_FINANCE, 'المالية'),
        (ROLE_ACADEMIC, 'الشؤون الأكاديمية'),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='staff_profile'
    )
    role = models.CharField(max_length=20, choices=ROLES)

    def __str__(self):
        return f"{self.user.username} ({self.get_role_display()})"


class AcademicYear(models.Model):
    """A school year, e.g. 2025-2026. Exactly one may be marked current."""

    name = models.CharField(max_length=20, unique=True)
    start_date = models.DateField()
    end_date = models.DateField()
    is_current = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-start_date']
        constraints = [
            models.UniqueConstraint(
                fields=['is_current'], condition=models.Q(is_current=True),
                name='single_current_academic_year',
            ),
            models.CheckConstraint(
                check=models.Q(end_date__gt=models.F('start_date')),
                name='academic_year_end_after_start',
            ),
        ]

    def __str__(self):
        return self.name

    @classmethod
    def get_current(cls):
        return cls.objects.filter(is_current=True).first()


class GradeLevel(models.Model):
    """
    A grade in the school's ladder (KG, primary, intermediate, secondary).
    `order` defines promotion: the next active grade by order.
    """

    STAGES = [
        ('kg', 'رياض الأطفال'),
        ('primary', 'الابتدائي'),
        ('intermediate', 'المتوسط'),
        ('secondary', 'الثانوي'),
    ]

    stage = models.CharField(max_length=20, choices=STAGES)
    name = models.CharField(max_length=100, unique=True)
    order = models.PositiveIntegerField(unique=True)
    has_specialization = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ['order']

    def __str__(self):
        return self.name

    def next_level(self):
        return GradeLevel.objects.filter(is_active=True, order__gt=self.order).order_by('order').first()


class Enrollment(models.Model):
    """A student's registration for one academic year in one grade."""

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
    specialization = models.CharField(max_length=3, choices=Student.SPECIALIZATIONS, default='Gen')
    status = models.CharField(max_length=20, choices=STATUSES, default=STATUS_ACTIVE)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-academic_year__start_date']
        unique_together = ['student', 'academic_year']

    def __str__(self):
        return f"{self.student} - {self.academic_year} - {self.grade_level}"

    def totals(self):
        """Net charges, amount paid, amount allocated, remaining and credit."""
        net = self.charges.aggregate(
            s=models.Sum(models.F('amount') - models.F('discount'))
        )['s'] or Decimal('0')
        paid = self.payments.aggregate(s=models.Sum('amount'))['s'] or Decimal('0')
        allocated = PaymentAllocation.objects.filter(charge__enrollment=self).aggregate(
            s=models.Sum('amount')
        )['s'] or Decimal('0')
        return {
            'total_charges': net,
            'total_paid': paid,
            'remaining': net - allocated,
            'credit': paid - allocated,
        }


FEE_KINDS = [
    ('tuition', 'رسوم دراسية'),
    ('registration', 'رسوم تسجيل'),
    ('books', 'كتب'),
    ('uniform', 'زي مدرسي'),
    ('transport', 'ترحيل'),
    ('other', 'أخرى'),
]


class FeePlan(models.Model):
    """The fees for one grade in one academic year."""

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
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='+'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = [models.F('due_date').asc(nulls_last=True), 'installment_number', 'id']
        constraints = [
            models.CheckConstraint(
                check=models.Q(discount__lte=models.F('amount')),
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

    class Meta:
        ordering = ['-paid_at', '-id']

    def __str__(self):
        return f"{self.enrollment.student} - {self.amount}"


class PaymentAllocation(models.Model):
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
    
    student = models.ForeignKey(Student, on_delete=models.PROTECT, related_name='receipts')
    payment = models.OneToOneField(Payment, on_delete=models.PROTECT, related_name='receipt')
    receipt_number = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    # Amount of this transaction; total_paid/remaining_amount are the
    # student's cumulative figures at the moment the receipt was issued.
    amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    total_paid = models.DecimalField(max_digits=10, decimal_places=2)
    remaining_amount = models.DecimalField(max_digits=10, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)
    
    class Meta:
        ordering = ['-created_at']
    
    def __str__(self):
        return f"Receipt {self.receipt_number} - {self.student.name}"


class UniformStatus(models.Model):
    """Uniform delivery status - set when the first tuition installment is fully paid."""
    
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
    """Book delivery status - set when the first tuition installment is fully paid."""
    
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
    """Student academic result (aggregate)."""
    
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


class ContactMessage(models.Model):
    """Contact message from public visitors."""
    
    name = models.CharField(max_length=200)
    email = models.EmailField()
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
