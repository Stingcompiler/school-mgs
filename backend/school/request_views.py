"""
The platform's public website (plans, requests, tracking) and the
console page where platform admins follow requests up.
"""

from django.db import transaction
from django.db.models import Count
from rest_framework import mixins, serializers, status, views, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import leads
from .models import Plan, PlatformRequest, PlatformRequestUpdate
from .permissions import PlatformAdminPermission
from .school_views import SchoolSerializer

SUDAN_STATES = [
    'الخرطوم', 'الجزيرة', 'نهر النيل', 'الشمالية', 'البحر الأحمر', 'كسلا', 'القضارف', 'سنار',
    'النيل الأبيض', 'النيل الأزرق', 'شمال كردفان', 'جنوب كردفان', 'غرب كردفان', 'شمال دارفور',
    'جنوب دارفور', 'شرق دارفور', 'غرب دارفور', 'وسط دارفور', 'خارج السودان',
]


class RequestThrottle(AnonRateThrottle):
    scope = 'platform_request'
    rate = '8/hour'


class TrackThrottle(AnonRateThrottle):
    scope = 'platform_request_track'
    rate = '30/hour'


# ------------------------------------------------------------------ public

class PublicPlansView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        plans = Plan.objects.filter(is_active=True).order_by('order', 'id')
        return Response({
            'plans': [{
                'id': p.id, 'name': p.name, 'monthly_price': p.monthly_price, 'max_students': p.max_students,
                'max_staff': p.max_staff, 'description': p.description, 'includes_page': p.includes_page, 'includes_portal': p.includes_portal,
                'includes_multi_school': p.includes_multi_school,
            } for p in plans],
            'states': SUDAN_STATES,
        })


class RequestCreateSerializer(serializers.ModelSerializer):
    plan = serializers.PrimaryKeyRelatedField(queryset=Plan.objects.filter(is_active=True), required=False,
                                              allow_null=True)
    website = serializers.CharField(required=False, allow_blank=True, write_only=True)  # honeypot

    class Meta:
        model = PlatformRequest
        fields = ['kind', 'contact_name', 'phone', 'email', 'school_name', 'role', 'city', 'students_estimate',
                  'plan', 'preferred_time', 'message', 'website']
        extra_kwargs = {
            'contact_name': {'error_messages': {'blank': 'أدخل الاسم.'}},
            'phone': {'error_messages': {'blank': 'أدخل رقم الهاتف.'}},
            'students_estimate': {'max_value': 100000},
        }

    def validate_phone(self, value):
        digits = leads.phone_digits(value)
        if not 9 <= len(digits) <= 15:
            raise ValidationError('أدخل رقم هاتف صحيحاً، مثل 0912345678.')
        return value.strip()

    def validate_message(self, value):
        return value[:3000]

    def validate(self, attrs):
        if attrs['kind'] == PlatformRequest.KIND_UPGRADE:  # owners ask for upgrades from their dashboard
            raise ValidationError({'kind': 'نوع طلب غير صالح.'})
        if attrs['kind'] in (PlatformRequest.KIND_TRIAL, PlatformRequest.KIND_DEMO) \
                and not attrs.get('school_name', '').strip():
            raise ValidationError({'school_name': 'أدخل اسم المدرسة.'})
        if attrs['kind'] == PlatformRequest.KIND_QUESTION and not attrs.get('message', '').strip():
            raise ValidationError({'message': 'اكتب استفسارك.'})
        return attrs


class PlatformRequestCreateView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [RequestThrottle]

    def post(self, request):
        serializer = RequestCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        if data.pop('website', ''):
            # Filled by a bot: answer as usual, store nothing.
            return Response({'code': leads.new_code()}, status=status.HTTP_201_CREATED)
        lead = leads.create(request, **data)
        return Response({'code': lead.code}, status=status.HTTP_201_CREATED)


class PlatformRequestTrackView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [TrackThrottle]

    def post(self, request):
        lead = leads.find(request.data.get('code'), request.data.get('phone'))
        if lead is None:
            return Response({'error': 'لم نجد طلباً بهذا الرقم وهذا الهاتف. تأكد منهما وحاول مجدداً.'},
                            status=status.HTTP_404_NOT_FOUND)
        return Response({
            'code': lead.code,
            'kind': lead.get_kind_display(),
            'status': lead.status,
            'status_display': lead.get_status_display(),
            'school_name': lead.school_name,
            'created_at': lead.created_at,
            'updates': [{'status': u.status, 'status_display': u.get_status_display(), 'note': u.note,
                         'created_at': u.created_at} for u in lead.updates.all()],
        })


# ------------------------------------------------------------------ console

class UpdateSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    user_name = serializers.CharField(source='user.username', read_only=True, default='')

    class Meta:
        model = PlatformRequestUpdate
        fields = ['id', 'status', 'status_display', 'note', 'user_name', 'created_at']


