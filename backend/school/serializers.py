"""
Serializers for School Management System.
"""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Sum
from rest_framework import serializers

from .models import (
    AcademicYear, Charge, ContactMessage, Enrollment, FeePlan, FeePlanItem,
    GradeLevel, Payment, PendingTransfer, Receipt, Result, Section, StaffProfile, Stage, Student, SubjectResult,
    FEE_KINDS,
)
from .tenancy import current_school
from .permissions import effective_role, get_role, is_platform_admin, school_for
from . import guardians, joining, services, student_identity

User = get_user_model()


def unique_in_school(serializer, model, field, value, message):
    """Uniqueness within the current school (the scoped manager filters by it)."""
    # Across the whole school, even for an account limited to some stages.
    school = current_school()
    base = model._base_manager
    queryset = (base.filter(**{model.SCHOOL_PATH: school}) if school else base.all()).filter(**{field: value})
    if serializer.instance is not None:
        queryset = queryset.exclude(pk=serializer.instance.pk)
    if queryset.exists():
        raise serializers.ValidationError(message)
    return value


def money(value):
    """Money as a fixed two-decimal string, like DRF's DecimalField output."""
    return f'{Decimal(value or 0):.2f}'


# ------------------------------------------------------------------ users

class UserSerializer(serializers.ModelSerializer):
    """The signed-in user, with the role the frontend uses to show menus."""

    role = serializers.SerializerMethodField()
    role_display = serializers.SerializerMethodField()
    is_platform_admin = serializers.SerializerMethodField()
    school = serializers.SerializerMethodField()
    schools = serializers.SerializerMethodField()
    multi_school = serializers.SerializerMethodField()
    subscription = serializers.SerializerMethodField()
    security = serializers.SerializerMethodField()
    platform_notices = serializers.SerializerMethodField()
    stages = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'is_superuser', 'role', 'role_display',
                  'is_platform_admin', 'school', 'schools', 'multi_school', 'subscription', 'security', 'platform_notices',
                  'stages']
        read_only_fields = fields

    def get_is_platform_admin(self, obj):
        return is_platform_admin(obj)

    def get_stages(self, obj):
        """The stages this account is limited to; null when it works across the whole school."""
        profile = getattr(obj, 'staff_profile', None) if not is_platform_admin(obj) else None
        if profile is None or profile.stage_scope() is None:
            return None
        return [{'id': s.pk, 'name': s.name} for s in profile.stages.all()]

    def get_platform_notices(self, obj):
        """For a school's admins: password links the platform issued for the school's accounts, last 14 days."""
        if is_platform_admin(obj) or get_role(obj) != StaffProfile.ROLE_ADMIN:
            return []
        import datetime
        from django.utils import timezone
        from .models import PlatformEvent
        school = self._school(obj)
        if school is None:
            return []
        events = PlatformEvent.objects.filter(
            school=school, action='admin_reset_link',
            created_at__gte=timezone.now() - datetime.timedelta(days=14),
        )[:5]
        return [{'id': e.pk, 'account': e.details.split(' · ')[0], 'created_at': e.created_at} for e in events]

    def get_security(self, obj):
        """For the operator: whether two-step sign-in is set up, and used for this session."""
        if not is_platform_admin(obj):
            return None
        from .operator_auth import has_mfa, two_factor_enabled
        mfa = self.context.get('mfa')
        if mfa is None:
            request = self.context.get('request')
            mfa = has_mfa(request) if request is not None else False
        return {'two_factor': two_factor_enabled(obj), 'mfa': bool(mfa)}

    def get_school(self, obj):
        if is_platform_admin(obj):
            return None  # the operator works on the platform, never inside a school
        school = self._school(obj)
        return {'id': school.pk, 'name': school.name} if school else None

    def _school(self, obj):
        """The school this request works in (an owner of several picks it with X-School)."""
        request = self.context.get('request')
        school = getattr(request, 'school', None) if request else None
        return school or school_for(obj, request.headers.get('X-School') if request else None)

    def get_subscription(self, obj):
        if is_platform_admin(obj):
            return None
        from .subscriptions import summary
        school = self._school(obj)
        return summary(school) if school else None

    def get_multi_school(self, obj):
        """For an owner: whether their plan lets them run several schools (Enterprise)."""
        if get_role(obj) != StaffProfile.ROLE_ADMIN:
            return None
        from .subscriptions import multi_school_allowed
        return multi_school_allowed(obj)

    def get_schools(self, obj):
        """An owner's schools when they run more than one (for the switcher); else empty."""
        from .permissions import schools_of
        schools = [s for s in schools_of(obj) if s.is_active] if not is_platform_admin(obj) else []
        return [{'id': s.pk, 'name': s.name} for s in schools] if len(schools) > 1 else []

    def get_role(self, obj):
        return get_role(obj)

    def get_role_display(self, obj):
        return dict(StaffProfile.ROLES).get(get_role(obj), '')


