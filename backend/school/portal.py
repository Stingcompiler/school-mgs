"""
The parent and student portal (phase 1: accounts and fees).

Portal accounts are kept apart from staff accounts:
- their tokens live in their own cookies, sent only to /api/portal/, and
  carry a "portal" claim; staff authentication refuses such tokens and the
  portal refuses tokens without it;
- they have no StaffProfile, so every dashboard endpoint refuses them.

A guardian signs in with the parent phone on file (matched on the last
9 digits) and sees every student of the school with that phone; a student
signs in with the student code and sees only themselves. The school issues
a one-time activation code (also used to reset a forgotten password).
"""

import datetime
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import check_password
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework import status, views
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.tokens import RefreshToken

from . import attendance, certificates, guardians, subscriptions, timetable
from .arabic import as_bool, digits_only
from .models import (
    AcademicYear, Conversation, PortalAccount, PortalEvent, Receipt, School, SchoolPage, Student,
)
from .exam_views import report_card
from .permissions import ADMIN, REGISTRAR, RolePermission
from .tenancy import activate, deactivate

User = get_user_model()

ACCESS_COOKIE = 'portal_access'
REFRESH_COOKIE = 'portal_refresh'
COOKIE_PATH = '/api/portal/'
ACCESS_LIFETIME = datetime.timedelta(hours=1)
REFRESH_LIFETIME = datetime.timedelta(days=30)
CODE_LIFETIME = datetime.timedelta(days=7)
MAX_FAILED = 5
LOCK_FOR = datetime.timedelta(minutes=15)
LOGIN_FAILED = f'بيانات الدخول غير صحيحة. بعد {MAX_FAILED} محاولات خاطئة يُقفل الحساب 15 دقيقة.'
ACTIVATE_FAILED = 'الرمز غير صحيح أو منتهي الصلاحية. اطلب رمزاً جديداً من المدرسة.'
NOT_ENABLED = 'بوابة أولياء الأمور غير متاحة لهذه المدرسة حالياً.'
# Compared against when no account matches, so a missing account takes as
# long to refuse as a wrong password.
_DUMMY_HASH = 'pbkdf2_sha256$600000$portal$9QdP3QZQ8Pz5x2w0rY7lZ3jx0n4c1r8bV2dZ3eQyX1E='


def last9(phone):
    digits = digits_only(phone)
    return digits[-9:] if len(digits) >= 9 else ''


def _code_hash(account, code):
    return salted_hmac('portal-activation-code', f'{account.pk}:{code}').hexdigest()


def _log(account, action, staff=None):
    PortalEvent.objects.create(school=account.school, account=account, action=action, staff=staff)


# ------------------------------------------------------------- tokens

def _set_cookie(response, key, value, lifetime):
    response.set_cookie(
        key, value, max_age=lifetime.total_seconds(), path=COOKIE_PATH, httponly=True,
        secure=settings.SIMPLE_JWT.get('AUTH_COOKIE_SECURE', False),
        samesite=settings.SIMPLE_JWT.get('AUTH_COOKIE_SAMESITE', 'Lax'),
    )


def _sign_in(response, account):
    refresh = RefreshToken.for_user(account.user)
    refresh['portal'] = True
    refresh['pv'] = account.token_version
    refresh.set_exp(lifetime=REFRESH_LIFETIME)
    access = refresh.access_token
    access.set_exp(lifetime=ACCESS_LIFETIME)
    _set_cookie(response, ACCESS_COOKIE, str(access), ACCESS_LIFETIME)
    _set_cookie(response, REFRESH_COOKIE, str(refresh), REFRESH_LIFETIME)
    return response


def _sign_out(response):
    response.delete_cookie(ACCESS_COOKIE, path=COOKIE_PATH)
    response.delete_cookie(REFRESH_COOKIE, path=COOKIE_PATH)
    return response


