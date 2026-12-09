"""
Password reset by email.

The request always gets the same answer whether or not an account
matched, so it can't be used to discover usernames or addresses. Links
use Django's token generator: valid for PASSWORD_RESET_TIMEOUT, single
use (the token is tied to the current password hash), and invalid once
the account is deactivated.
"""

import logging

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db.models import Q
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework.exceptions import ValidationError

from .permissions import get_role, school_for

logger = logging.getLogger(__name__)
User = get_user_model()

INVALID_LINK = 'رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.'


def _site(request):
    return settings.SITE_URL or request.build_absolute_uri('/').rstrip('/')


def _school_name(user):
    school = school_for(user)
    return school.name if school else settings.PLATFORM_NAME


def _send(user, subject, text):
    subject = f'{subject} · {settings.PLATFORM_NAME}'
    text = f'{text}\n—\n{settings.PLATFORM_NAME}\n'
    try:
        send_mail(subject, text, settings.DEFAULT_FROM_EMAIL, [user.email], fail_silently=False)
    except Exception:  # SMTP down or misconfigured: log it, never tell the requester.
        logger.exception('Could not send email to user %s', user.pk)


def request_reset(request, identifier):
    identifier = (identifier or '').strip()
    if not identifier:
        raise ValidationError({'identifier': 'أدخل اسم الدخول أو البريد الإلكتروني.'})
    users = User.objects.filter(
        Q(username__iexact=identifier) | Q(email__iexact=identifier), is_active=True,
    ).exclude(email='')
    for user in users:
        if get_role(user) is None:
            continue
        link = reset_link(request, user)
        minutes = settings.PASSWORD_RESET_TIMEOUT // 60
        _send(user, 'استعادة كلمة المرور', (
            f'مرحباً {user.first_name or user.username}،\n\n'
            f'طُلبت استعادة كلمة المرور لحسابك ({user.username}) في {_school_name(user)}.\n'
            f'لتعيين كلمة مرور جديدة افتح الرابط التالي خلال {minutes} دقيقة:\n\n{link}\n\n'
            'إذا لم تطلب ذلك فتجاهل هذه الرسالة، ولن يتغير شيء في حسابك.\n'
        ))


def reset_link(request, user):
    """A single-use link to set a new password, valid for PASSWORD_RESET_TIMEOUT."""
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    return f'{_site(request)}/reset-password?uid={uid}&token={token}'


def send_platform_link(request, user, link, new_account=False):
    """Email a link the platform's team issued at the school's request."""
    minutes = settings.PASSWORD_RESET_TIMEOUT // 60
    if new_account:
        subject = 'حساب مدير المدرسة'
        intro = (f'أنشأت إدارة المنصة حساب مدير لمدرستكم ({_school_name(user)}) باسم الدخول ({user.username}). '
                 f'اختر كلمة المرور بنفسك من الرابط التالي خلال {minutes} دقيقة:')
    else:
        subject = 'إعادة تعيين كلمة المرور'
        intro = (f'بناءً على طلب مدرستكم ({_school_name(user)}) أرسلت إدارة المنصة رابطاً لتعيين كلمة مرور جديدة '
                 f'لحسابك ({user.username}). افتحه خلال {minutes} دقيقة:')
    _send(user, subject, (
        f'مرحباً {user.first_name or user.username}،\n\n{intro}\n\n{link}\n\n'
        'إذا لم يطلب أحد في مدرستكم ذلك فتجاهل الرسالة وتواصل مع إدارة المنصة.\n'
    ))


def _user_from(uidb64, token):
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uidb64 or '')))
    except (User.DoesNotExist, ValueError, TypeError, OverflowError):
        return None
    if not user.is_active or get_role(user) is None or not default_token_generator.check_token(user, token or ''):
        return None
    return user


def check(uidb64, token):
    user = _user_from(uidb64, token)
    if user is None:
        raise ValidationError({'error': INVALID_LINK})
    return user


def confirm(uidb64, token, password):
    user = check(uidb64, token)
    try:
        validate_password(password or '', user=user)
    except DjangoValidationError as exc:
        raise ValidationError({'password': list(exc.messages)})
    user.set_password(password)
    user.save(update_fields=['password'])
    _send(user, 'تم تغيير كلمة المرور', (
        f'مرحباً {user.first_name or user.username}،\n\n'
        f'تم تغيير كلمة مرور حسابك ({user.username}) في {_school_name(user)}.\n'
        'إذا لم تكن أنت من غيّرها فتواصل مع إدارة المدرسة فوراً.\n'
    ))
    return user
