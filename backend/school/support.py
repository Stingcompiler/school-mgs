"""
How the platform operator may see and touch a school's data.

The rules, enforced in permissions.py:
  * An operator needs two-step sign-in (the `mfa` claim in their token)
    for any platform or school data. Until then only the setup page works.
  * Inside a school the operator reads only. To change anything they start
    a support session: a stated reason, 60 minutes, ended any time.
  * Every school the operator opens (once an hour), every change, and
    every support session go into the school's support log, which the
    school's admin reads under Settings. Nobody can edit or delete it.
  * Family messages stay hidden from the operator unless the school's
    admin allows it; only the school's own admin can change that.
"""

import datetime

from django.contrib.auth import get_user_model
from django.core import signing
from django.utils import timezone
from rest_framework import status, views
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, SAFE_METHODS
from rest_framework.response import Response

from . import login_guard
from .models import SupportLog, SupportSession, TwoFactor
from .permissions import ADMIN, RolePermission, activate_request_school, get_role, is_platform_admin

User = get_user_model()

SESSION_MINUTES = 60
VIEW_LOG_EVERY = datetime.timedelta(hours=1)
OTP_TICKET_SALT = 'school.login-otp'


def has_mfa(request):
    auth = getattr(request, 'auth', None)
    try:
        return bool(auth and auth.get('mfa'))
    except AttributeError:
        return False


def two_factor_enabled(user):
    return TwoFactor.objects.filter(user=user, enabled_at__isnull=False).exists()


def active_session(user, school):
    return (SupportSession.objects
            .filter(user=user, school=school, ended_at__isnull=True, expires_at__gt=timezone.now())
            .order_by('-started_at').first())


def _log(request, school, kind, detail=''):
    SupportLog.objects.create(
        school=school, user=request.user, username=request.user.get_username(), kind=kind,
        method=request.method if kind in (SupportLog.VIEW, SupportLog.WRITE) else '',
        path=request.path[:300], detail=detail[:300],
    )


def record(request, school):
    """Log an operator's request in a school: each change, and opening the school once an hour."""
    if request.method not in SAFE_METHODS:
        _log(request, school, SupportLog.WRITE)
        return
    recent = SupportLog.objects.filter(
        school=school, user=request.user, kind=SupportLog.VIEW,
        created_at__gte=timezone.now() - VIEW_LOG_EVERY,
    ).exists()
    if not recent:
        _log(request, school, SupportLog.VIEW)


def check_operator(request, school):
    """
    For RolePermission: None if the operator may go on, else the message to refuse with.
    Logs what is allowed.
    """
    if not has_mfa(request):
        return 'فعّل التحقق بخطوتين لحساب المشغّل قبل عرض بيانات المدارس.'
    if request.method not in SAFE_METHODS and active_session(request.user, school) is None:
        return 'دخولك لهذه المدرسة للقراءة فقط. فعّل «وضع الدعم» مع ذكر السبب لإجراء أي تعديل.'
    record(request, school)
    return None


def require_family_messages(request):
    """Family messages are the school's: the operator sees them only with the school's permission."""
    if is_platform_admin(request.user) and not request.school.support_family_messages:
        raise PermissionDenied('رسائل أولياء الأمور خاصة بالمدرسة. لا يطّلع عليها فريق المنصة '
                               'إلا إذا سمح مدير المدرسة بذلك من الإعدادات.')


def _session_data(session):
    if session is None:
        return None
    return {'id': session.pk, 'reason': session.reason, 'started_at': session.started_at,
            'expires_at': session.expires_at}


# ------------------------------------------------------------------ operator views

class OperatorOnly(RolePermission):
    """The operator, with or without two-step sign-in yet (it is how they set it up)."""
    message = 'هذه الصفحة لمشغّل المنصة فقط.'

    def has_permission(self, request, view):
        if get_role(request.user) is None or not is_platform_admin(request.user):
            return False
        activate_request_school(request)
        return True


class SupportStatusView(views.APIView):
    """What the operator may do right now, in the school they are viewing."""
    permission_classes = [OperatorOnly]

    def get(self, request):
        school = getattr(request, 'school', None)
        return Response({
            'two_factor': two_factor_enabled(request.user),
            'mfa': has_mfa(request),
            'school': {'id': school.pk, 'name': school.name} if school else None,
            'session': _session_data(active_session(request.user, school)) if school else None,
            'family_messages_allowed': bool(school and school.support_family_messages),
            'session_minutes': SESSION_MINUTES,
        })


class SupportSessionView(views.APIView):
    permission_classes = [OperatorOnly]

    def _school(self, request):
        if not has_mfa(request):
            raise PermissionDenied('فعّل التحقق بخطوتين أولاً.')
        school = getattr(request, 'school', None)
        if school is None:
            raise ValidationError({'error': 'اختر مدرسة أولاً.'})
        return school

    def post(self, request):
        school = self._school(request)
        reason = str(request.data.get('reason') or '').strip()
        if len(reason) < 5:
            raise ValidationError({'reason': 'اكتب سبب الدعم (5 أحرف على الأقل). يظهر لمدير المدرسة.'})
        now = timezone.now()
        SupportSession.objects.filter(user=request.user, school=school, ended_at__isnull=True).update(ended_at=now)
        session = SupportSession.objects.create(
            school=school, user=request.user, reason=reason[:300],
            expires_at=now + datetime.timedelta(minutes=SESSION_MINUTES),
        )
        _log(request, school, SupportLog.START, reason)
        return Response({'session': _session_data(session)}, status=status.HTTP_201_CREATED)

    def delete(self, request):
        school = self._school(request)
        session = active_session(request.user, school)
        if session is not None:
            session.ended_at = timezone.now()
            session.save(update_fields=['ended_at'])
            _log(request, school, SupportLog.END)
        return Response({'session': None})


# ------------------------------------------------------------------ the school's side

class SupportLogView(views.APIView):
    """The school's admin reads what platform support did; they also set the messages permission."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN,)}

    def get(self, request):
        school = request.school
        rows = SupportLog.objects.filter(school=school).order_by('-created_at')[:200]
        return Response({
            'family_messages_allowed': school.support_family_messages,
            'results': [{
                'id': r.pk, 'username': r.username, 'kind': r.kind, 'kind_display': r.get_kind_display(),
                'method': r.method, 'path': r.path, 'detail': r.detail, 'created_at': r.created_at,
            } for r in rows],
        })

    def patch(self, request):
        if is_platform_admin(request.user):
            raise PermissionDenied('هذا الإعداد يغيّره مدير المدرسة فقط.')
        school = request.school
        value = request.data.get('family_messages')
        if not isinstance(value, bool):
            raise ValidationError({'family_messages': 'قيمة غير صالحة.'})
        school.support_family_messages = value
        school.save(update_fields=['support_family_messages'])
        return Response({'family_messages_allowed': value})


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