def _account_for_token(token):
    """The portal account a validated token belongs to, if it may still sign in."""
    if not token.get('portal'):
        return None
    account = PortalAccount.objects.select_related('school', 'user').filter(
        user_id=token.get(settings.SIMPLE_JWT.get('USER_ID_CLAIM', 'user_id'))).first()
    if (account is None or not account.is_active or account.activated_at is None
            or not account.user.is_active or token.get('pv') != account.token_version):
        return None
    return account


class PortalAuthentication(JWTAuthentication):
    """Portal cookies only, and only tokens issued by the portal."""

    def authenticate(self, request):
        raw = request.COOKIES.get(ACCESS_COOKIE)
        if not raw:
            return None
        token = self.get_validated_token(raw)
        account = _account_for_token(token)
        if account is None:
            raise AuthenticationFailed('انتهت الجلسة. سجّل الدخول من جديد.')
        request.portal_account = account
        return account.user, token


class PortalPermission(BasePermission):
    """A signed-in portal account of an active school whose plan has the portal."""

    message = NOT_ENABLED

    def has_permission(self, request, view):
        account = getattr(request, 'portal_account', None)
        if account is None:
            self.message = 'سجّل الدخول أولاً.'
            return False
        if not subscriptions.portal_enabled(account.school):
            return False
        activate(account.school)
        return True


class PortalView(views.APIView):
    authentication_classes = [PortalAuthentication]
    permission_classes = [PortalPermission]


# ------------------------------------------------------------- data

def account_students(account):
    """The students this account may see, oldest first."""
    # The school is named explicitly: this must never reach another school,
    # whether or not a current school is active.
    students = Student.objects.filter(school=account.school)
    if account.kind == PortalAccount.KIND_STUDENT:
        return students.filter(pk=account.student_id)
    ids = [pk for pk, *phones in students.values_list('pk', 'parent_phone', 'parent2_phone')
           if account.phone in map(last9, phones)]
    return students.filter(pk__in=ids).order_by('id')


def _student_of(account, student_id):
    student = account_students(account).filter(pk=student_id).first()
    if student is None:
        raise ValidationError({'error': 'هذا الطالب غير مرتبط بحسابك.'})
    return student


def _can_see_fees(account):
    return account.kind == PortalAccount.KIND_GUARDIAN or account.school.portal_student_fees


def _require_fees(account):
    if not _can_see_fees(account):
        raise PermissionDenied('الرسوم تظهر في حساب ولي الأمر فقط.')


def _money(value):
    return f'{value:.2f}'


def _charges(enrollment, today):
    rows = []
    for c in enrollment.charges.prefetch_related('allocations').order_by('due_date', 'id'):
        paid = sum((a.amount for a in c.allocations.all()), 0)
        remaining = c.net_amount - paid
        rows.append({
            'id': c.pk, 'description': c.description, 'kind_display': c.get_kind_display(),
            'amount': _money(c.amount), 'discount': _money(c.discount), 'net': _money(c.net_amount),
            'paid': _money(paid), 'remaining': _money(remaining), 'due_date': c.due_date,
            'overdue': bool(c.due_date and c.due_date < today and remaining > 0),
        })
    return rows


def _current_enrollment(student):
    enrollments = student.enrollments.select_related('academic_year', 'grade_level', 'section')
    current = AcademicYear.get_current()
    return (enrollments.filter(academic_year=current).first() if current else None) or \
        enrollments.order_by('-academic_year__start_date').first()


