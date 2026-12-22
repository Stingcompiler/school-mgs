"""
Subscriptions: what a school pays the platform, and what that allows.

A subscription runs until `period_end`. After it there are GRACE_DAYS in
which everything still works (with a warning); after that the school is
read-only: its staff can see and print everything, but change nothing,
until a payment is recorded. Data is never locked away or deleted.
"""

import calendar
import datetime
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Max, Sum
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import (
    AcademicYear, Enrollment, Plan, PlatformEvent, School, StaffProfile, Subscription, SubscriptionPayment,
)

# The website promises this many days (frontend/src/lib/brand.js TRIAL_DAYS);
# TrialDaysTests fails if the two differ.
TRIAL_DAYS = 30
GRACE_DAYS = getattr(settings, 'SUBSCRIPTION_GRACE_DAYS', 7)

TRIAL, ACTIVE, GRACE, EXPIRED, COMPLIMENTARY = 'trial', 'active', 'grace', 'expired', 'complimentary'
STATUS_LABELS = {
    TRIAL: 'تجريبي', ACTIVE: 'ساري', GRACE: 'فترة سماح', EXPIRED: 'منتهٍ (قراءة فقط)', COMPLIMENTARY: 'مجاني',
}


def today():
    return timezone.localdate()


def add_months(date, months):
    month = date.month - 1 + months
    year = date.year + month // 12
    month = month % 12 + 1
    return datetime.date(year, month, min(date.day, calendar.monthrange(year, month)[1]))


def get_subscription(school, fresh=True):
    """Read fresh by default: a cached relation can be stale after a payment or plan change."""
    if fresh:
        return Subscription.objects.select_related('plan').filter(school=school).first()
    try:
        return school.subscription
    except Subscription.DoesNotExist:
        return None


def status(subscription, on=None):
    on = on or today()
    if subscription is None:
        return EXPIRED
    if subscription.complimentary:
        return COMPLIMENTARY
    if on <= subscription.period_end:
        return TRIAL if subscription.is_trial else ACTIVE
    if on <= subscription.period_end + datetime.timedelta(days=GRACE_DAYS):
        return GRACE
    return EXPIRED


def is_read_only(school):
    return status(get_subscription(school)) == EXPIRED


def page_access(subscription):
    """Whether the subscription gives the school a public page, and how."""
    if subscription is None:
        return {'enabled': False, 'source': None}
    if status(subscription) == EXPIRED:
        source = None
    elif subscription.complimentary:
        source = 'complimentary'
    elif subscription.plan.includes_page:
        source = 'plan'
    elif subscription.page_addon:
        source = 'addon'
    else:
        source = None
    return {'enabled': source is not None, 'source': source, 'addon': subscription.page_addon,
            'included': subscription.plan.includes_page}


def page_enabled(school):
    return page_access(get_subscription(school))['enabled']


def portal_access(subscription):
    """
    Whether the school's parents and students may use the portal. Unlike
    the dashboard, it stays readable after the subscription expires (the
    families' fees and results remain visible); portal.py stops new
    writes then.
    """
    if subscription is None:
        return {'enabled': False, 'source': None}
    if subscription.complimentary:
        source = 'complimentary'
    elif subscription.plan.includes_portal:
        source = 'plan'
    elif subscription.portal_addon:
        source = 'addon'
    else:
        source = None
    return {'enabled': source is not None, 'source': source, 'addon': subscription.portal_addon,
            'included': subscription.plan.includes_portal}


def multi_school_allowed(user):
    """An owner may run several schools when their first school's plan includes it (Enterprise)."""
    profile = getattr(user, 'staff_profile', None)
    if profile is None or profile.role != StaffProfile.ROLE_ADMIN:
        return False
    subscription = get_subscription(profile.school)
    return bool(subscription and (subscription.complimentary or subscription.plan.includes_multi_school))


def enterprise_plan():
    return Plan.objects.filter(is_active=True, includes_multi_school=True).order_by('order', 'id').first()


def portal_enabled(school):
    return school.is_active and portal_access(get_subscription(school))['enabled']


# ------------------------------------------------------------------ usage & limits

def usage(school):
    year = AcademicYear._base_manager.filter(school=school, is_current=True).first()
    students = Enrollment._base_manager.filter(
        student__school=school, academic_year=year, status=Enrollment.STATUS_ACTIVE,
    ).count() if year else 0
    staff = StaffProfile.objects.filter(school=school, user__is_active=True).count()
    return {'students': students, 'staff': staff}


