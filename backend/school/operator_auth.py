"""
The platform operator's account.

The operator runs the platform (plans, subscriptions, schools, requests,
site statistics) and never opens a school's own data: RolePermission
refuses every school endpoint to them. Because the account still controls
every school's subscription, it needs two-step sign-in (the `mfa` claim
in its token) before any platform page opens.
"""

from django.contrib.auth import get_user_model
from django.core import signing
from django.utils import timezone
from rest_framework import status, views
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from . import login_guard
from .models import TwoFactor
from .permissions import RolePermission, activate_request_school, get_role, is_platform_admin

User = get_user_model()

OTP_TICKET_SALT = 'school.login-otp'


def has_mfa(request):
    auth = getattr(request, 'auth', None)
    try:
        return bool(auth and auth.get('mfa'))
    except AttributeError:
        return False


def two_factor_enabled(user):
    return TwoFactor.objects.filter(user=user, enabled_at__isnull=False).exists()


# ------------------------------------------------------------------ operator views

class OperatorOnly(RolePermission):
    """The operator, with or without two-step sign-in yet (it is how they set it up)."""
    message = 'هذه الصفحة لمشغّل المنصة فقط.'

    def has_permission(self, request, view):
        if get_role(request.user) is None or not is_platform_admin(request.user):
            return False
        activate_request_school(request)
        return True


# ------------------------------------------------------------------ two-step sign-in

def otp_ticket(user):
    # Tied to the password hash, so a password change voids an open ticket.
    return signing.dumps({'u': user.pk, 'h': user.password[-16:]}, salt=OTP_TICKET_SALT)


def user_from_ticket(ticket):
    try:
        data = signing.loads(str(ticket or ''), salt=OTP_TICKET_SALT, max_age=300)
    except signing.BadSignature:
        return None
    user = User.objects.filter(pk=data.get('u'), is_active=True).first()
    if user is None or user.password[-16:] != data.get('h'):
        return None
    return user


class TwoFactorSetupView(views.APIView):
    """Operator: get a new secret to add to an authenticator app (before it is enabled)."""
    permission_classes = [OperatorOnly]

    def post(self, request):
        if two_factor_enabled(request.user):
            raise ValidationError({'error': 'التحقق بخطوتين مفعّل بالفعل لهذا الحساب.'})
        secret = login_guard.new_secret()
        TwoFactor.objects.update_or_create(user=request.user, defaults={'secret': secret, 'last_step': 0})
        return Response({
            'secret': secret,
            'uri': login_guard.provisioning_uri(secret, request.user.get_username()),
        })


class TwoFactorEnableView(views.APIView):
    """Operator: confirm the app works with one code; the session then counts as two-step."""
    permission_classes = [OperatorOnly]

    def post(self, request):
        from .views import signed_in_response
        two_factor = TwoFactor.objects.filter(user=request.user, enabled_at__isnull=True).first()
        if two_factor is None:
            raise ValidationError({'error': 'ابدأ الإعداد من جديد.'})
        if not login_guard.verify_code(two_factor, request.data.get('code')):
            raise ValidationError({'code': 'الرمز غير صحيح. تأكد من وقت الهاتف واكتب الرمز الظاهر الآن.'})
        two_factor.enabled_at = timezone.now()
        two_factor.save(update_fields=['enabled_at'])
        return signed_in_response(request, request.user, mfa=True)


class LoginOtpView(views.APIView):
    """Second step of sign-in: the ticket from the first step and an app code."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        from .views import signed_in_response
        user = user_from_ticket(request.data.get('ticket'))
        if user is None:
            return Response({'error': 'انتهت مهلة الخطوة الثانية. سجّل الدخول من جديد.'},
                            status=status.HTTP_401_UNAUTHORIZED)
        ip = login_guard.client_ip(request)
        key = f'otp:{user.pk}'
        if login_guard.blocked(key, ip):
            return Response({'error': login_guard.BLOCKED_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        two_factor = TwoFactor.objects.filter(user=user, enabled_at__isnull=False).first()
        if two_factor is None or not login_guard.verify_code(two_factor, request.data.get('code')):
            login_guard.record_failure(key, ip)
            return Response({'error': 'رمز التحقق غير صحيح.'}, status=status.HTTP_401_UNAUTHORIZED)
        login_guard.clear(key, ip)
        return signed_in_response(request, user, mfa=True)