def _student_summary(student, today, fees=True):
    e = _current_enrollment(student)
    data = {'id': student.pk, 'name': student.name, 'student_code': student.student_code,
            'enrollment': None, 'certificate': certificates.candidate_of(e) if e else None,
            'attendance': attendance.summary_of(e) if e else None,
            'timetable': bool(e and student.school.portal_timetable and timetable.lessons_for(e).exists())}
    if e is not None and not fees:
        data['enrollment'] = {'id': e.pk, 'year': e.academic_year.name, 'grade': e.class_name,
                              'status_display': e.get_status_display()}
    elif e is not None:
        totals = e.totals()
        rows = _charges(e, today)
        overdue = sum((float(r['remaining']) for r in rows if r['overdue']), 0.0)
        # What to pay next and by when: the earliest open instalment not yet
        # overdue (overdue ones are shown apart); undated charges come last.
        upcoming = sorted((r for r in rows if float(r['remaining']) > 0 and not r['overdue']),
                          key=lambda r: (r['due_date'] is None, r['due_date'] or today))
        next_due = upcoming[0] if upcoming else None
        latest_receipt_id = (Receipt.objects.filter(student=student, payment__enrollment=e,
                                                    payment__voided_at__isnull=True)
                             .order_by('-payment__paid_at', '-pk').values_list('pk', flat=True).first())
        data['enrollment'] = {
            'latest_receipt_id': latest_receipt_id,
            'id': e.pk, 'year': e.academic_year.name, 'grade': e.class_name,
            'status_display': e.get_status_display(),
            'total_charges': _money(totals['total_charges']), 'total_paid': _money(totals['total_paid']),
            'remaining': _money(totals['remaining']), 'overdue': f'{overdue:.2f}',
            'next_due': {'description': next_due['description'], 'amount': next_due['remaining'],
                         'date': next_due['due_date']} if next_due else None,
        }
    return data


def _school_info(school):
    page = SchoolPage.objects.filter(school=school).first()
    return {
        'name': school.name, 'slug': school.slug,
        'logo': page.logo.url if page and page.logo else None,
        'theme': page.theme if page else 'green',
        'phone': (page.phone if page and page.phone else school.phone) or '',
        'whatsapp': page.whatsapp if page else '',
        'address': (page.address if page and page.address else school.address) or '',
        'code_valid_days': CODE_LIFETIME.days,
    }


def me_payload(account):
    from .announcements import home_summary  # it builds on this module
    today = timezone.localdate()
    if account.kind == PortalAccount.KIND_GUARDIAN:
        name = ''
        first = account_students(account).first()
        if first is not None:
            name = guardians.holder(first, account.phone)[0]
    else:
        name = account.student.name
    return {
        'kind': account.kind, 'kind_display': account.get_kind_display(), 'name': name,
        'school': _school_info(account.school),
        'read_only': subscriptions.is_read_only(account.school),
        'can_see_fees': _can_see_fees(account),
        'unread_messages': Conversation.objects.filter(school=account.school, account=account,
                                                       unread_by_family=True).count(),
        'announcements': home_summary(account),
        'students': [_student_summary(s, today, _can_see_fees(account)) for s in account_students(account)],
    }


# ------------------------------------------------------------- public

class PortalSchoolsView(views.APIView):
    """Schools whose portal is open, for the "choose your school" page."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        return Response([_school_info(s) for s in School.objects.filter(is_active=True).order_by('name')
                         if subscriptions.portal_enabled(s)])


class PortalSchoolView(views.APIView):
    """The school's name and look for its sign-in page."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request, slug):
        school = get_object_or_404(School, slug=slug, is_active=True)
        return Response({**_school_info(school), 'enabled': subscriptions.portal_enabled(school)})


class PortalLoginThrottle(AnonRateThrottle):
    scope = 'portal_login'
    rate = '30/hour'


class PortalActivateThrottle(AnonRateThrottle):
    scope = 'portal_activate'
    rate = '15/hour'


def _find_account(data):
    """(school, account) for a sign-in or activation form; account may be None."""
    school = School.objects.filter(slug=data.get('school') or '', is_active=True).first()
    if school is None:
        raise ValidationError({'error': 'المدرسة غير موجودة.'})
    if not subscriptions.portal_enabled(school):
        raise ValidationError({'error': NOT_ENABLED})
    kind = data.get('kind')
    identifier = str(data.get('identifier') or '').strip()
    accounts = PortalAccount.objects.select_related('school', 'user', 'student').filter(school=school)
    if kind == PortalAccount.KIND_GUARDIAN:
        phone = last9(identifier)
        account = accounts.filter(kind=kind, phone=phone).first() if phone else None
    elif kind == PortalAccount.KIND_STUDENT:
        account = accounts.filter(kind=kind, student__student_code__iexact=identifier).first() \
            if identifier else None
    else:
        raise ValidationError({'kind': 'اختر: ولي أمر أو طالب.'})
    return school, account


