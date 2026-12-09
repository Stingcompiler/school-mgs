"""
Platform administration (the operations console): schools, plans,
subscriptions and their payments. Only for platform admins (superusers
without a staff profile); school staff never see it.
"""

from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Q
from rest_framework import mixins, serializers, status, views, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import analytics, subscriptions
from .models import Plan, PlatformEvent, School, StaffProfile, Student, SubscriptionPayment
from .permissions import PlatformAdminPermission
from .seed import STAGES, seed_school

User = get_user_model()


# ------------------------------------------------------------------ plans

class PlanSerializer(serializers.ModelSerializer):
    schools_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Plan
        fields = ['id', 'name', 'monthly_price', 'max_students', 'max_staff', 'description', 'includes_page', 'includes_portal',
                  'is_active', 'order', 'schools_count']

    def validate_monthly_price(self, value):
        if value < 0:
            raise ValidationError('السعر لا يكون سالباً.')
        return value


class PlanViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                  viewsets.GenericViewSet):
    """Plans are retired (is_active=False), never deleted: subscriptions point to them."""
    permission_classes = [PlatformAdminPermission]
    serializer_class = PlanSerializer

    def get_queryset(self):
        return Plan.objects.annotate(schools_count=Count('subscriptions'))

    def perform_create(self, serializer):
        plan = serializer.save()
        subscriptions.log('plan_created', self.request.user, details=plan.name)

    def perform_update(self, serializer):
        plan = serializer.save()
        subscriptions.log('plan_updated', self.request.user,
                          details=f'{plan.name}: {plan.monthly_price:.2f} / {plan.max_students or "∞"} طالب')


# ------------------------------------------------------------------ schools

class SchoolSerializer(serializers.ModelSerializer):
    # Optional on create: the school's first admin, the stages it teaches, its plan and trial length.
    admin_username = serializers.CharField(write_only=True, required=False, allow_blank=True)
    admin_password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    admin_email = serializers.EmailField(write_only=True, required=False, allow_blank=True)
    stages = serializers.ListField(
        child=serializers.ChoiceField(choices=STAGES), write_only=True, required=False,
    )
    plan = serializers.PrimaryKeyRelatedField(queryset=Plan.objects.filter(is_active=True), write_only=True,
                                              required=False)
    trial_days = serializers.IntegerField(write_only=True, required=False, min_value=0, max_value=365)
    students_count = serializers.SerializerMethodField()
    staff_count = serializers.IntegerField(read_only=True, default=0)
    subscription = serializers.SerializerMethodField()

    class Meta:
        model = School
        fields = ['id', 'name', 'slug', 'address', 'phone', 'is_active', 'created_at',
                  'admin_username', 'admin_password', 'admin_email', 'stages', 'plan', 'trial_days',
                  'students_count', 'staff_count', 'subscription']
        read_only_fields = ['id', 'created_at']

    def get_students_count(self, obj):
        # Counted directly: the scoped manager would filter by the current school.
        return Student._base_manager.filter(school=obj).count()

    def get_subscription(self, obj):
        return subscriptions.summary(obj)

    def validate(self, attrs):
        username = (attrs.get('admin_username') or '').strip()
        if self.instance is None and username:
            if User.objects.filter(username=username).exists():
                raise ValidationError({'admin_username': 'اسم الدخول مستخدم.'})
            try:
                validate_password(attrs.get('admin_password') or '')
            except DjangoValidationError as exc:
                raise ValidationError({'admin_password': list(exc.messages)})
        if self.instance is None and 'plan' not in attrs and not Plan.objects.filter(is_active=True).exists():
            raise ValidationError({'plan': 'أضف باقة أولاً.'})
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        user = self.context['request'].user
        username = (validated_data.pop('admin_username', '') or '').strip()
        password = validated_data.pop('admin_password', '')
        email = validated_data.pop('admin_email', '')
        stages = validated_data.pop('stages', None)
        plan = validated_data.pop('plan', None)
        trial_days = validated_data.pop('trial_days', None)
        school = School.objects.create(**validated_data)
        seed_school(school, stages)
        subscriptions.log('school_created', user, school, school.name)
        subscriptions.start_trial(school, plan, trial_days, user)
        if username:
            admin = User(username=username, email=email)
            admin.set_password(password)
            admin.save()
            StaffProfile.objects.create(user=admin, role=StaffProfile.ROLE_ADMIN, school=school)
        return school

    def update(self, instance, validated_data):
        for key in ('admin_username', 'admin_password', 'admin_email', 'stages', 'plan', 'trial_days'):
            validated_data.pop(key, None)
        user = self.context['request'].user
        if 'is_active' in validated_data and validated_data['is_active'] != instance.is_active:
            subscriptions.log('school_activated' if validated_data['is_active'] else 'school_suspended',
                              user, instance)
        if 'name' in validated_data and validated_data['name'] != instance.name:
            subscriptions.log('school_renamed', user, instance, f'{instance.name} ← {validated_data["name"]}')
        return super().update(instance, validated_data)


