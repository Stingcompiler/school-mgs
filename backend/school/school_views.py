"""
Platform administration: the schools themselves. Only for platform
admins (superusers without a staff profile); school staff never see it.
"""

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count
from rest_framework import mixins, serializers, viewsets
from rest_framework.exceptions import ValidationError

from .models import School, StaffProfile, Student
from .permissions import PlatformAdminPermission
from .seed import STAGES, seed_school

User = get_user_model()


class SchoolSerializer(serializers.ModelSerializer):
    # Optional on create: the school's first admin account and the stages it teaches.
    admin_username = serializers.CharField(write_only=True, required=False, allow_blank=True)
    admin_password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    stages = serializers.ListField(
        child=serializers.ChoiceField(choices=STAGES), write_only=True, required=False,
    )
    students_count = serializers.SerializerMethodField()
    staff_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = School
        fields = ['id', 'name', 'slug', 'address', 'phone', 'is_active', 'created_at',
                  'admin_username', 'admin_password', 'stages', 'students_count', 'staff_count']
        read_only_fields = ['id', 'created_at']

    def get_students_count(self, obj):
        # Counted directly: the scoped manager would filter by the current school.
        return Student._base_manager.filter(school=obj).count()

    def validate(self, attrs):
        username = (attrs.get('admin_username') or '').strip()
        if self.instance is None and username:
            if User.objects.filter(username=username).exists():
                raise ValidationError({'admin_username': 'اسم الدخول مستخدم.'})
            try:
                validate_password(attrs.get('admin_password') or '')
            except DjangoValidationError as exc:
                raise ValidationError({'admin_password': list(exc.messages)})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        username = (validated_data.pop('admin_username', '') or '').strip()
        password = validated_data.pop('admin_password', '')
        stages = validated_data.pop('stages', None)
        school = School.objects.create(**validated_data)
        seed_school(school, stages)
        if username:
            user = User(username=username)
            user.set_password(password)
            user.save()
            StaffProfile.objects.create(user=user, role=StaffProfile.ROLE_ADMIN, school=school)
        return school

    def update(self, instance, validated_data):
        for key in ('admin_username', 'admin_password', 'stages'):
            validated_data.pop(key, None)
        return super().update(instance, validated_data)


class SchoolViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.RetrieveModelMixin,
                    mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Schools are deactivated, never deleted: their records stay."""
    permission_classes = [PlatformAdminPermission]
    serializer_class = SchoolSerializer

    def get_queryset(self):
        return School.objects.annotate(staff_count=Count('staff', distinct=True)).order_by('id')