def _fail(account, now):
    """Count a wrong password or code; lock the account after MAX_FAILED."""
    account.failed_attempts += 1
    if account.failed_attempts >= MAX_FAILED:
        account.failed_attempts = 0
        account.locked_until = now + LOCK_FOR
        _log(account, 'locked')
    account.save(update_fields=['failed_attempts', 'locked_until'])


class PortalLoginView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PortalLoginThrottle]

    def post(self, request):
        _, account = _find_account(request.data)
        password = request.data.get('password') or ''
        now = timezone.now()
        usable = (account is not None and account.is_active and account.activated_at is not None
                  and not (account.locked_until and account.locked_until > now))
        if not usable:
            check_password(password, _DUMMY_HASH)
            return Response({'error': LOGIN_FAILED}, status=status.HTTP_401_UNAUTHORIZED)
        if not account.user.check_password(password):
            _log(account, 'login_failed')
            _fail(account, now)
            return Response({'error': LOGIN_FAILED}, status=status.HTTP_401_UNAUTHORIZED)
        account.failed_attempts = 0
        account.locked_until = None
        account.last_login_at = now
        account.save(update_fields=['failed_attempts', 'locked_until', 'last_login_at'])
        _log(account, 'login')
        token = activate(account.school)
        try:
            return _sign_in(Response(me_payload(account)), account)
        finally:
            deactivate(token)


class PortalActivateView(views.APIView):
    """A code from the school plus a new password: first sign-in, or a reset."""
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PortalActivateThrottle]

    def post(self, request):
        _, account = _find_account(request.data)
        code = digits_only(request.data.get('code'))
        password = request.data.get('password') or ''
        now = timezone.now()
        valid = (
            account is not None and account.is_active and account.code_hash and code
            and account.code_expires_at and account.code_expires_at > now
            and not (account.locked_until and account.locked_until > now)
            and constant_time_compare(_code_hash(account, code), account.code_hash)
        )
        if not valid:
            if account is not None and account.code_hash:
                _fail(account, now)
            return Response({'error': ACTIVATE_FAILED}, status=status.HTTP_400_BAD_REQUEST)
        try:
            validate_password(password, account.user)
        except DjangoValidationError as exc:
            raise ValidationError({'password': list(exc.messages)})
        with transaction.atomic():
            account.user.set_password(password)
            account.user.is_active = True
            account.user.save()
            account.activated_at = account.activated_at or now
            account.code_hash = ''
            account.code_expires_at = None
            account.failed_attempts = 0
            account.locked_until = None
            account.token_version += 1  # sessions from before the reset end
            account.last_login_at = now
            account.save()
            account.push_subscriptions.all().delete()  # old devices stop getting notifications too
            _log(account, 'activated')
        token = activate(account.school)
        try:
            return _sign_in(Response(me_payload(account)), account)
        finally:
            deactivate(token)


class PortalRefreshView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        try:
            refresh = RefreshToken(request.COOKIES.get(REFRESH_COOKIE) or '')
        except Exception:
            return _sign_out(Response({'error': 'انتهت الجلسة.'}, status=status.HTTP_401_UNAUTHORIZED))
        account = _account_for_token(refresh)
        if account is None or not subscriptions.portal_enabled(account.school):
            return _sign_out(Response({'error': 'انتهت الجلسة.'}, status=status.HTTP_401_UNAUTHORIZED))
        access = refresh.access_token
        access.set_exp(lifetime=ACCESS_LIFETIME)
        response = Response({'message': 'ok'})
        _set_cookie(response, ACCESS_COOKIE, str(access), ACCESS_LIFETIME)
        return response


class PortalLogoutView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        return _sign_out(Response({'message': 'تم تسجيل الخروج.'}))


# ------------------------------------------------------------- signed in