class StaffUserSerializer(serializers.ModelSerializer):
    """
    Staff accounts. The owner manages every account and the stages each
    works in; a stage manager creates and manages teacher accounts only.
    """

    role = serializers.ChoiceField(choices=StaffProfile.ROLES, write_only=True)
    password = serializers.CharField(write_only=True, required=False, allow_blank=False)
    stages = serializers.PrimaryKeyRelatedField(queryset=Stage.objects.all(), many=True, required=False,
                                                write_only=True)

    class Meta:
        model = User
        fields = ['id', 'username', 'first_name', 'email', 'is_active', 'role', 'password', 'last_login', 'stages']
        read_only_fields = ['id', 'last_login']

    def get_fields(self):
        fields = super().get_fields()
        fields['stages'].child_relation.queryset = Stage.objects.all()  # the current school's
        return fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['role'] = get_role(instance)
        data['role_display'] = dict(StaffProfile.ROLES).get(data['role'], '')
        profile = getattr(instance, 'staff_profile', None)
        data['stages'] = [{'id': s.pk, 'name': s.name} for s in profile.stages.all()] if profile else []
        creator = profile.created_by if profile else None
        data['created_by'] = creator.username if creator else ''
        data['runs_other_schools'] = self._runs_other_schools(instance)
        return data

    @staticmethod
    def _runs_other_schools(user):
        return user.school_ownerships.exclude(school=current_school()).exists()

    def _by_stage_manager(self):
        request = self.context.get('request')
        return request is not None and get_role(request.user) == StaffProfile.ROLE_STAGE_MANAGER

    def validate(self, attrs):
        if self._by_stage_manager():
            # A stage manager makes teacher accounts only, and never changes a role.
            if self.instance is None:
                attrs['role'] = StaffProfile.ROLE_TEACHER
            elif 'role' in attrs and attrs['role'] != StaffProfile.ROLE_TEACHER:
                raise serializers.ValidationError({'role': 'مدير المرحلة ينشئ حسابات المعلمين فقط.'})
            attrs.pop('stages', None)
        role = attrs.get('role') or (get_role(self.instance) if self.instance is not None else None)
        stages = attrs.get('stages')
        if role == StaffProfile.ROLE_STAGE_MANAGER:
            current = list(self.instance.staff_profile.stages.all()) if self.instance is not None else []
            if not (stages if stages is not None else current):
                raise serializers.ValidationError({'stages': 'اختر مرحلة واحدة على الأقل لمدير المرحلة.'})
        if role not in StaffProfile.STAGE_LIMITED_ROLES and 'role' in attrs:
            attrs['stages'] = []  # the owner and teachers work across all stages
        if self.instance is None and not attrs.get('password'):
            raise serializers.ValidationError({'password': 'كلمة المرور مطلوبة للحساب الجديد.'})
        if attrs.get('password'):
            try:
                validate_password(attrs['password'], user=self.instance)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({'password': list(exc.messages)})
        request = self.context.get('request')
        if (self.instance is not None and request and self.instance.pk != request.user.pk
                and self._runs_other_schools(self.instance)):
            # The account also runs other schools: taking it over from here
            # (new password, or a new email then a reset link) would open
            # those schools too, and deactivating it would lock them out.
            touched = {'password', 'email', 'role'} & set(attrs) or ({'is_active'} if attrs.get('is_active') is False else set())
            if touched:
                raise serializers.ValidationError({'error': (
                    'هذا الحساب يدير مدارس أخرى أيضاً، فلا تُغيَّر كلمة مروره أو بريده أو صلاحيته أو يُعطَّل من هنا. '
                    'يغيّرها صاحب الحساب بنفسه، أو يستعيد كلمة المرور من صفحة الدخول.')})
        if self.instance is not None and request and self.instance.pk == request.user.pk:
            if attrs.get('is_active') is False:
                raise serializers.ValidationError({'is_active': 'لا يمكنك تعطيل حسابك.'})
            if 'role' in attrs and attrs['role'] != StaffProfile.ROLE_ADMIN:
                raise serializers.ValidationError({'role': 'لا يمكنك إزالة صلاحية الإدارة عن حسابك.'})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        role = validated_data.pop('role')
        password = validated_data.pop('password')
        stages = validated_data.pop('stages', [])
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        request = self.context.get('request')
        profile = StaffProfile.objects.create(user=user, role=role, school=current_school(),
                                              created_by=request.user if request else None)
        profile.stages.set(stages)
        return user

    @transaction.atomic
    def update(self, instance, validated_data):
        role = validated_data.pop('role', None)
        password = validated_data.pop('password', None)
        stages = validated_data.pop('stages', None)
        for key, value in validated_data.items():
            setattr(instance, key, value)
        if password:
            instance.set_password(password)
        instance.save()
        if role:
            StaffProfile.objects.filter(user=instance).update(role=role)
        if stages is not None:
            instance.staff_profile.stages.set(stages)
        return instance