LIMITS = {
    'students': ('max_students', 'وصلت المدرسة إلى الحد الأقصى لعدد الطلاب في باقتها ({limit} طالب). رقِّ الباقة لإضافة المزيد.'),
    'staff': ('max_staff', 'وصلت المدرسة إلى الحد الأقصى لعدد حسابات الموظفين في باقتها ({limit}). رقِّ الباقة أو عطّل حساباً غير مستخدم.'),
}


def check_limit(school, kind, adding=1):
    """Refuse adding students/staff accounts (one, unless `adding` says more) beyond the plan's limit."""
    subscription = get_subscription(school)
    if subscription is None or subscription.complimentary:
        return
    field, message = LIMITS[kind]
    limit = getattr(subscription.plan, field)
    if limit is None:
        return
    room = limit - usage(school)[kind]
    if room <= 0:
        raise ValidationError({'error': message.format(limit=limit)})
    if adding > room:
        raise ValidationError({
            'error': f'المطلوب إضافته {adding}، والمتبقي في باقة المدرسة {room} (حدها {limit}). '
                     'رقِّ الباقة، أو أضف عدداً أقل.'})


def summary(school, subscription=None):
    """What the school's staff see about their subscription."""
    subscription = subscription or get_subscription(school)
    if subscription is None:
        return None
    state = status(subscription)
    plan = subscription.plan
    return {
        'plan': {'id': plan.pk, 'name': plan.name, 'max_students': plan.max_students, 'max_staff': plan.max_staff,
                 'monthly_price': f'{plan.monthly_price:.2f}', 'includes_multi_school': plan.includes_multi_school},
        'status': state,
        'status_display': STATUS_LABELS[state],
        'is_trial': subscription.is_trial,
        'complimentary': subscription.complimentary,
        'period_end': subscription.period_end,
        'days_left': None if subscription.complimentary else (subscription.period_end - today()).days,
        'grace_ends': subscription.period_end + datetime.timedelta(days=GRACE_DAYS),
        'read_only': state == EXPIRED,
        'usage': usage(school),
        'page': page_access(subscription),
        'portal': portal_access(subscription),
    }


# ------------------------------------------------------------------ changes

def log(action, user=None, school=None, details=''):
    PlatformEvent.objects.create(action=action, user=user, school=school, details=details[:500])


def start_trial(school, plan=None, days=None, user=None):
    plan = plan or Plan.objects.filter(is_active=True).first()
    days = TRIAL_DAYS if days is None else days
    subscription = Subscription.objects.create(
        school=school, plan=plan, is_trial=True, period_end=today() + datetime.timedelta(days=days))
    log('trial_started', user, school, f'{plan.name} - {days} يوماً')
    return subscription


@transaction.atomic
def record_payment(school, user, months, amount, plan=None, method='bank', reference=''):
    subscription = Subscription.objects.select_for_update().get(school=school)
    plan = plan or subscription.plan
    if months < 1:
        raise ValidationError({'months': 'عدد الأشهر يجب أن يكون شهراً واحداً على الأقل.'})
    if amount <= 0:
        raise ValidationError({'amount': 'المبلغ يجب أن يكون أكبر من صفر.'})
    current = status(subscription)
    # Paid time continues where it ended (grace days are not free time);
    # a trial or a long-expired subscription starts today.
    if current in (ACTIVE, GRACE) and not subscription.is_trial:
        start = subscription.period_end + datetime.timedelta(days=1)
    else:
        start = today()
    end = add_months(start, months) - datetime.timedelta(days=1)
    payment = SubscriptionPayment.objects.create(
        school=school, plan=plan, amount=amount, months=months, method=method, reference=reference,
        period_start=start, period_end=end, previous_period_end=subscription.period_end,
        previous_is_trial=subscription.is_trial, previous_plan=subscription.plan, recorded_by=user,
    )
    subscription.plan = plan
    subscription.is_trial = False
    subscription.period_end = end
    subscription.save()
    log('payment_recorded', user, school, f'{amount:.2f} عن {months} شهر ({plan.name}) حتى {end}')
    return payment