class PortalLogoutAllView(PortalView):
    def post(self, request):
        account = request.portal_account
        account.token_version += 1
        account.save(update_fields=['token_version'])
        account.push_subscriptions.all().delete()
        _log(account, 'logout_all')
        return _sign_out(Response({'message': 'تم تسجيل الخروج من كل الأجهزة.'}))


class PortalMeView(PortalView):
    def get(self, request):
        return Response(me_payload(request.portal_account))


class PortalFeesView(PortalView):
    """A student's charges and receipts for one year (the current one by default)."""

    def get(self, request, student_id):
        _require_fees(request.portal_account)
        student = _student_of(request.portal_account, student_id)
        enrollments = list(student.enrollments.select_related('academic_year', 'grade_level', 'section')
                           .order_by('-academic_year__start_date'))
        if not enrollments:
            return Response({'student': {'id': student.pk, 'name': student.name}, 'enrollments': [],
                             'enrollment': None})
        wanted = request.query_params.get('enrollment')
        chosen = next((e for e in enrollments if str(e.pk) == wanted), None) or _current_enrollment(student)
        today = timezone.localdate()
        totals = chosen.totals()
        receipts = Receipt.objects.filter(payment__enrollment=chosen).select_related('payment')
        return Response({
            'student': {'id': student.pk, 'name': student.name, 'student_code': student.student_code},
            'enrollments': [{'id': e.pk, 'year': e.academic_year.name, 'grade': e.class_name,
                             'is_current': e.academic_year.is_current} for e in enrollments],
            'enrollment': {
                'id': chosen.pk, 'year': chosen.academic_year.name, 'grade': chosen.class_name,
                'status_display': chosen.get_status_display(),
                'totals': {'total_charges': _money(totals['total_charges']),
                           'total_paid': _money(totals['total_paid']),
                           'remaining': _money(totals['remaining'])},
                'charges': _charges(chosen, today),
                'receipts': [{
                    'id': r.pk, 'number': r.number, 'amount': _money(r.amount),
                    'method_display': r.payment.get_method_display(), 'paid_at': r.payment.paid_at,
                    'voided': r.payment.voided_at is not None,
                } for r in receipts],
                # Told apart from what is paid: the balance does not change until the school confirms.
                'pending_transfers': [{
                    'id': t.pk, 'amount': _money(t.amount), 'method_display': t.get_method_display(),
                    'reference': t.reference, 'sent_on': t.sent_on,
                } for t in chosen.pending_transfers.filter(decided_at__isnull=True)],
            },
        })


class PortalReceiptView(PortalView):
    def get(self, request, receipt_id):
        _require_fees(request.portal_account)
        receipt = get_object_or_404(
            Receipt.objects.select_related('student', 'payment__enrollment__academic_year',
                                           'payment__enrollment__grade_level'),
            pk=receipt_id, student__in=account_students(request.portal_account))
        payment = receipt.payment
        if payment.voided_at:
            allocations = [{'description': a['description'], 'amount': a['amount']}
                           for a in payment.voided_allocations]
        else:
            allocations = [{'description': a.charge.description, 'amount': _money(a.amount)}
                           for a in payment.allocations.select_related('charge')]
        return Response({
            'id': receipt.pk, 'number': receipt.number,
            'school': _school_info(request.portal_account.school),
            'student_name': receipt.student.name, 'student_code': receipt.student.student_code,
            'year': payment.enrollment.academic_year.name, 'grade': payment.enrollment.grade_level.name,
            'amount': _money(receipt.amount), 'method_display': payment.get_method_display(),
            'reference': payment.reference, 'paid_at': payment.paid_at, 'allocations': allocations,
            'total_paid': _money(receipt.total_paid), 'remaining_amount': _money(receipt.remaining_amount),
            'voided': payment.voided_at is not None, 'voided_at': payment.voided_at,
        })