# --------------------------------------------------------- years & grades

class AcademicYearSerializer(serializers.ModelSerializer):
    class Meta:
        model = AcademicYear
        fields = ['id', 'name', 'start_date', 'end_date', 'is_current']
        read_only_fields = ['id', 'is_current']

    def validate_name(self, value):
        return unique_in_school(self, AcademicYear, 'name', value, 'يوجد عام دراسي بهذا الاسم.')

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and end <= start:
            raise serializers.ValidationError({'end_date': 'تاريخ النهاية يجب أن يكون بعد تاريخ البداية.'})
        return attrs


class StageSerializer(serializers.ModelSerializer):
    grade_count = serializers.SerializerMethodField()

    class Meta:
        model = Stage
        fields = ['id', 'name', 'order', 'is_active', 'kind', 'grade_count']
        read_only_fields = ['kind']

    def get_grade_count(self, obj):
        return obj.grades.count()

    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError('أدخل اسم المرحلة.')
        return unique_in_school(self, Stage, 'name', value, 'توجد مرحلة بهذا الاسم.')

    def update(self, instance, validated_data):
        stage = super().update(instance, validated_data)
        if 'is_active' in validated_data and not stage.is_active:
            stage.grades.update(is_active=False)  # a stage turned off takes its grades with it
        return stage


class GradeLevelSerializer(serializers.ModelSerializer):
    stage_display = serializers.CharField(source='school_stage.name', read_only=True, default='')
    school_stage = serializers.PrimaryKeyRelatedField(queryset=Stage.objects.all(), required=False)
    sections = serializers.SerializerMethodField()

    class Meta:
        model = GradeLevel
        fields = ['id', 'stage', 'school_stage', 'stage_display', 'name', 'order', 'has_specialization', 'is_active',
                  'sections']
        extra_kwargs = {'stage': {'required': False}}

    def get_sections(self, obj):
        """The classes (فصول) open in this grade."""
        return [{'id': s.pk, 'name': s.name} for s in obj.sections.all() if s.is_active]

    def get_fields(self):
        fields = super().get_fields()
        fields['school_stage'].queryset = Stage.objects.all()  # the current school's, per request
        return fields

    def validate(self, attrs):
        if self.instance is None and not attrs.get('school_stage') and not attrs.get('stage'):
            raise serializers.ValidationError({'school_stage': 'اختر المرحلة.'})
        if attrs.get('school_stage') and 'stage' not in attrs:
            attrs['stage'] = attrs['school_stage'].kind
        return attrs

    def validate_name(self, value):
        return unique_in_school(self, GradeLevel, 'name', value, 'يوجد صف بهذا الاسم.')

    def validate_order(self, value):
        return unique_in_school(self, GradeLevel, 'order', value, 'يوجد صف بنفس الترتيب.')


# ---------------------------------------------------------------- fees

class FeePlanItemSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source='get_kind_display', read_only=True)

    class Meta:
        model = FeePlanItem
        fields = ['id', 'kind', 'kind_display', 'description', 'installment_number', 'amount', 'due_date']
        read_only_fields = ['id']


class FeePlanSerializer(serializers.ModelSerializer):
    items = FeePlanItemSerializer(many=True)
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)
    grade_level_name = serializers.CharField(source='grade_level.name', read_only=True)
    total = serializers.SerializerMethodField()

    class Meta:
        model = FeePlan
        fields = ['id', 'academic_year', 'academic_year_name', 'grade_level', 'grade_level_name',
                  'items', 'total', 'updated_at']
        read_only_fields = ['id', 'updated_at']

    def get_total(self, obj):
        return sum((i.amount for i in obj.items.all()), Decimal('0'))

    def validate(self, attrs):
        if 'items' in attrs and not attrs['items']:
            raise serializers.ValidationError({'items': 'أضف بنداً واحداً على الأقل.'})
        year = attrs.get('academic_year', getattr(self.instance, 'academic_year', None))
        grade = attrs.get('grade_level', getattr(self.instance, 'grade_level', None))
        dup = FeePlan.objects.filter(academic_year=year, grade_level=grade)
        if self.instance:
            dup = dup.exclude(pk=self.instance.pk)
        if dup.exists():
            raise serializers.ValidationError('توجد خطة رسوم لهذا الصف في هذا العام.')
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        items = validated_data.pop('items')
        plan = FeePlan.objects.create(**validated_data)
        for item in items:
            FeePlanItem.objects.create(plan=plan, **item)
        return plan

    @transaction.atomic
    def update(self, instance, validated_data):
        # Changing a plan never rewrites charges already issued to students.
        items = validated_data.pop('items', None)
        for key, value in validated_data.items():
            setattr(instance, key, value)
        instance.save()
        if items is not None:
            instance.items.all().delete()
            for item in items:
                FeePlanItem.objects.create(plan=instance, **item)
        return instance


class ChargeSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source='get_kind_display', read_only=True)
    net_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    paid = serializers.SerializerMethodField()
    remaining = serializers.SerializerMethodField()

    class Meta:
        model = Charge
        fields = ['id', 'enrollment', 'kind', 'kind_display', 'description', 'installment_number',
                  'amount', 'discount', 'discount_reason', 'net_amount', 'paid', 'remaining',
                  'due_date', 'plan_amount', 'plan_due_date', 'created_at']
        read_only_fields = ['id', 'plan_amount', 'plan_due_date', 'created_at']

    def _paid(self, obj):
        if not hasattr(obj, '_paid_cache'):
            obj._paid_cache = sum((a.amount for a in obj.allocations.all()), Decimal('0'))
        return obj._paid_cache

    def get_paid(self, obj):
        return money(self._paid(obj))

    def get_remaining(self, obj):
        return money(obj.net_amount - self._paid(obj))

    def validate(self, attrs):
        amount = attrs.get('amount', getattr(self.instance, 'amount', None))
        discount = attrs.get('discount', getattr(self.instance, 'discount', Decimal('0')))
        if discount and discount > amount:
            raise serializers.ValidationError({'discount': 'الخصم لا يمكن أن يتجاوز قيمة المطالبة.'})
        if discount and not attrs.get('discount_reason', getattr(self.instance, 'discount_reason', '')):
            raise serializers.ValidationError({'discount_reason': 'اذكر سبب الخصم أو الإعفاء.'})
        if self.instance is not None:
            if 'enrollment' in attrs and attrs['enrollment'] != self.instance.enrollment:
                raise serializers.ValidationError({'enrollment': 'لا يمكن نقل مطالبة إلى قيد آخر.'})
            if amount - discount < self._paid(self.instance):
                raise serializers.ValidationError(
                    'لا يمكن أن يقل صافي المطالبة عن المبلغ المسدد منها.'
                )
        return attrs


