"""
Requests from the platform's public website: free trials, demos and
questions. Each gets a tracking code; the requester follows it with that
code and their phone number, so a code alone reveals nothing.
"""

import logging
import re
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.db import IntegrityError, transaction

from . import subscriptions
from .models import PlatformRequest, PlatformRequestUpdate

logger = logging.getLogger(__name__)
User = get_user_model()

ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'  # no 0/O, 1/I/L
PUBLIC_NOTES = {
    PlatformRequest.NEW: 'استلمنا طلبك، وسيتواصل معك فريقنا خلال يوم عمل.',
}


def phone_digits(phone):
    return re.sub(r'\D', '', phone or '')


def same_phone(a, b):
    """Compare the last 9 digits: 0912…, 249912… and +249 912… are one number."""
    a, b = phone_digits(a), phone_digits(b)
    return len(a) >= 9 and len(b) >= 9 and a[-9:] == b[-9:]


def new_code():
    return 'SM-' + ''.join(secrets.choice(ALPHABET) for _ in range(6))


def _send(to, subject, text):
    if not to:
        return
    try:
        send_mail(f'{subject} · {settings.PLATFORM_NAME}', f'{text}\n—\n{settings.PLATFORM_NAME}\n',
                  settings.DEFAULT_FROM_EMAIL, to, fail_silently=False)
    except Exception:
        logger.exception('Could not send request email')


def _site(request):
    return settings.SITE_URL or request.build_absolute_uri('/').rstrip('/')


def create(request, **data):
    for _ in range(5):
        try:
            with transaction.atomic():
                lead = PlatformRequest.objects.create(code=new_code(), **data)
                PlatformRequestUpdate.objects.create(request=lead, status=lead.status,
                                                     note=PUBLIC_NOTES[PlatformRequest.NEW])
            break
        except IntegrityError:  # code collision: try another
            continue
    else:
        raise RuntimeError('Could not allocate a request code')

    subscriptions.log('request_received', None, None,
                      f'{lead.code} · {lead.get_kind_display()} · {lead.school_name or lead.contact_name}')
    site = _site(request)
    track = f'{site}/track?code={lead.code}'
    admins = list(User.objects.filter(is_superuser=True, is_active=True, staff_profile__isnull=True)
                  .exclude(email='').values_list('email', flat=True))
    _send(admins, f'طلب جديد: {lead.get_kind_display()}', '\n'.join(filter(None, [
        f'الرقم: {lead.code}',
        f'المدرسة: {lead.school_name}' if lead.school_name else '',
        f'الاسم: {lead.contact_name}',
        f'الهاتف: {lead.phone}',
        f'البريد: {lead.email}' if lead.email else '',
        f'المدينة: {lead.city}' if lead.city else '',
        f'عدد الطلاب: {lead.students_estimate}' if lead.students_estimate else '',
        f'الرسالة: {lead.message}' if lead.message else '',
        '',
        f'المتابعة: {site}/dashboard/requests',
    ])))
    if lead.email:
        _send([lead.email], f'استلمنا طلبك ({lead.code})', '\n'.join([
            f'مرحباً {lead.contact_name}،',
            '',
            f'استلمنا طلب {lead.get_kind_display()}، وسيتواصل معك فريقنا قريباً.',
            f'رقم طلبك: {lead.code}',
            f'تابع حالته في أي وقت: {track}',
            '(ستحتاج رقم هاتفك الذي سجلته في الطلب)',
        ]))
    return lead


def update(lead, user, status=None, note='', internal_notes=None, request=None):
    """Move a request on; a note (or a new status) adds a step the requester sees."""
    note = (note or '').strip()[:500]
    changed = status and status != lead.status
    if changed:
        lead.status = status
    if internal_notes is not None:
        lead.internal_notes = internal_notes[:5000]
    lead.save()
    if changed or note:
        PlatformRequestUpdate.objects.create(request=lead, status=lead.status, note=note, user=user)
        if changed:
            subscriptions.log('request_status', user, lead.school,
                              f'{lead.code}: {lead.get_status_display()}')
        if lead.email and request is not None:
            _send([lead.email], f'تحديث على طلبك ({lead.code})', '\n'.join(filter(None, [
                f'حالة طلبك الآن: {lead.get_status_display()}',
                note,
                f'التفاصيل: {_site(request)}/track?code={lead.code}',
            ])))
    return lead


def find(code, phone):
    lead = PlatformRequest.objects.filter(code=(code or '').strip().upper()).first()
    if lead is None or not same_phone(lead.phone, phone):
        return None
    return lead
