"""
Schools' public profile pages on the platform (/s/<slug>): the public
page and directory, the editor for the school's admin, and messages
visitors send from a page (they land in the school's inbox).
"""

from django import forms
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from . import leads, subscriptions
from .models import ContactMessage, School, SchoolPage, Stage
from .permissions import ADMIN, RolePermission

MAX_IMAGE_BYTES = 3 * 1024 * 1024
IMAGE_FORMATS = {'JPEG', 'PNG', 'WEBP'}


def get_page(school):
    page, _ = SchoolPage.objects.get_or_create(
        school=school, defaults={'phone': school.phone, 'address': school.address})
    return page


def is_live(page):
    return page.is_published and page.school.is_active and subscriptions.page_enabled(page.school)


def _image_url(field):
    return field.url if field else ''


def public_payload(page):
    school = page.school
    data = {
        'slug': school.slug,
        'name': school.name,
        'tagline': page.tagline,
        'about': page.about,
        'founded_year': page.founded_year,
        'theme': page.theme,
        'layout': page.layout,
        'logo': _image_url(page.logo),
        'cover': _image_url(page.cover),
        'highlights': page.highlights,
        'admissions_open': page.admissions_open,
        'admissions_note': page.admissions_note if page.admissions_open else '',
        'phone': page.phone,
        'whatsapp': page.whatsapp,
        'email': page.email,
        'address': page.address,
        'map_url': page.map_url,
        'facebook_url': page.facebook_url,
        'accept_messages': page.accept_messages,
        'portal': subscriptions.portal_enabled(school),
        'stages': [],
        'students': None,
    }
    if page.show_stages:
        stages = Stage._base_manager.filter(school=school, is_active=True,
                                            grades__is_active=True).distinct().order_by('order', 'id')
        data['stages'] = [{'value': s.kind or str(s.pk), 'label': s.name} for s in stages]
    if page.show_student_count:
        data['students'] = subscriptions.usage(school)['students']
    return data


# ------------------------------------------------------------------ public