class EnrollmentSerializer(serializers.ModelSerializer):
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)
    is_current_year = serializers.BooleanField(source='academic_year.is_current', read_only=True)
    grade_level_name = serializers.CharField(source='grade_level.name', read_only=True)
    has_specialization = serializers.BooleanField(source='grade_level.has_specialization', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    specialization_display = serializers.CharField(source='get_specialization_display', read_only=True)
    section_name = serializers.CharField(source='section.name', read_only=True, default='')
    class_name = serializers.CharField(read_only=True)
    totals = serializers.SerializerMethodField()

    class Meta:
        model = Enrollment
        fields = ['id', 'student', 'academic_year', 'academic_year_name', 'is_current_year',
                  'grade_level', 'grade_level_name', 'section', 'section_name', 'class_name',
                  'has_specialization', 'specialization',
                  'specialization_display', 'status', 'status_display', 'notes', 'totals',
                  'joined_on', 'fee_months', 'year_months',
                  'uniform_delivered_at', 'books_delivered_at', 'created_at']
        read_only_fields = fields

    def get_totals(self, obj):
        return {k: money(v) for k, v in obj.totals().items()}


class EnrollmentDetailSerializer(EnrollmentSerializer):
    charges = serializers.SerializerMethodField()
    pending_transfers = serializers.SerializerMethodField()
    certificate = serializers.SerializerMethodField()
    attendance = serializers.SerializerMethodField()

    class Meta(EnrollmentSerializer.Meta):
        fields = EnrollmentSerializer.Meta.fields + ['charges', 'pending_transfers', 'certificate', 'attendance']
        read_only_fields = fields

    def get_charges(self, obj):
        charges = obj.charges.prefetch_related('allocations')
        return ChargeSerializer(charges, many=True).data

    def get_attendance(self, obj):
        from .attendance import summary_of
        return summary_of(obj)

    def get_certificate(self, obj):
        from .certificates import candidate_of
        return candidate_of(obj)

    def get_pending_transfers(self, obj):
        transfers = obj.pending_transfers.filter(decided_at__isnull=True)
        return [{'id': t.pk, 'amount': money(t.amount), 'method_display': t.get_method_display(),
                 'reference': t.reference, 'sent_on': t.sent_on} for t in transfers]


class CloseEnrollmentSerializer(serializers.Serializer):
    decision = serializers.ChoiceField(choices=[
        c for c in Enrollment.STATUSES if c[0] != Enrollment.STATUS_ACTIVE
    ])
    next_year = serializers.PrimaryKeyRelatedField(queryset=AcademicYear.objects, required=False, allow_null=True)
    grade_level = serializers.PrimaryKeyRelatedField(queryset=GradeLevel.objects, required=False, allow_null=True)
    specialization = serializers.ChoiceField(choices=Student.SPECIALIZATIONS, required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)


class NewEnrollmentSerializer(serializers.Serializer):
    """Enroll an existing student in a year (e.g. a returning student)."""
    student = serializers.PrimaryKeyRelatedField(queryset=Student.objects)
    academic_year = serializers.PrimaryKeyRelatedField(queryset=AcademicYear.objects)
    grade_level = serializers.PrimaryKeyRelatedField(queryset=GradeLevel.objects)
    specialization = serializers.ChoiceField(choices=Student.SPECIALIZATIONS, required=False, default='Gen')
    joined_on = serializers.DateField(required=False, allow_null=True)


# --------------------------------------------------------------- payments

class ReceiptSerializer(serializers.ModelSerializer):
    """Serializer for receipts (read-only)."""

    student_name = serializers.CharField(source='student.name', read_only=True)
    student_code = serializers.CharField(source='student.student_code', read_only=True)
    academic_year_name = serializers.CharField(source='payment.enrollment.academic_year.name', read_only=True)
    grade_level_name = serializers.CharField(source='payment.enrollment.grade_level.name', read_only=True)
    method = serializers.CharField(source='payment.method', read_only=True)
    method_display = serializers.CharField(source='payment.get_method_display', read_only=True)
    reference = serializers.CharField(source='payment.reference', read_only=True)
    paid_at = serializers.DateTimeField(source='payment.paid_at', read_only=True)
    received_by = serializers.SerializerMethodField()
    allocations = serializers.SerializerMethodField()
    voided_at = serializers.DateTimeField(source='payment.voided_at', read_only=True)
    void_reason = serializers.CharField(source='payment.void_reason', read_only=True)
    voided_by = serializers.SerializerMethodField()
    parent_phone = serializers.CharField(source='student.parent_phone', read_only=True)
    family = serializers.UUIDField(source='payment.family', read_only=True)
    slip = serializers.CharField(source='payment.slip', read_only=True)
    school_contact = serializers.SerializerMethodField()

    class Meta:
        model = Receipt
        fields = [
            'id', 'number', 'receipt_number', 'student', 'student_name', 'student_code', 'payment',
            'academic_year_name', 'grade_level_name', 'amount', 'total_paid',
            'remaining_amount', 'method', 'method_display', 'reference', 'paid_at',
            'received_by', 'allocations', 'created_at', 'voided_at', 'void_reason', 'voided_by',
            'parent_phone', 'school_contact', 'family', 'slip',
        ]
        read_only_fields = fields

    def get_school_contact(self, obj):
        """Printed under the school's name: what the school set on its page, else its record."""
        # The same for every receipt of a school, and it costs three queries
        # (school, page, subscription): work it out once per list, not per row.
        cache = self.__dict__.setdefault('_contacts', {})
        if obj.school_id not in cache:
            cache[obj.school_id] = self._school_contact(obj.school)
        return cache[obj.school_id]

    @staticmethod
    def _school_contact(school):
        page = getattr(school, 'page', None) if school else None
        from .subscriptions import portal_enabled
        return {
            'phone': (page.phone if page and page.phone else school.phone) if school else '',
            'address': (page.address if page and page.address else school.address) if school else '',
            # Where the family can see this receipt, when the school has the portal.
            'portal_path': f'/portal/{school.slug}' if school and portal_enabled(school) else '',
        }

    def get_received_by(self, obj):
        user = obj.payment.received_by
        return (user.get_full_name() or user.username) if user else ''

    def get_voided_by(self, obj):
        user = obj.payment.voided_by
        return (user.get_full_name() or user.username) if user else ''

    def get_allocations(self, obj):
        if obj.payment.voided_at:  # released on voiding; show what it had covered
            return [{'description': a['description'], 'amount': a['amount']} for a in obj.payment.voided_allocations]
        return [
            {'description': a.charge.description, 'amount': money(a.amount)}
            for a in obj.payment.allocations.all()
        ]


class PaymentSerializer(serializers.ModelSerializer):
    student_name = serializers.CharField(source='enrollment.student.name', read_only=True)
    student_id = serializers.IntegerField(source='enrollment.student_id', read_only=True)
    academic_year_name = serializers.CharField(source='enrollment.academic_year.name', read_only=True)
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    receipt_id = serializers.IntegerField(source='receipt.id', read_only=True)
    receipt_no = serializers.IntegerField(source='receipt.number', read_only=True)

    class Meta:
        model = Payment
        fields = ['id', 'enrollment', 'student_id', 'student_name', 'academic_year_name', 'amount',
                  'method', 'method_display', 'reference', 'notes', 'paid_at', 'receipt_id', 'receipt_no', 'voided_at',
                  'void_reason']
        read_only_fields = fields


class PendingTransferSerializer(serializers.ModelSerializer):
    student_id = serializers.IntegerField(source='enrollment.student_id', read_only=True)
    student_name = serializers.CharField(source='enrollment.student.name', read_only=True)
    student_code = serializers.CharField(source='enrollment.student.student_code', read_only=True)
    parent_phone = serializers.CharField(source='enrollment.student.parent_phone', read_only=True)
    class_name = serializers.CharField(source='enrollment.class_name', read_only=True)
    academic_year_name = serializers.CharField(source='enrollment.academic_year.name', read_only=True)
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    charge_description = serializers.CharField(source='charge.description', read_only=True, default='')
    family_total = serializers.CharField(read_only=True)
    family_count = serializers.IntegerField(read_only=True)
    created_by = serializers.SerializerMethodField()
    decided_by = serializers.SerializerMethodField()

    class Meta:
        model = PendingTransfer
        fields = ['id', 'enrollment', 'student_id', 'student_name', 'student_code', 'parent_phone', 'class_name',
                  'academic_year_name', 'amount', 'method', 'method_display', 'reference', 'notes', 'sent_on',
                  'charge_description', 'created_by', 'created_at', 'decided_by', 'decided_at', 'reject_reason',
                  'family', 'family_total', 'family_count', 'slip']
        read_only_fields = fields

    def to_representation(self, obj):
        # The whole transfer, even the parts of brothers and sisters this account does not see.
        whole = {'n': None, 's': None}
        if obj.family:
            from .transfers import family_parts
            whole = family_parts(obj).order_by().aggregate(n=Count('id'), s=Sum('amount'))
        obj.family_count, obj.family_total = whole['n'], whole['s'] and money(whole['s'])
        return super().to_representation(obj)

    @staticmethod
    def _name(user):
        return (user.get_full_name() or user.username) if user else ''

    def get_created_by(self, obj):
        return self._name(obj.created_by)

    def get_decided_by(self, obj):
        return self._name(obj.decided_by)


SLIP = r'^T-[A-Z0-9]{3}-[0-9]{1,6}\Z'


class PaymentCreateSerializer(serializers.Serializer):
    enrollment_id = serializers.PrimaryKeyRelatedField(queryset=Enrollment.objects, source='enrollment')
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    method = serializers.ChoiceField(choices=Payment.METHODS, default='cash')
    reference = serializers.CharField(required=False, allow_blank=True, max_length=100, default='')
    notes = serializers.CharField(required=False, allow_blank=True, max_length=300, default='')
    charge_id = serializers.PrimaryKeyRelatedField(
        queryset=Charge.objects, source='charge', required=False, allow_null=True
    )
    # Set after the cashier confirms one transfer pays for several students.
    allow_reused_reference = serializers.BooleanField(required=False, default=False)
    # The day the money was received, when entered later; today if left out.
    paid_on = serializers.DateField(required=False, allow_null=True)
    # One key per payment attempt, so a retry never records it twice.
    attempt = serializers.UUIDField(required=False, allow_null=True)
    # The temporary slip's number, when the money was taken without a connection.
    slip = serializers.RegexField(SLIP, required=False, allow_blank=True, default='')


# ---------------------------------------------------------------- results

def delivery(enrollment, field):
    """A year's uniform or books delivery, in the shape the screens read."""
    at = getattr(enrollment, field) if enrollment else None
    return {'is_delivered': at is not None, 'delivered_at': at,
            'academic_year_name': enrollment.academic_year.name if enrollment else ''}


class SubjectResultSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubjectResult
        fields = ['id', 'subject_name', 'score']


class ResultSerializer(serializers.ModelSerializer):
    subjects = SubjectResultSerializer(many=True, read_only=True)

    class Meta:
        model = Result
        fields = ['id', 'student', 'total_score', 'subjects', 'created_at', 'updated_at']
        read_only_fields = ['id', 'created_at', 'updated_at']

# --------------------------------------------------------------- students

def _current_enrollment(student, context):
    """Enrollment for the year the list was filtered on, else the latest one."""
    cache = context.setdefault('_enrollment_cache', {})
    if student.pk in cache:
        return cache[student.pk]
    year = context.get('year')
    enrollments = sorted(
        student.enrollments.all(), key=lambda e: e.academic_year.start_date, reverse=True
    )
    found = None
    if year is not None:
        found = next((e for e in enrollments if e.academic_year_id == year.pk), None)
    if found is None and enrollments:
        found = enrollments[0]
    cache[student.pk] = found
    return found


class CompactEnrollmentSerializer(serializers.ModelSerializer):
    academic_year_name = serializers.CharField(source='academic_year.name', read_only=True)
    is_current_year = serializers.BooleanField(source='academic_year.is_current', read_only=True)
    grade_level_name = serializers.CharField(source='grade_level.name', read_only=True)
    has_specialization = serializers.BooleanField(source='grade_level.has_specialization', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    specialization_display = serializers.CharField(source='get_specialization_display', read_only=True)
    class_name = serializers.CharField(read_only=True)

    class Meta:
        model = Enrollment
        fields = ['id', 'academic_year', 'academic_year_name', 'is_current_year', 'grade_level',
                  'grade_level_name', 'section', 'class_name', 'has_specialization', 'specialization',
                  'specialization_display', 'status', 'status_display']
        read_only_fields = fields


class StudentListSerializer(serializers.ModelSerializer):
    uniform_delivered = serializers.SerializerMethodField()
    books_delivered = serializers.SerializerMethodField()
    total_score = serializers.DecimalField(source='result.total_score', max_digits=5, decimal_places=2, read_only=True)
    result = ResultSerializer(read_only=True)
    enrollment = serializers.SerializerMethodField()
    total_paid = serializers.SerializerMethodField()
    remaining_amount = serializers.SerializerMethodField()

    class Meta:
        model = Student
        fields = [
            'id', 'student_code', 'name', 'parent_name', 'parent_phone', 'enrollment',
            'total_paid', 'remaining_amount', 'uniform_delivered', 'books_delivered',
            'total_score', 'result', 'created_at'
        ]
        read_only_fields = fields

    def get_enrollment(self, obj):
        e = _current_enrollment(obj, self.context)
        return CompactEnrollmentSerializer(e).data if e else None

    def get_uniform_delivered(self, obj):
        e = _current_enrollment(obj, self.context)
        return bool(e and e.uniform_delivered_at)

    def get_books_delivered(self, obj):
        e = _current_enrollment(obj, self.context)
        return bool(e and e.books_delivered_at)

    def _totals(self, obj):
        e = _current_enrollment(obj, self.context)
        if e is None:
            return None
        # Annotated by the view for the listed year; fall back to a query.
        if getattr(obj, 'year_net', None) is not None and self.context.get('year') \
                and e.academic_year_id == self.context['year'].pk:
            net = obj.year_net or Decimal('0')
            return {'total_paid': obj.year_paid or Decimal('0'),
                    'remaining': net - (obj.year_allocated or Decimal('0'))}
        return e.totals()

    def get_total_paid(self, obj):
        t = self._totals(obj)
        return money(t['total_paid']) if t else money(0)

    def get_remaining_amount(self, obj):
        t = self._totals(obj)
        return money(t['remaining']) if t else money(0)


class StudentDetailSerializer(serializers.ModelSerializer):
    # This year's delivery (or the latest year's when not enrolled this year).
    uniform_status = serializers.SerializerMethodField()
    book_status = serializers.SerializerMethodField()
    result = ResultSerializer(read_only=True)
    enrollments = serializers.SerializerMethodField()
    current_enrollment = serializers.SerializerMethodField()
    receipts = serializers.SerializerMethodField()
    id_document_display = serializers.CharField(source='get_id_document_display', read_only=True)
    gender_display = serializers.CharField(source='get_gender_display', read_only=True)

    class Meta:
        model = Student
        fields = [
            'id', 'student_code', 'name', 'phone', 'address', 'parent_name', 'parent_phone',
            'parent2_name', 'parent2_phone', 'created_at', 'updated_at', 'current_enrollment', 'enrollments', 'receipts',
            'uniform_status', 'book_status', 'result',
            *student_identity.FIELDS, 'id_document_display', 'gender_display',
        ]
        read_only_fields = fields

    def get_enrollments(self, obj):
        enrollments = obj.enrollments.select_related('academic_year', 'grade_level', 'section').order_by(
            '-academic_year__start_date'
        )
        return EnrollmentDetailSerializer(enrollments, many=True).data

    def get_current_enrollment(self, obj):
        e = obj.enrollment_for()
        return e.pk if e else None

    def _delivery_year(self, obj):
        if not hasattr(self, '_delivery_cache'):
            self._delivery_cache = {}
        if obj.pk not in self._delivery_cache:
            self._delivery_cache[obj.pk] = obj.enrollment_for() or obj.latest_enrollment
        return self._delivery_cache[obj.pk]

    def get_uniform_status(self, obj):
        return delivery(self._delivery_year(obj), 'uniform_delivered_at')

    def get_book_status(self, obj):
        return delivery(self._delivery_year(obj), 'books_delivered_at')

    # Who sees a student's fees, payments and balances on this page; the
    # same people the student screen shows them to (canSeeFinance).
    MONEY_ROLES = (StaffProfile.ROLE_ADMIN, StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_REGISTRAR)

    def _sees_money(self):
        request = self.context.get('request')
        return request is not None and effective_role(request.user) in self.MONEY_ROLES

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        if request is None or not student_identity.sees_id_number(request.user):
            data.pop('id_number', None)
        if not self._sees_money():
            # Academic staff and teachers work on grades, not on money.
            data.pop('receipts', None)
            for enrollment in data['enrollments']:
                enrollment.pop('charges', None)
                enrollment.pop('totals', None)
                enrollment.pop('pending_transfers', None)
        return data

    def get_receipts(self, obj):
        if not self._sees_money():
            return []
        receipts = obj.receipts.select_related(
            'payment__enrollment__academic_year', 'payment__enrollment__grade_level',
            'payment__received_by', 'payment__voided_by',
        ).prefetch_related('payment__allocations__charge')
        return ReceiptSerializer(receipts, many=True).data


class StudentWriteSerializer(serializers.ModelSerializer):
    """
    Create/update a student. On create the student is enrolled in the
    current year (or `academic_year`) with the given grade. On update the
    grade/specialization of the current-year enrollment can be corrected.
    """

    grade_level = serializers.PrimaryKeyRelatedField(
        queryset=GradeLevel.objects, write_only=True, required=False
    )
    specialization = serializers.ChoiceField(
        choices=Student.SPECIALIZATIONS, write_only=True, required=False
    )
    section = serializers.PrimaryKeyRelatedField(
        queryset=Section.objects, write_only=True, required=False, allow_null=True
    )
    academic_year = serializers.PrimaryKeyRelatedField(
        queryset=AcademicYear.objects, write_only=True, required=False
    )
    # Only when adding a student; later it is changed on their page, with their fees.
    joined_on = serializers.DateField(write_only=True, required=False, allow_null=True)

    class Meta:
        model = Student
        fields = [
            'id', 'student_code', 'name', 'phone', 'address', 'parent_name', 'parent_phone',
            'parent2_name', 'parent2_phone', 'grade_level', 'section', 'specialization', 'academic_year', 'joined_on', *student_identity.FIELDS,
        ]

    def validate_student_code(self, value):
        return unique_in_school(self, Student, 'student_code', value, 'يوجد طالب بهذا الكود.')

    def validate_birth_date(self, value):
        return student_identity.validate_birth_date(value)

    def validate(self, attrs):
        student_identity.validate_identity(attrs, self.instance, current_school())
        guardians.validate_phones(attrs, self.instance)
        guardians.validate_second(attrs, self.instance)
        if self.instance is None:
            if not self.context.get('repeats_checked'):  # the Excel import checks its whole file at once
                guardians.refuse_repeat(attrs, current_school())
            year = attrs.get('academic_year') or AcademicYear.get_current()
            if year is None:
                raise serializers.ValidationError(
                    'لا يوجد عام دراسي حالي. أنشئ عاماً دراسياً من الإعدادات أولاً.'
                )
            attrs['academic_year'] = year
            if not attrs.get('grade_level'):
                raise serializers.ValidationError({'grade_level': 'اختر الصف الدراسي.'})
            if attrs.get('joined_on'):
                joining.check_date(year, attrs['joined_on'])
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        grade = validated_data.pop('grade_level')
        spec = validated_data.pop('specialization', 'Gen')
        section = validated_data.pop('section', None)
        year = validated_data.pop('academic_year')
        joined_on = validated_data.pop('joined_on', None)
        student = super().create(validated_data)
        user = self.context['request'].user if 'request' in self.context else None
        services.enroll(student, year, grade, spec, user, section, joined_on)
        return student

    @transaction.atomic
    def update(self, instance, validated_data):
        grade = validated_data.pop('grade_level', None)
        spec = validated_data.pop('specialization', None)
        section = validated_data.pop('section', services.KEEP)
        validated_data.pop('academic_year', None)
        validated_data.pop('joined_on', None)
        student = super().update(instance, validated_data)
        if grade is not None or spec is not None or section is not services.KEEP:
            enrollment = student.enrollment_for()
            if enrollment is None:
                raise serializers.ValidationError(
                    {'grade_level': 'الطالب غير مقيد في العام الحالي؛ استخدم «قيد في عام» من صفحة الطالب.'}
                )
            user = self.context['request'].user if 'request' in self.context else None
            services.change_enrollment_grade(
                enrollment, grade or enrollment.grade_level,
                spec if spec is not None else enrollment.specialization, user, section,
            )
        return student


# ---------------------------------------------------------------- contact

class ContactMessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactMessage
        fields = ['id', 'name', 'email', 'phone', 'subject', 'message', 'is_read', 'created_at']
        read_only_fields = ['id', 'created_at']

    def create(self, validated_data):
        # Public visitors must not be able to pre-mark their message as read.
        validated_data['is_read'] = False
        return super().create(validated_data)


FEE_KIND_CHOICES = FEE_KINDS
