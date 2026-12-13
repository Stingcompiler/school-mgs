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
from django.db import IntegrityError, transaction

from . import emails, subscriptions
from .arabic import digits_only
from .models import PlatformRequest, PlatformRequestUpdate

logger = logging.getLogger(__name__)
User = get_user_model()

ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'  # no 0/O, 1/I/L
PUBLIC_NOTES = {
    PlatformRequest.NEW: 'استلمنا طلبك، وسيتواصل معك فريقنا خلال يوم عمل.',
}


def phone_digits(phone):
    return digits_only(phone)


def same_phone(a, b):
    """Compare the last 9 digits: 0912…, 249912… and +249 912… are one number."""
    a, b = phone_digits(a), phone_digits(b)
    return len(a) >= 9 and len(b) >= 9 and a[-9:] == b[-9:]


def new_code():
    return 'SM-' + ''.join(secrets.choice(ALPHABET) for _ in range(6))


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
    emails.send(
        admins, f'طلب جديد: {lead.get_kind_display()}', request=request,
        title=f'طلب جديد: {lead.get_kind_display()}',
        paragraphs=['وصل طلب جديد من الموقع وينتظر التواصل.'],
        facts=[('الرقم', lead.code), ('المدرسة', lead.school_name), ('الاسم', lead.contact_name),
               ('الهاتف', lead.phone), ('البريد', lead.email), ('المدينة', lead.city),
               ('عدد الطلاب', lead.students_estimate), ('الرسالة', lead.message)],
        button_label='فتح طلبات العملاء', button_url=f'{site}/dashboard/requests',
    )
    if lead.email:
        emails.send(
            [lead.email], f'استلمنا طلبك ({lead.code})', request=request,
            title='استلمنا طلبك', greeting=f'مرحباً {lead.contact_name}،',
            paragraphs=[f'شكراً لاهتمامك. استلمنا طلب {lead.get_kind_display()}، وسيتواصل معك فريقنا قريباً.'],
            facts=[('رقم الطلب', lead.code), ('نوع الطلب', lead.get_kind_display())],
            button_label='تابع حالة طلبك', button_url=track,
            note='للمتابعة ستحتاج رقم الطلب ورقم الهاتف الذي سجلته فيه.',
        )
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
            emails.send(
                [lead.email], f'تحديث على طلبك ({lead.code})', request=request,
                title='تحديث على طلبك', greeting=f'مرحباً {lead.contact_name}،',
                paragraphs=[note] if note else ['تغيّرت حالة طلبك.'],
                facts=[('رقم الطلب', lead.code), ('الحالة الآن', lead.get_status_display())],
                button_label='عرض التفاصيل', button_url=f'{_site(request)}/track?code={lead.code}',
            )
    return lead


def find(code, phone):
    lead = PlatformRequest.objects.filter(code=(code or '').strip().upper()).first()
    if lead is None or not same_phone(lead.phone, phone):
        return None
    return lead