@transaction.atomic
def void_payment(payment, user, reason):
    if not reason.strip():
        raise ValidationError({'reason': 'اذكر سبب الإلغاء.'})
    if payment.voided_at:
        raise ValidationError({'error': 'الدفعة ملغاة من قبل.'})
    latest = SubscriptionPayment.objects.filter(school=payment.school, voided_at__isnull=True).first()
    if latest != payment:
        raise ValidationError({'error': 'يمكن إلغاء آخر دفعة فقط.'})
    subscription = Subscription.objects.select_for_update().get(school=payment.school)
    # Days the operator added after this payment (extend) are a separate
    # decision: keep them on top of the period the school had before it.
    extra = max(subscription.period_end - payment.period_end, datetime.timedelta(0))
    subscription.period_end = payment.previous_period_end + extra
    subscription.is_trial = payment.previous_is_trial
    # The plan goes back too, unless it was changed again since this payment.
    if payment.previous_plan_id and subscription.plan_id == payment.plan_id:
        subscription.plan_id = payment.previous_plan_id
    subscription.save()
    payment.voided_at = timezone.now()
    payment.void_reason = reason.strip()
    payment.save()
    log('payment_voided', user, payment.school, f'{payment.amount:.2f} - {reason.strip()}')


@transaction.atomic
def extend(school, user, days, reason=''):
    if not 1 <= days <= 365:
        raise ValidationError({'days': 'عدد الأيام بين 1 و 365.'})
    subscription = Subscription.objects.select_for_update().get(school=school)
    subscription.period_end = max(subscription.period_end, today()) + datetime.timedelta(days=days)
    subscription.save()
    log('extended', user, school, f'{days} يوماً حتى {subscription.period_end}. {reason}'.strip())
    return subscription


def change_plan(school, user, plan):
    subscription = get_subscription(school)
    if subscription.plan_id == plan.pk:
        return subscription
    old = subscription.plan.name
    subscription.plan = plan
    subscription.save()
    log('plan_changed', user, school, f'{old} ← {plan.name}')
    return subscription


# ------------------------------------------------------------------ operations console

def overview():
    on = today()
    schools = list(School.objects.select_related('subscription__plan').order_by('id'))
    last_logins = dict(
        StaffProfile.objects.values_list('school').annotate(last=Max('user__last_login')).values_list('school', 'last')
    )
    rows, counts, mrr = [], {key: 0 for key in STATUS_LABELS}, Decimal('0')
    for school in schools:
        subscription = get_subscription(school, fresh=False)
        state = status(subscription, on)
        if school.is_active:
            counts[state] += 1
            if state in (ACTIVE, GRACE) and subscription and not subscription.is_trial:
                mrr += subscription.plan.monthly_price
        info = summary(school, subscription) if subscription else None
        rows.append({
            'id': school.pk, 'name': school.name, 'slug': school.slug, 'is_active': school.is_active,
            'plan': subscription.plan.name if subscription else None,
            'status': state, 'status_display': STATUS_LABELS[state],
            'period_end': subscription.period_end if subscription else None,
            'days_left': info['days_left'] if info else None,
            'usage': info['usage'] if info else usage(school),
            'max_students': subscription.plan.max_students if subscription else None,
            'max_staff': subscription.plan.max_staff if subscription else None,
            'last_login': last_logins.get(school.pk),
        })

    payments = SubscriptionPayment.objects.filter(voided_at__isnull=True)
    months = []
    for back in range(5, -1, -1):
        first = add_months(on.replace(day=1), -back)
        total = payments.filter(paid_at__date__gte=first, paid_at__date__lt=add_months(first, 1)).aggregate(
            total=Sum('amount'))['total'] or Decimal('0')
        months.append({'month': first.strftime('%Y-%m'), 'total': f'{total:.2f}'})

    soon = on + datetime.timedelta(days=14)
    attention = [
        r for r in rows if r['is_active'] and (
            r['status'] in (GRACE, EXPIRED)
            or (r['status'] in (TRIAL, ACTIVE) and r['period_end'] and r['period_end'] <= soon)
            or (r['max_students'] and r['usage']['students'] >= r['max_students'] * 0.9)
        )
    ]
    return {
        'totals': {
            'schools': len(schools),
            'active_schools': sum(1 for s in schools if s.is_active),
            'suspended_schools': sum(1 for s in schools if not s.is_active),
            'students': sum(r['usage']['students'] for r in rows if r['is_active']),
            'mrr': f'{mrr:.2f}',
            'revenue_this_month': months[-1]['total'],
        },
        'by_status': counts,
        'revenue_by_month': months,
        'attention': attention,
        'schools': rows,
        'unpriced_plans': Plan.objects.filter(is_active=True, monthly_price=0).count(),
        'grace_days': GRACE_DAYS,
    }