class SubscriptionPaymentSerializer(serializers.ModelSerializer):
    plan_name = serializers.CharField(source='plan.name', read_only=True)
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    recorded_by_name = serializers.CharField(source='recorded_by.username', read_only=True)

    class Meta:
        model = SubscriptionPayment
        fields = ['id', 'plan_name', 'amount', 'months', 'method', 'method_display', 'reference',
                  'period_start', 'period_end', 'paid_at', 'recorded_by_name', 'voided_at', 'void_reason']


class RecordPaymentSerializer(serializers.Serializer):
    plan = serializers.PrimaryKeyRelatedField(queryset=Plan.objects.filter(is_active=True), required=False)
    months = serializers.IntegerField(min_value=1, max_value=36)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    method = serializers.ChoiceField(choices=SubscriptionPayment.METHODS, default='bank')
    reference = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')


class PlatformEventSerializer(serializers.ModelSerializer):
    school_name = serializers.CharField(source='school.name', read_only=True, default='')
    user_name = serializers.CharField(source='user.username', read_only=True, default='')

    class Meta:
        model = PlatformEvent
        fields = ['id', 'action', 'details', 'school', 'school_name', 'user_name', 'created_at']


class SchoolViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.RetrieveModelMixin,
                    mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Schools are deactivated, never deleted: their records stay."""
    permission_classes = [PlatformAdminPermission]
    serializer_class = SchoolSerializer

    def get_queryset(self):
        return School.objects.select_related('subscription__plan').annotate(
            staff_count=Count('staff', filter=Q(staff__user__is_active=True), distinct=True),
        ).order_by('id')

    @action(detail=True, methods=['get', 'patch'])
    def subscription(self, request, pk=None):
        """The subscription with its payments and history; PATCH changes plan, notes or complimentary."""
        school = self.get_object()
        sub = subscriptions.get_subscription(school)
        if request.method == 'PATCH':
            data = request.data
            if 'plan' in data:
                plan = Plan.objects.filter(pk=data['plan'], is_active=True).first()
                if plan is None:
                    raise ValidationError({'plan': 'باقة غير موجودة.'})
                subscriptions.change_plan(school, request.user, plan)
                sub.refresh_from_db()
            if 'complimentary' in data and bool(data['complimentary']) != sub.complimentary:
                sub.complimentary = bool(data['complimentary'])
                subscriptions.log('complimentary_on' if sub.complimentary else 'complimentary_off',
                                  request.user, school)
            if 'page_addon' in data and bool(data['page_addon']) != sub.page_addon:
                sub.page_addon = bool(data['page_addon'])
                subscriptions.log('page_addon_on' if sub.page_addon else 'page_addon_off', request.user, school)
            if 'portal_addon' in data and bool(data['portal_addon']) != sub.portal_addon:
                sub.portal_addon = bool(data['portal_addon'])
                subscriptions.log('portal_addon_on' if sub.portal_addon else 'portal_addon_off',
                                  request.user, school)
            if 'notes' in data:
                sub.notes = str(data['notes'])[:2000]
            sub.save()
        return Response({
            **subscriptions.summary(school),
            'notes': sub.notes,
            'payments': SubscriptionPaymentSerializer(school.subscription_payments.select_related(
                'plan', 'recorded_by'), many=True).data,
            'events': PlatformEventSerializer(school.platform_events.select_related('user')[:30], many=True).data,
        })

    @action(detail=True, methods=['post'])
    def payments(self, request, pk=None):
        school = self.get_object()
        serializer = RecordPaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = subscriptions.record_payment(school, request.user, **serializer.validated_data)
        return Response(SubscriptionPaymentSerializer(payment).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path=r'payments/(?P<payment_id>\d+)/void')
    def void_payment(self, request, pk=None, payment_id=None):
        school = self.get_object()
        payment = SubscriptionPayment.objects.filter(school=school, pk=payment_id).first()
        if payment is None:
            return Response({'error': 'دفعة غير موجودة.'}, status=status.HTTP_404_NOT_FOUND)
        subscriptions.void_payment(payment, request.user, str(request.data.get('reason', '')))
        return Response(SubscriptionPaymentSerializer(payment).data)

    # A school admin who can't sign in: the platform sends them a reset link.
    # The operator sees only the admin accounts' names, never the school's data.

    def _admins(self, school):
        # Its own owners, and owners of other schools linked to it.
        return (User.objects.filter(staff_profile__role=StaffProfile.ROLE_ADMIN)
                .filter(Q(staff_profile__school=school) | Q(school_ownerships__school=school))
                .distinct().order_by('username'))

    def _issue_link(self, request, school, admin, action_name, new_account=False):
        """A single-use link to set the password: by email if the account has one, else handed back."""
        from . import password_reset
        link = password_reset.reset_link(request, admin)
        minutes = settings.PASSWORD_RESET_TIMEOUT // 60
        if admin.email:
            password_reset.send_platform_link(request, admin, link, new_account=new_account)
            subscriptions.log(action_name, request.user, school, f'{admin.username} · بالبريد')
            return {'sent_by_email': True, 'minutes': minutes}
        # No email: the operator hands the link over (WhatsApp, phone). The
        # school's admins see a notice that it happened (UserSerializer.platform_notices).
        subscriptions.log(action_name, request.user, school, f'{admin.username} · رابط مباشر')
        return {'sent_by_email': False, 'link': link, 'minutes': minutes}

    @action(detail=True, methods=['get', 'post'])
    def admins(self, request, pk=None):
        """GET lists the admin accounts. POST creates the first one, for a school
        with no active admin; the operator never sets or sees its password."""
        school = self.get_object()
        if request.method == 'POST':
            if self._admins(school).filter(is_active=True).exists():
                raise ValidationError({'error': 'للمدرسة مدير بالفعل. يضيف مديرها بقية الحسابات من داخل المدرسة.'})
            username = str(request.data.get('username', '')).strip()
            email = str(request.data.get('email', '')).strip()
            if not username:
                raise ValidationError({'username': 'أدخل اسم الدخول.'})
            if User.objects.filter(username__iexact=username).exists():
                raise ValidationError({'username': 'اسم الدخول مستخدم.'})
            if email:
                try:
                    serializers.EmailField().run_validation(email)
                except serializers.ValidationError:
                    raise ValidationError({'email': 'بريد إلكتروني غير صالح.'})
            with transaction.atomic():
                admin = User(username=username, email=email,
                             first_name=str(request.data.get('first_name', '')).strip()[:150])
                admin.set_unusable_password()
                admin.save()
                StaffProfile.objects.create(user=admin, role=StaffProfile.ROLE_ADMIN, school=school)
            result = self._issue_link(request, school, admin, 'admin_created', new_account=True)
            return Response({**result, 'username': admin.username}, status=status.HTTP_201_CREATED)
        return Response([{
            'id': u.pk, 'username': u.username, 'is_active': u.is_active,
            'has_email': bool(u.email), 'last_login': u.last_login,
        } for u in self._admins(school)])

    @action(detail=True, methods=['post'], url_path=r'admins/(?P<user_id>\d+)/reset-link')
    def admin_reset_link(self, request, pk=None, user_id=None):
        school = self.get_object()
        admin = self._admins(school).filter(pk=user_id, is_active=True).first()
        if admin is None:
            return Response({'error': 'حساب مدير غير موجود أو موقوف في هذه المدرسة.'}, status=status.HTTP_404_NOT_FOUND)
        # Never set a password yet (made by the platform): resend the welcome, not a reset.
        return Response(self._issue_link(request, school, admin, 'admin_reset_link',
                                         new_account=not admin.has_usable_password()))

    @action(detail=True, methods=['post'])
    def extend(self, request, pk=None):
        school = self.get_object()
        try:
            days = int(request.data.get('days'))
        except (TypeError, ValueError):
            raise ValidationError({'days': 'أدخل عدد الأيام.'})
        subscriptions.extend(school, request.user, days, str(request.data.get('reason', '')))
        return Response(subscriptions.summary(school))


# ------------------------------------------------------------------ owners

def _masked(email):
    """st***@gmail.com: enough for the operator to confirm it with the owner, not to copy it."""
    if not email or '@' not in email:
        return ''
    name, domain = email.split('@', 1)
    return f'{name[:2]}***@{domain}'


class OwnerAccountsView(views.APIView):
    """
    The platform's list of owner accounts (المالك) and the schools each runs.
    Account details only: never anything from inside the schools.
    """
    permission_classes = [PlatformAdminPermission]

    def get(self, request):
        from .models import SchoolOwnership
        from .operator_auth import two_factor_enabled
        owners = (User.objects.filter(staff_profile__role=StaffProfile.ROLE_ADMIN)
                  .select_related('staff_profile__school').order_by('staff_profile__school__name', 'username'))
        extra = {}
        for o in SchoolOwnership.objects.select_related('school'):
            extra.setdefault(o.user_id, []).append(o.school)
        rows = []
        for u in owners:
            home = u.staff_profile.school
            schools = [{'id': home.pk, 'name': home.name, 'is_active': home.is_active, 'home': True}]
            schools += [{'id': s.pk, 'name': s.name, 'is_active': s.is_active, 'home': False}
                        for s in sorted(extra.get(u.pk, []), key=lambda s: s.name) if s.pk != home.pk]
            rows.append({
                'id': u.pk, 'username': u.username, 'name': u.get_full_name(), 'email': _masked(u.email),
                'is_active': u.is_active, 'activated': u.has_usable_password(), 'last_login': u.last_login,
                'two_factor': two_factor_enabled(u), 'schools': schools,
            })
        return Response(rows)


class OwnerSchoolsView(views.APIView):
    """POST {school}: the owner also runs this school. DELETE ?school=: no longer."""
    permission_classes = [PlatformAdminPermission]

    def _owner(self, user_id):
        owner = User.objects.filter(pk=user_id, staff_profile__role=StaffProfile.ROLE_ADMIN).select_related(
            'staff_profile__school').first()
        if owner is None:
            raise NotFound('حساب مالك غير موجود.')
        return owner

    def _school(self, value):
        try:
            school = School.objects.filter(pk=int(value)).first()
        except (TypeError, ValueError):
            school = None
        if school is None:
            raise ValidationError({'school': 'اختر مدرسة.'})
        return school

    def post(self, request, user_id):
        from .models import SchoolOwnership
        owner, school = self._owner(user_id), self._school(request.data.get('school'))
        if school.pk == owner.staff_profile.school_id or SchoolOwnership.objects.filter(
                user=owner, school=school).exists():
            raise ValidationError({'school': 'يدير هذه المدرسة بالفعل.'})
        SchoolOwnership.objects.create(user=owner, school=school, added_by=request.user)
        subscriptions.log('owner_linked', request.user, school, owner.username)
        return Response(status=status.HTTP_201_CREATED)

    def delete(self, request, user_id):
        from .models import SchoolOwnership
        owner, school = self._owner(user_id), self._school(request.query_params.get('school'))
        if school.pk == owner.staff_profile.school_id:
            raise ValidationError({'school': 'هذه مدرسته الأصلية؛ تُدار من حسابات المدرسة نفسها.'})
        deleted, _ = SchoolOwnership.objects.filter(user=owner, school=school).delete()
        if deleted:
            subscriptions.log('owner_unlinked', request.user, school, owner.username)
        return Response(status=status.HTTP_204_NO_CONTENT)


# ------------------------------------------------------------------ console

class PlatformOverviewView(views.APIView):
    permission_classes = [PlatformAdminPermission]

    def get(self, request):
        data = subscriptions.overview()
        from .models import PlatformRequest
        data['requests_open'] = PlatformRequest.objects.exclude(
            status__in=[PlatformRequest.DONE, PlatformRequest.CLOSED]).count()
        data['requests_new'] = PlatformRequest.objects.filter(status=PlatformRequest.NEW).count()
        data['events'] = PlatformEventSerializer(
            PlatformEvent.objects.select_related('school', 'user')[:25], many=True).data
        return Response(data)


# ------------------------------------------------------------------ visitor statistics

class TrackThrottle(AnonRateThrottle):
    # Its own bucket: page views must not use up the contact form's quota.
    scope = 'analytics_track'
    rate = '120/min'


class TrackVisitView(views.APIView):
    """Page views from the website and dashboard. Public, unauthenticated and rate limited."""
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [TrackThrottle]

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        analytics.record(request, data)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PlatformAnalyticsView(views.APIView):
    permission_classes = [PlatformAdminPermission]

    def get(self, request):
        try:
            days = min(max(int(request.query_params.get('days', 30)), 1), 365)
        except ValueError:
            days = 30
        section = request.query_params.get('section')
        return Response(analytics.stats(days, section if section in ('public', 'dashboard') else None))