class PortalResultsView(PortalView):
    """Published results for a year (the current one by default), as on the report card."""

    def get(self, request, student_id):
        account = request.portal_account
        student = _student_of(account, student_id)
        enrollments = list(student.enrollments.select_related('academic_year')
                           .order_by('-academic_year__start_date'))
        wanted = request.query_params.get('year')
        year = next((e.academic_year for e in enrollments if str(e.academic_year_id) == wanted), None)
        if year is None:
            current = _current_enrollment(student)
            year = current.academic_year if current else None
        data = report_card(student, year)
        if not account.school.portal_show_rank:
            for exam in data['exams']:
                for key in ('rank', 'class_size', 'section_rank', 'section_size'):
                    exam.pop(key, None)
        data['years'] = [{'id': e.academic_year_id, 'name': e.academic_year.name,
                          'is_current': e.academic_year.is_current} for e in enrollments]
        data['year_id'] = year.pk if year else None
        data['school'] = _school_info(account.school)
        return Response(data)


class PortalTimetableView(PortalView):
    """The week of the student's class, when the school shows it."""

    def get(self, request, student_id):
        account = request.portal_account
        student = _student_of(account, student_id)
        if not account.school.portal_timetable:
            raise PermissionDenied('لا تعرض المدرسة جدول الحصص في البوابة.')
        e = _current_enrollment(student)
        return Response({
            'name': student.name, 'grade': e.class_name if e else '', 'days': timetable.week()['days'],
            # Without a full name there is only the sign-in name, which is the teacher's own.
            'lessons': [{'day': l.day, 'period': l.period, 'subject': l.subject.name,
                         'teacher': l.teacher.get_full_name() if l.teacher else ''}
                        for l in (timetable.lessons_for(e) if e else [])]})


class PortalSettingsView(views.APIView):
    """The school's portal choices; GET for admin and registrar, PATCH for admin."""
    permission_classes = [RolePermission]
    role_map = {'get': (ADMIN, REGISTRAR), 'patch': (ADMIN,)}
    school_wide = True
    FIELDS = ('portal_student_fees', 'portal_show_rank', 'portal_timetable', 'portal_messages', 'portal_notify_email')
    TEXT_FIELDS = {'portal_messages_notice': 300}

    def _payload(self, school):
        return {
            **{f: getattr(school, f) for f in (*self.FIELDS, *self.TEXT_FIELDS)},
            'enabled': subscriptions.portal_enabled(school),
            'slug': school.slug,
            'accounts': PortalAccount.objects.filter(activated_at__isnull=False).count(),
        }

    def get(self, request):
        return Response(self._payload(request.school))

    def patch(self, request):
        school = request.school
        changed = [f for f in self.FIELDS if f in request.data]
        for f in changed:
            setattr(school, f, as_bool(request.data[f]))
        for f, limit in self.TEXT_FIELDS.items():
            if f in request.data:
                setattr(school, f, str(request.data[f] or '').strip()[:limit])
                changed.append(f)
        if changed:
            school.save(update_fields=changed)
        return Response(self._payload(school))


# ------------------------------------------------------------- school side

def _account_summary(account):
    if account is None:
        return None
    now = timezone.now()
    return {
        'id': account.pk, 'is_active': account.is_active, 'activated': account.activated_at is not None,
        'activated_at': account.activated_at, 'last_login_at': account.last_login_at,
        'code_pending': bool(account.code_hash and account.code_expires_at and account.code_expires_at > now),
        'code_expires_at': account.code_expires_at,
        'locked': bool(account.locked_until and account.locked_until > now),
    }


def _new_username(school, kind, key):
    base = f'portal-{school.pk}-{kind[0]}-{key}'
    username = base
    while User.objects.filter(username=username).exists():
        username = f'{base}-{secrets.token_hex(2)}'
    return username


