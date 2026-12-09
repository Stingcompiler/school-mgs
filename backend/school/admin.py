"""
Django admin configuration for School app.

Financial records are read-only here: payments, allocations and receipts
must be created through the application so they stay consistent.
"""

from django.contrib import admin
from .models import (
    AcademicYear, BookStatus, Charge, ContactMessage, Enrollment, FeePlan, FeePlanItem,
    GradeLevel, Payment, PaymentAllocation, Receipt, Result, StaffProfile, Student,
    SubjectResult, UniformStatus,
)


class ReadOnlyAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Student)
class StudentAdmin(admin.ModelAdmin):
    list_display = ['student_code', 'name', 'parent_name', 'parent_phone']
    search_fields = ['student_code', 'name', 'parent_name']


@admin.register(StaffProfile)
class StaffProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'role']
    list_filter = ['role']


@admin.register(AcademicYear)
class AcademicYearAdmin(admin.ModelAdmin):
    list_display = ['name', 'start_date', 'end_date', 'is_current']


@admin.register(GradeLevel)
class GradeLevelAdmin(admin.ModelAdmin):
    list_display = ['name', 'stage', 'order', 'has_specialization', 'is_active']
    list_filter = ['stage', 'is_active']


@admin.register(Enrollment)
class EnrollmentAdmin(admin.ModelAdmin):
    list_display = ['student', 'academic_year', 'grade_level', 'specialization', 'status']
    list_filter = ['academic_year', 'grade_level', 'status']
    search_fields = ['student__name', 'student__student_code']


class FeePlanItemInline(admin.TabularInline):
    model = FeePlanItem
    extra = 0


@admin.register(FeePlan)
class FeePlanAdmin(admin.ModelAdmin):
    list_display = ['academic_year', 'grade_level']
    inlines = [FeePlanItemInline]


@admin.register(Charge)
class ChargeAdmin(ReadOnlyAdmin):
    list_display = ['enrollment', 'description', 'amount', 'discount', 'due_date']
    search_fields = ['enrollment__student__name']


@admin.register(Payment)
class PaymentAdmin(ReadOnlyAdmin):
    list_display = ['enrollment', 'amount', 'method', 'reference', 'paid_at', 'received_by']
    list_filter = ['method']
    search_fields = ['enrollment__student__name', 'reference']


@admin.register(PaymentAllocation)
class PaymentAllocationAdmin(ReadOnlyAdmin):
    list_display = ['payment', 'charge', 'amount']


@admin.register(Receipt)
class ReceiptAdmin(ReadOnlyAdmin):
    list_display = ['receipt_number', 'student', 'amount', 'total_paid', 'remaining_amount', 'created_at']
    search_fields = ['student__name', 'receipt_number']


@admin.register(UniformStatus)
class UniformStatusAdmin(admin.ModelAdmin):
    list_display = ['student', 'is_delivered', 'delivered_at']
    list_filter = ['is_delivered']


@admin.register(BookStatus)
class BookStatusAdmin(admin.ModelAdmin):
    list_display = ['student', 'is_delivered', 'delivered_at']
    list_filter = ['is_delivered']


@admin.register(Result)
class ResultAdmin(admin.ModelAdmin):
    list_display = ['student', 'total_score']
    search_fields = ['student__name']


@admin.register(SubjectResult)
class SubjectResultAdmin(admin.ModelAdmin):
    list_display = ['result', 'subject_name', 'score']


@admin.register(ContactMessage)
class ContactMessageAdmin(admin.ModelAdmin):
    list_display = ['name', 'email', 'subject', 'is_read', 'created_at']
    list_filter = ['is_read', 'created_at']
    search_fields = ['name', 'email', 'subject', 'message']
    readonly_fields = ['name', 'email', 'phone', 'subject', 'message', 'created_at']
    list_editable = ['is_read']