def _owner_of(lead):
    """The owner account a request comes from: the one who sent it from their dashboard."""
    owner = lead.owner
    if owner is not None and owner.is_active and getattr(getattr(owner, 'staff_profile', None), 'role', '') == 'admin':
        return owner
    return None


class PlatformRequestSerializer(serializers.ModelSerializer):
    owner_account = serializers.SerializerMethodField()
    kind_display = serializers.CharField(source='get_kind_display', read_only=True)
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    plan_name = serializers.CharField(source='plan.name', read_only=True, default='')
    school_display = serializers.CharField(source='school.name', read_only=True, default='')
    updates = UpdateSerializer(many=True, read_only=True)

    class Meta:
        model = PlatformRequest
        fields = ['id', 'code', 'kind', 'kind_display', 'status', 'status_display', 'contact_name', 'phone',
                  'email', 'school_name', 'role', 'city', 'students_estimate', 'plan', 'plan_name',
                  'preferred_time', 'message', 'internal_notes', 'school', 'school_display', 'owner_account',
                  'created_at', 'updated_at', 'updates']
        read_only_fields = fields

    def get_owner_account(self, obj):
        owner = _owner_of(obj)
        if owner is None:
            return None
        from .subscriptions import multi_school_allowed
        return {'id': owner.pk, 'username': owner.username, 'school': owner.staff_profile.school.name,
                'multi_school': multi_school_allowed(owner)}


class PlatformRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [PlatformAdminPermission]
    serializer_class = PlatformRequestSerializer

    def get_queryset(self):
        qs = PlatformRequest.objects.select_related('plan', 'school').prefetch_related('updates__user')
        params = self.request.query_params
        if params.get('status') == 'open':
            qs = qs.exclude(status__in=[PlatformRequest.DONE, PlatformRequest.CLOSED])
        elif params.get('status'):
            qs = qs.filter(status=params['status'])
        if params.get('kind'):
            qs = qs.filter(kind=params['kind'])
        if params.get('q'):
            from django.db.models import Q
            q = params['q'].strip()
            qs = qs.filter(Q(code__icontains=q) | Q(school_name__icontains=q) | Q(contact_name__icontains=q)
                           | Q(phone__icontains=q))
        return qs

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        counts = dict(PlatformRequest.objects.values_list('status').annotate(n=Count('id')))
        response.data = {
            'results': response.data,
            'counts': {key: counts.get(key, 0) for key, _ in PlatformRequest.STATUSES},
            'statuses': [{'value': k, 'label': v} for k, v in PlatformRequest.STATUSES],
        }
        return response

    @action(detail=True, methods=['post'])
    def progress(self, request, pk=None):
        """Change the status and/or add a note the requester sees; internal notes stay private."""
        lead = self.get_object()
        new_status = request.data.get('status') or None
        if new_status and new_status not in dict(PlatformRequest.STATUSES):
            raise ValidationError({'status': 'حالة غير معروفة.'})
        internal = request.data.get('internal_notes')
        leads.update(lead, request.user, new_status, str(request.data.get('note', '')),
                     None if internal is None else str(internal), request=request)
        return Response(self.get_serializer(self.get_queryset().get(pk=lead.pk)).data)

    @action(detail=True, methods=['post'])
    def convert(self, request, pk=None):
        """Create the school (with a trial) from the request, and tell the requester."""
        lead = self.get_object()
        if lead.school_id:
            raise ValidationError({'error': 'أُنشئت مدرسة لهذا الطلب من قبل.'})
        data = {
            'name': lead.school_name, 'phone': lead.phone, 'address': lead.city,
            'admin_email': lead.email, **({'plan': lead.plan_id} if lead.plan_id else {}),
            **{k: v for k, v in request.data.items() if k not in ('is_active', 'owner')},
        }
        owner = _owner_of(lead)
        if owner is not None:  # an owner's request: the school joins their account, no new admin
            data.update(owner=owner.pk, admin_username='', admin_email='')
        elif not str(data.get('admin_username') or '').strip():
            raise ValidationError({'admin_username': 'أدخل اسم دخول مدير المدرسة.'})
        serializer = SchoolSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        default_note = ('جهّزنا المدرسة وأضفناها إلى حسابك، وبدأت فترة تجربتها المجانية. اخترها من أعلى لوحتك.'
                        if owner is not None else
                        'جهّزنا نسخة مدرستك وبدأت فترة التجربة المجانية. أرسلنا إلى بريد مدير المدرسة '
                        'اسم الدخول ورابطاً يختار به كلمة المرور بنفسه.')
        with transaction.atomic():
            school = serializer.save()
            lead.school = school
            lead.save(update_fields=['school', 'updated_at'])
            leads.update(lead, request.user, PlatformRequest.TRIAL, str(request.data.get('note') or default_note),
                         request=request)
        return Response(self.get_serializer(self.get_queryset().get(pk=lead.pk)).data,
                        status=status.HTTP_201_CREATED)