class PublicSchoolsView(views.APIView):
    """The directory of schools with a live page."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        pages = (SchoolPage.objects.filter(is_published=True, school__is_active=True)
                 .select_related('school').order_by('school__name'))
        return Response([{
            'slug': p.school.slug, 'name': p.school.name, 'tagline': p.tagline, 'theme': p.theme,
            'logo': _image_url(p.logo), 'address': p.address, 'admissions_open': p.admissions_open,
        } for p in pages if subscriptions.page_enabled(p.school)])


class PublicSchoolPageView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, slug):
        page = SchoolPage.objects.select_related('school').filter(school__slug=slug).first()
        if page is None or not is_live(page):
            return Response({'error': 'هذه الصفحة غير متاحة.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(public_payload(page))


class PageMessageThrottle(AnonRateThrottle):
    scope = 'school_page_message'
    rate = '6/hour'


class PageMessageSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, error_messages={'blank': 'أدخل الاسم.', 'required': 'أدخل الاسم.'})
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default='')
    email = serializers.EmailField(required=False, allow_blank=True, default='')
    message = serializers.CharField(max_length=3000, error_messages={'blank': 'اكتب رسالتك.', 'required': 'اكتب رسالتك.'})
    website = serializers.CharField(required=False, allow_blank=True, default='')  # honeypot

    def validate_phone(self, value):
        if value and not 9 <= len(leads.phone_digits(value)) <= 15:
            raise ValidationError('أدخل رقم هاتف صحيحاً.')
        return value.strip()

    def validate(self, attrs):
        if not attrs['phone'] and not attrs['email']:
            raise ValidationError({'phone': 'أدخل رقم الهاتف أو البريد لنرد عليك.'})
        return attrs


class PublicSchoolMessageView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PageMessageThrottle]

    def post(self, request, slug):
        page = SchoolPage.objects.select_related('school').filter(school__slug=slug).first()
        if page is None or not is_live(page) or not page.accept_messages:
            return Response({'error': 'هذه الصفحة لا تستقبل رسائل.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = PageMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if not data['website']:
            ContactMessage.objects.create(
                school=page.school, name=data['name'], phone=data['phone'], email=data['email'],
                subject='رسالة من صفحة المدرسة على المنصة', message=data['message'],
            )
        return Response({'message': 'وصلت رسالتك إلى إدارة المدرسة، وسيتواصلون معك قريباً.'},
                        status=status.HTTP_201_CREATED)


# ------------------------------------------------------------------ the school's editor

class HighlightSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=80)
    text = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')


class SchoolPageSerializer(serializers.ModelSerializer):
    highlights = HighlightSerializer(many=True, required=False)
    logo = serializers.SerializerMethodField()
    cover = serializers.SerializerMethodField()

    class Meta:
        model = SchoolPage
        fields = ['is_published', 'tagline', 'about', 'founded_year', 'theme', 'layout', 'logo', 'cover', 'highlights',
                  'show_stages', 'show_student_count', 'admissions_open', 'admissions_note', 'phone', 'whatsapp',
                  'email', 'address', 'map_url', 'facebook_url', 'accept_messages', 'updated_at']
        read_only_fields = ['updated_at']
        extra_kwargs = {'founded_year': {'min_value': 1800, 'max_value': 2100}}

    def get_logo(self, obj):
        return _image_url(obj.logo)

    def get_cover(self, obj):
        return _image_url(obj.cover)

    def validate_highlights(self, value):
        if len(value) > 6:
            raise ValidationError('ست نقاط على الأكثر.')
        return [dict(item) for item in value]

    def validate_map_url(self, value):
        if value and not value.startswith('https://'):
            raise ValidationError('ألصق رابط الخريطة كاملاً (يبدأ بـ https://).')
        return value


def _editor_payload(page):
    access = subscriptions.page_access(subscriptions.get_subscription(page.school))
    return {
        **SchoolPageSerializer(page).data,
        'access': access,
        'live': page.is_published and page.school.is_active and access['enabled'],
        'url': f'/s/{page.school.slug}',
        'school_name': page.school.name,
    }


class SchoolPageView(views.APIView):
    """The current school's page; only its admin edits it."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN,)}
    school_wide = True

    def get(self, request):
        return Response(_editor_payload(get_page(request.school)))

    def patch(self, request):
        page = get_page(request.school)
        serializer = SchoolPageSerializer(page, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(_editor_payload(page))


class SchoolPageImageView(views.APIView):
    """POST a logo or cover (multipart: kind, file); DELETE ?kind= removes it."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN,)}
    school_wide = True

    @staticmethod
    def _kind(value):
        if value not in ('logo', 'cover'):
            raise ValidationError({'kind': 'نوع الصورة غير معروف.'})
        return value

    def post(self, request):
        kind = self._kind(request.data.get('kind'))
        upload = request.FILES.get('file')
        if upload is None:
            raise ValidationError({'file': 'اختر صورة.'})
        if upload.size > MAX_IMAGE_BYTES:
            raise ValidationError({'file': 'حجم الصورة أكبر من 3 ميغابايت.'})
        try:
            image = forms.ImageField().clean(upload)  # opens and verifies it with Pillow
        except DjangoValidationError:
            raise ValidationError({'file': 'الملف ليس صورة صالحة.'})
        if getattr(image.image, 'format', None) not in IMAGE_FORMATS:
            raise ValidationError({'file': 'الصيغ المقبولة: JPG أو PNG أو WEBP.'})
        page = get_page(request.school)
        old = getattr(page, kind)
        upload.seek(0)
        getattr(page, kind).save(upload.name, upload, save=True)
        if old and old.name != getattr(page, kind).name:
            old.storage.delete(old.name)
        return Response(_editor_payload(page))

    def delete(self, request):
        kind = self._kind(request.query_params.get('kind'))
        page = get_page(request.school)
        field = getattr(page, kind)
        if field:
            field.delete(save=True)
        return Response(_editor_payload(page))