class StudentPortalView(views.APIView):
    """
    The portal accounts that can see a student: its guardian (by parent
    phone), the second guardian ("second", by parent2_phone) and the
    student's own. A guardian's account is one per phone, whichever of the
    two they are for each child. POST {kind, action}: action "code" issues
    a one-time activation code (shown once), "disable"/"enable" stop or
    restore the account.
    """
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, REGISTRAR)}

    def _accounts(self, student):
        def of(number):
            phone = last9(number)
            return PortalAccount.objects.filter(kind='guardian', phone=phone).first() if phone else None

        return {'guardian': of(student.parent_phone), 'second': of(student.parent2_phone),
                'student': PortalAccount.objects.filter(kind='student', student=student).first()}

    def _payload(self, request, student):
        accounts = self._accounts(student)
        slot = {a.pk: name for name, a in accounts.items() if a}
        events = PortalEvent.objects.filter(account__in=slot).select_related('account', 'staff')[:15]
        return {
            'enabled': subscriptions.portal_enabled(request.school),
            'school_slug': request.school.slug,
            'parent_phone': student.parent_phone,
            'parent_phone_valid': bool(last9(student.parent_phone)),
            'parent2_name': student.parent2_name,
            'parent2_phone': student.parent2_phone,
            'student_code': student.student_code,
            **{name: _account_summary(account) for name, account in accounts.items()},
            'events': [{
                'kind': slot[e.account_id], 'action': e.action, 'action_display': e.get_action_display(),
                'staff': (e.staff.get_full_name() or e.staff.username) if e.staff else '',
                'created_at': e.created_at,
            } for e in events],
        }

    def get(self, request, student_id):
        student = get_object_or_404(Student, pk=student_id)
        return Response(self._payload(request, student))

    def post(self, request, student_id):
        student = get_object_or_404(Student, pk=student_id)
        slot = request.data.get('kind')
        action = request.data.get('action')
        if slot not in ('guardian', 'second', 'student'):
            raise ValidationError({'kind': 'اختر: ولي أمر أو طالب.'})
        account = self._accounts(student)[slot]
        kind = PortalAccount.KIND_STUDENT if slot == 'student' else PortalAccount.KIND_GUARDIAN
        number = student.parent2_phone if slot == 'second' else student.parent_phone

        if action in ('disable', 'enable'):
            if account is None:
                raise ValidationError({'error': 'لا يوجد حساب بعد.'})
            account.is_active = action == 'enable'
            if not account.is_active:
                account.token_version += 1
                account.push_subscriptions.all().delete()
            account.save(update_fields=['is_active', 'token_version'])
            _log(account, 'enabled' if account.is_active else 'disabled', request.user)
            return Response(self._payload(request, student))

        if action != 'code':
            raise ValidationError({'action': 'إجراء غير معروف.'})
        if not subscriptions.portal_enabled(request.school):
            raise ValidationError({'error': 'بوابة أولياء الأمور غير مفعّلة في باقة مدرستك. '
                                            'تواصل مع إدارة المنصة لتفعيلها.'})
        if account is not None and not account.is_active:
            # A code used to switch a disabled account back on as a side
            # effect; the school disabled it on purpose, so it is enabled only
            # by «تفعيل».
            raise ValidationError({'error': 'هذا الحساب معطّل. فعّله أولاً، ثم أصدر الرمز.'})
        with transaction.atomic():
            if account is None:
                if kind == PortalAccount.KIND_GUARDIAN:
                    phone = last9(number)
                    if not phone:
                        raise ValidationError({'error': 'رقم هاتف ولي الأمر في ملف الطالب غير صالح. صحّحه أولاً.'})
                    key = phone
                else:
                    phone, key = '', str(student.pk)
                user = User(username=_new_username(request.school, kind, key))
                user.set_unusable_password()
                user.save()
                account = PortalAccount.objects.create(
                    school=request.school, kind=kind, user=user, phone=phone,
                    student=student if kind == PortalAccount.KIND_STUDENT else None,
                )
            code = f'{secrets.randbelow(10 ** 6):06d}'
            account.code_hash = _code_hash(account, code)
            account.code_expires_at = timezone.now() + CODE_LIFETIME
            account.failed_attempts = 0
            account.locked_until = None
            account.save()
            _log(account, 'code_issued', request.user)
        return Response({
            **self._payload(request, student),
            'code': code,  # shown once; only its hash is stored
            'valid_days': CODE_LIFETIME.days,
            'code_kind': slot,
            'identifier': number if kind == PortalAccount.KIND_GUARDIAN else student.student_code,
        }, status=status.HTTP_201_CREATED)
