"""
Password reset by email.

The request always gets the same answer whether or not an account
matched, so it can't be used to discover usernames or addresses. Links
use Django's token generator: valid for PASSWORD_RESET_TIMEOUT, single
use (the token is tied to the current password hash), and invalid once
the account is deactivated.
"""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework.exceptions import ValidationError

from . import emails
from .permissions import get_role, school_for

User = get_user_model()

INVALID_LINK = 'رابط الاستعادة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.'


def _site(request):
    return emails.site_url(request)


def _school_name(user):
    school = school_for(user)
    return school.name if school else settings.PLATFORM_NAME


def _name(user):
    return user.first_name or user.username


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
        minutes = settings.PASSWORD_RESET_TIMEOUT // 60
        emails.send(
            [user.email], 'استعادة كلمة المرور', request=request, school=_school_name(user),
            title='استعادة كلمة المرور', greeting=f'مرحباً {_name(user)}،',
            paragraphs=['طُلبت استعادة كلمة المرور لحسابك. اضغط الزر واختر كلمة مرور جديدة.'],
            facts=[('اسم الدخول', user.username), ('صلاحية الرابط', f'{minutes} دقيقة، ولمرة واحدة')],
            button_label='تعيين كلمة مرور جديدة', button_url=reset_link(request, user),
            note='إن لم تطلب ذلك فتجاهل هذه الرسالة، ولن يتغير شيء في حسابك.',
        )


def reset_link(request, user):
    """A single-use link to set a new password, valid for PASSWORD_RESET_TIMEOUT."""
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    return f'{_site(request)}/reset-password?uid={uid}&token={token}'


def send_platform_link(request, user, link, new_account=False):
    """Email a link the platform's team issued at the school's request."""
    minutes = settings.PASSWORD_RESET_TIMEOUT // 60
    if new_account:
        subject = title = 'مرحباً بك مديراً للمدرسة'
        paragraphs = [
            'أنشأت إدارة المنصة حساب مدير لمدرستكم. اختر كلمة المرور بنفسك من الزر أدناه، '
            'ثم ادخل وأضف بقية الموظفين من الإعدادات.',
            'لا يعرف أحد كلمة مرورك غيرك، ولا ترى إدارة المنصة بيانات مدرستكم.',
        ]
        button = 'اختر كلمة المرور وابدأ'
    else:
        subject = title = 'إعادة تعيين كلمة المرور'
        paragraphs = ['بناءً على طلب مدرستكم أرسلت إدارة المنصة رابطاً لتعيين كلمة مرور جديدة لحسابك.']
        button = 'تعيين كلمة مرور جديدة'
    emails.send(
        [user.email], subject, request=request, school=_school_name(user),
        title=title, greeting=f'مرحباً {_name(user)}،', paragraphs=paragraphs,
        facts=[('اسم الدخول', user.username), ('صلاحية الرابط', f'{minutes} دقيقة، ولمرة واحدة')],
        button_label=button, button_url=link,
        note='إن لم يطلب أحد في مدرستكم ذلك فتجاهل الرسالة وتواصل مع إدارة المنصة.',
    )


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
    emails.send(
        [user.email], 'تم تغيير كلمة المرور', school=_school_name(user),
        title='تم تغيير كلمة المرور', greeting=f'مرحباً {_name(user)}،',
        paragraphs=['تم تغيير كلمة مرور حسابك بنجاح. يمكنك الدخول الآن بكلمة المرور الجديدة.'],
        facts=[('اسم الدخول', user.username)],
        button_label='الدخول إلى الحساب', button_url=f'{emails.site_url()}/login' if emails.site_url() else '',
        note='إن لم تكن أنت من غيّرها فتواصل مع إدارة المدرسة فوراً.',
    )
    return user
