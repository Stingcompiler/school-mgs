"""
API Views for School Management System.
"""

import datetime
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.utils.crypto import salted_hmac
from django.db.models import (
    Count, DecimalField, ExpressionWrapper, F, OuterRef, Prefetch, Q, Subquery, Sum, Value,
)
from django.db.models.functions import Coalesce
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from rest_framework import mixins, status, views, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken

from .arabic import digits_only, latin_digits, student_search
from . import changes, exports, families, joining, password_reset, services, student_identity, student_import, subscriptions, transfers
from .models import (
    AcademicYear, Charge, ContactMessage, Enrollment, Exam, Expense, FeePlan, GradeLevel, Payment,
    PaymentAllocation, Receipt, Result, Score, Stage, Student, SubjectResult, TeacherAssignment,
)
from .tenancy import current_school
from .permissions import ACADEMIC, ADMIN, ALL_ROLES, FINANCE, REGISTRAR, STAGE_MANAGER, TEACHER, RolePermission, activate_request_school, effective_role, get_role, is_platform_admin
from . import login_guard
from .exams import taught_by
from .operator_auth import otp_ticket, two_factor_enabled
from .serializers import (
    AcademicYearSerializer, ChargeSerializer, CloseEnrollmentSerializer,
    ContactMessageSerializer, EnrollmentDetailSerializer, EnrollmentSerializer,
    FeePlanSerializer, GradeLevelSerializer, NewEnrollmentSerializer, PaymentCreateSerializer, StageSerializer,
    PaymentSerializer, ReceiptSerializer, ResultSerializer, StaffUserSerializer,
    StudentDetailSerializer, StudentListSerializer, StudentWriteSerializer, UserSerializer,
)

User = get_user_model()


MONEY = DecimalField(max_digits=14, decimal_places=2)


def _set_auth_cookie(response, key, value, lifetime):
    response.set_cookie(
        key=key,
        value=value,
        httponly=True,
        secure=settings.SIMPLE_JWT.get('AUTH_COOKIE_SECURE', False),
        samesite=settings.SIMPLE_JWT.get('AUTH_COOKIE_SAMESITE', 'Lax'),
        max_age=lifetime.total_seconds(),
    )


# ------------------------------------------------------------------ auth

def _login_username(identifier):
    """
    The username to sign in with: the identifier itself, or, when it looks
    like an email that belongs to exactly one account, that account's
    username. Emails are not unique, so a shared one only works as a
    username would.
    """
    if '@' in identifier and not User.objects.filter(username=identifier).exists():
        matches = list(User.objects.filter(email__iexact=identifier).values_list('username', flat=True)[:2])
        if len(matches) == 1:
            return matches[0]
    return identifier


class LoginView(views.APIView):
    """Sign in with a username or an email; sets JWT tokens in HttpOnly cookies."""
    permission_classes = [AllowAny]

    def post(self, request):
        identifier = str(request.data.get('username') or '').strip()
        password = request.data.get('password')

        if not identifier or not password:
            return Response(
                {'error': 'أدخل اسم المستخدم أو البريد الإلكتروني وكلمة المرور.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        ip = login_guard.client_ip(request)
        if login_guard.blocked(identifier, ip):
            return Response({'error': login_guard.BLOCKED_MESSAGE}, status=status.HTTP_429_TOO_MANY_REQUESTS)

        user = authenticate(username=_login_username(identifier), password=password)

        if user is None:
            login_guard.record_failure(identifier, ip)
            return Response({'error': 'اسم المستخدم أو البريد الإلكتروني أو كلمة المرور غير صحيحة.'},
                            status=status.HTTP_401_UNAUTHORIZED)
        login_guard.clear(identifier, ip)

        if get_role(user) is None:
            return Response(
                {'error': 'هذا الحساب لا يملك صلاحية الدخول إلى لوحة الإدارة.'},
                status=status.HTTP_403_FORBIDDEN
            )

        if two_factor_enabled(user):
            # Password right; the app code comes next (support.LoginOtpView).
            return Response({'otp_required': True, 'ticket': otp_ticket(user)})
        return signed_in_response(request, user, mfa=False)


def password_mark(user):
    """
    A short keyed fingerprint of the account's password hash, carried in the
    refresh token. Changing the password changes it, so every session made
    with the old password stops at its next refresh (at most an hour later).
    """
    return salted_hmac('staff-session-password', user.password).hexdigest()[:16]


def _set_session_cookies(response, user, mfa):
    refresh = RefreshToken.for_user(user)
    refresh['mfa'] = bool(mfa)
    refresh['pw'] = password_mark(user)
    _set_auth_cookie(response, settings.ACCESS_TOKEN_COOKIE, str(refresh.access_token),
                     settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME'])
    _set_auth_cookie(response, settings.REFRESH_TOKEN_COOKIE, str(refresh),
                     settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'])


def signed_in_response(request, user, mfa):
    """Set the sign-in cookies. `mfa` marks a two-step sign-in, which the operator needs."""
    user.last_login = timezone.now()
    user.save(update_fields=['last_login'])
    data = UserSerializer(user, context={'request': request, 'mfa': bool(mfa)}).data
    response = Response({'message': 'Login successful', 'user': data})
    _set_session_cookies(response, user, mfa)
    return response


class LogoutView(views.APIView):
    """Logout view that clears JWT cookies."""
    permission_classes = [AllowAny]

    def post(self, request):
        response = Response({'message': 'Logged out successfully'})
        response.delete_cookie(settings.ACCESS_TOKEN_COOKIE)
        response.delete_cookie(settings.REFRESH_TOKEN_COOKIE)
        return response


class MeAllowed(RolePermission):
    """Any dashboard user; a platform admin even before any school exists."""

    def has_permission(self, request, view):
        if get_role(request.user) is None:
            return False
        activate_request_school(request)
        return True


class MeView(views.APIView):
    """Current signed-in user, including their role and school."""
    permission_classes = [MeAllowed]

    def get(self, request):
        return Response(UserSerializer(request.user, context={'request': request}).data)


class PasswordResetThrottle(AnonRateThrottle):
    scope = 'password_reset'
    rate = '10/hour'


class PasswordResetRequestView(views.APIView):
    """Email a reset link. Same answer whether or not an account matched."""
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetThrottle]

    def post(self, request):
        password_reset.request_reset(request, request.data.get('identifier'))
        return Response({'message': 'إذا كان هناك حساب مرتبط بهذه البيانات وله بريد إلكتروني، '
                                    'فستصله رسالة فيها رابط الاستعادة خلال دقائق.'})


class PasswordResetConfirmThrottle(AnonRateThrottle):
    scope = 'password_reset_confirm'
    rate = '30/hour'


class PasswordResetConfirmView(views.APIView):
    """Without a password: checks the link. With one: sets it."""
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetConfirmThrottle]

    def post(self, request):
        uid, token, password = request.data.get('uid'), request.data.get('token'), request.data.get('password')
        if not password:
            user = password_reset.check(uid, token)
            return Response({'valid': True, 'username': user.username})
        password_reset.confirm(uid, token, password)
        return Response({'message': 'تم تغيير كلمة المرور. يمكنك تسجيل الدخول الآن.'})


class RefreshTokenView(views.APIView):
    """Refresh access token using refresh token from cookie."""
    permission_classes = [AllowAny]

    def post(self, request):
        refresh_token = request.COOKIES.get(settings.REFRESH_TOKEN_COOKIE)

        if not refresh_token:
            return Response({'error': 'Refresh token not found'}, status=status.HTTP_401_UNAUTHORIZED)

        try:
            refresh = RefreshToken(refresh_token)
            # A refresh token lives for days: re-check that the account is
            # still allowed in, so disabling a user actually ends the session.
            user = User.objects.filter(
                id=refresh.get(settings.SIMPLE_JWT.get('USER_ID_CLAIM', 'user_id'))
            ).first()
            if get_role(user) is None:
                raise ValueError('account no longer allowed')
            # Tokens issued before this check existed carry no mark; they run
            # out within the refresh lifetime (7 days).
            if 'pw' in refresh and refresh['pw'] != password_mark(user):
                raise ValueError('password changed since sign-in')
            response = Response({'message': 'Token refreshed'})
            _set_auth_cookie(response, settings.ACCESS_TOKEN_COOKIE, str(refresh.access_token),
                             settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME'])
            return response
        except Exception:
            return Response({'error': 'Invalid refresh token'}, status=status.HTTP_401_UNAUTHORIZED)


# ---------------------------------------------------------------- helpers

class OptionalPagination(PageNumberPagination):
    """
    Paginates only when the client asks for a page (?page=N&limit=M), so
    callers that expect the full list as a plain array keep working.
    """
    page_size = 10
    page_size_query_param = 'limit'
    max_page_size = 100

    def paginate_queryset(self, queryset, request, view=None):
        if self.page_query_param not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)


def resolve_year(request, param='year'):
    """
    The academic year a request is about: ?year=<id>, ?year=all (None), or
    the current year by default.
    Returns (year, explicit_all).
    """
    value = request.query_params.get(param)
    if value == 'all':
        return None, True
    if value:
        try:
            return AcademicYear.objects.get(pk=value), False
        except (AcademicYear.DoesNotExist, ValueError):
            raise ValidationError({param: 'عام دراسي غير موجود.'})
    return AcademicYear.get_current(), False


# ---------------------------------------------------------------- settings

class AcademicYearViewSet(viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, 'retrieve': ALL_ROLES, '*': (ADMIN,)}
    owner_only = 'writes'
    serializer_class = AcademicYearSerializer

    def get_queryset(self):
        return AcademicYear.objects.all()

    def perform_create(self, serializer):
        year = serializer.save()
        if not AcademicYear.objects.filter(is_current=True).exists():
            services.set_current_year(year)

    def destroy(self, request, *args, **kwargs):
        year = self.get_object()
        if year.enrollments.exists() or year.fee_plans.exists():
            return Response(
                {'error': 'لا يمكن حذف عام دراسي له قيود طلاب أو خطط رسوم.'},
                status=status.HTTP_409_CONFLICT
            )
        if year.is_current:
            return Response({'error': 'لا يمكن حذف العام الحالي.'}, status=status.HTTP_409_CONFLICT)
        year.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['post'])
    def set_current(self, request, pk=None):
        year = services.set_current_year(self.get_object())
        return Response(AcademicYearSerializer(year).data)

    @action(detail=True, methods=['post'])
    def promote_all(self, request, pk=None):
        """Move every still-active student of this year to `to_year`."""
        from_year = self.get_object()
        try:
            to_year = AcademicYear.objects.get(pk=request.data.get('to_year'))
        except (AcademicYear.DoesNotExist, ValueError, TypeError):
            raise ValidationError({'to_year': 'اختر العام الدراسي الجديد.'})
        students = Enrollment.objects.filter(
            academic_year=from_year, status=Enrollment.STATUS_ACTIVE).values_list('student', flat=True)
        with changes.recorded('promote', request.user, students):
            counts = services.promote_all(from_year, to_year, request.user, self._decisions(request))
        return Response(counts)

    @staticmethod
    def _decisions(request):
        """The school's choice for students who failed: {enrollment id: promoted or repeated}."""
        raw = request.data.get('decisions') or {}
        allowed = (Enrollment.STATUS_PROMOTED, Enrollment.STATUS_REPEATED)
        try:
            decisions = {int(pk): decision for pk, decision in raw.items()}
        except (AttributeError, TypeError, ValueError):
            raise ValidationError({'decisions': 'قرارات غير صالحة.'})
        if any(decision not in allowed for decision in decisions.values()):
            raise ValidationError({'decisions': 'القرار إما «ينتقل» أو «معيد».'})
        return decisions

    @action(detail=True)
    def promotion_review(self, request, pk=None):
        """Before moving everyone: who failed the final exam, and how many have no final result."""
        return Response(services.promotion_review(self.get_object()))


class StageViewSet(viewsets.ModelViewSet):
    """The school's stages; its owner adds, renames, orders and turns them on or off."""
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, 'retrieve': ALL_ROLES, '*': (ADMIN,)}
    owner_only = 'writes'
    serializer_class = StageSerializer

    def get_queryset(self):
        qs = Stage.objects.all()
        if self.request.query_params.get('active') == 'true':
            qs = qs.filter(is_active=True)
        return qs

    def destroy(self, request, *args, **kwargs):
        stage = self.get_object()
        if stage.grades.exists():
            return Response({'error': 'المرحلة فيها صفوف. احذف صفوفها أو أوقف المرحلة بدلاً من حذفها.'},
                            status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)


class GradeLevelViewSet(viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, 'retrieve': ALL_ROLES, '*': (ADMIN,)}
    owner_only = 'writes'
    serializer_class = GradeLevelSerializer

    def get_queryset(self):
        qs = GradeLevel.objects.prefetch_related('sections')
        if self.request.query_params.get('active') == 'true':
            qs = qs.filter(is_active=True)
        return qs

    def destroy(self, request, *args, **kwargs):
        grade = self.get_object()
        if grade.enrollments.exists() or grade.fee_plans.exists():
            return Response(
                {'error': 'لا يمكن حذف صف مستخدم؛ يمكنك إلغاء تفعيله بدلاً من ذلك.'},
                status=status.HTTP_409_CONFLICT
            )
        grade.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class FeePlanViewSet(viewsets.ModelViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, 'retrieve': ALL_ROLES, '*': (ADMIN,)}
    serializer_class = FeePlanSerializer

    def get_queryset(self):
        qs = FeePlan.objects.select_related('academic_year', 'grade_level').prefetch_related('items')
        year = self.request.query_params.get('year')
        if year:
            qs = qs.filter(academic_year_id=year)
        return qs

    def perform_create(self, serializer):
        with changes.plan_recorded(self.request.user) as made:
            made.append(serializer.save().pk)

    def perform_update(self, serializer):
        with changes.plan_recorded(self.request.user, serializer.instance.pk):
            serializer.save()

    def perform_destroy(self, instance):
        with changes.plan_recorded(self.request.user, instance.pk):
            instance.delete()

    @action(detail=True, methods=['post'])
    def apply(self, request, pk=None):
        """
        Issue this plan's charges to students of its year and grade who
        have no charges yet. Existing charges are never changed.
        """
        plan = self.get_object()
        enrollments = Enrollment.objects.filter(
            academic_year=plan.academic_year, grade_level=plan.grade_level, charges__isnull=True,
        ).exclude(status__in=[Enrollment.STATUS_WITHDRAWN, Enrollment.STATUS_TRANSFERRED])
        count = 0
        with changes.recorded('plan_apply', request.user, enrollments.values_list('student', flat=True)):
            for enrollment in enrollments:
                services.generate_charges(enrollment, request.user)
                count += 1
        return Response({'enrollments_updated': count})


class StaffUserViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.RetrieveModelMixin,
                       mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Staff accounts. Accounts are deactivated, never deleted."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, STAGE_MANAGER)}
    serializer_class = StaffUserSerializer

    def get_queryset(self):
        # Staff of the current school only; platform admins are not listed.
        qs = User.objects.filter(
            staff_profile__school=current_school(),
        ).select_related('staff_profile__created_by').prefetch_related('staff_profile__stages').order_by('username')
        if get_role(self.request.user) == STAGE_MANAGER:
            # Teachers serve every stage: a stage manager sees them all,
            # and changes only the accounts they created.
            qs = qs.filter(staff_profile__role=TEACHER)
            if self.action not in ('list', 'retrieve'):
                qs = qs.filter(staff_profile__created_by=self.request.user)
        return qs

    def perform_create(self, serializer):
        subscriptions.check_limit(current_school(), 'staff')
        serializer.save()

    def perform_update(self, serializer):
        # Re-activating an account counts against the limit too.
        if serializer.validated_data.get('is_active') and not serializer.instance.is_active:
            subscriptions.check_limit(current_school(), 'staff')
        serializer.save()

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        # A new password ends the account's other sessions (password_mark);
        # someone changing their own keeps this one.
        if request.data.get('password') and str(kwargs.get('pk')) == str(request.user.pk):
            request.user.refresh_from_db()
            _set_session_cookies(response, request.user, getattr(request.auth, 'get', lambda *_: False)('mfa', False))
        return response


# ---------------------------------------------------------------- students

# Everyone but teachers, who only use the exams screens.
OFFICE_ROLES = (ADMIN, REGISTRAR, FINANCE, ACADEMIC)


class StudentViewSet(viewsets.ModelViewSet):
    """
    Students. The list is filtered to one academic year (current by
    default, ?year=<id> or ?year=all) and shows the totals of that year.
    """
    permission_classes = [RolePermission]
    role_map = {
        'list': OFFICE_ROLES, 'retrieve': OFFICE_ROLES,
        'create': (ADMIN, REGISTRAR), 'update': (ADMIN, REGISTRAR),
        'partial_update': (ADMIN, REGISTRAR), 'destroy': (ADMIN,), 'family': OFFICE_ROLES,
        'missing_data': (ADMIN, REGISTRAR), 'export': OFFICE_ROLES,
        'import_template': (ADMIN, REGISTRAR), 'import_file': (ADMIN, REGISTRAR), 'next_code': (ADMIN, REGISTRAR),
    }
    pagination_class = OptionalPagination

    @action(detail=False)
    def import_template(self, request):
        """The empty Excel file for adding many students at once."""
        return exports.import_template(GradeLevel.objects.filter(is_active=True))

    @action(detail=False, methods=['post'], parser_classes=[MultiPartParser])
    def import_file(self, request):
        """Check a filled file, or with `save` add its students (all of them, or none if a row is wrong)."""
        run = student_import.save if request.data.get('save') == 'true' else student_import.check
        return Response(run(request.FILES.get('file'), current_school(), request))

    @action(detail=False)
    def next_code(self, request):
        """The code to suggest for the next student."""
        return Response({'code': student_import.next_code(current_school())})

    @action(detail=False)
    def export(self, request):
        """The filtered list as an Excel file; money and document numbers only for who sees them."""
        rows = self.get_queryset()
        return exports.students(rows, self._year, request.user, effective_role(request.user) in STUDENT_MONEY_ROLES)

    @action(detail=False)
    def missing_data(self, request):
        """This year's students who still lack what the certificate exams ask for."""
        return Response(student_identity.missing_data(AcademicYear.get_current()))

    @action(detail=True)
    def family(self, request, pk=None):
        """
        Brothers and sisters: students of this school with the same parent
        phone (last 9 digits), within what this account may see, with what
        each owes this year.
        """
        student = self.get_object()
        year = AcademicYear.get_current()
        rows = []
        for s in families.members(student):
            e = (Enrollment.objects.filter(student=s, academic_year=year).select_related('grade_level', 'section').first()
                 if year else None)
            rows.append({
                'id': s.pk, 'name': s.name, 'student_code': s.student_code, 'is_self': s.pk == student.pk,
                'grade': e.class_name if e else None,
                'enrollment_id': e.pk if e else None,
                'remaining': e.totals()['remaining'] if e else Decimal('0'),
            })
        return Response({
            'parent_name': student.parent_name, 'parent_phone': student.parent_phone,
            'year': year.name if year else None, 'members': rows,
            'total_remaining': sum((r['remaining'] for r in rows), Decimal('0')),
        })

    def get_serializer_class(self):
        if self.action == 'retrieve':
            return StudentDetailSerializer
        if self.action in ['create', 'update', 'partial_update']:
            return StudentWriteSerializer
        return StudentListSerializer

    def perform_create(self, serializer):
        subscriptions.check_limit(current_school(), 'students')
        with changes.recorded('create', self.request.user) as added:
            added.append(serializer.save().pk)

    def perform_update(self, serializer):
        with changes.recorded('edit', self.request.user, [serializer.instance.pk]):
            serializer.save()

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.action == 'list':
            context['year'] = getattr(self, '_year', None)
        return context

    def get_queryset(self):
        queryset = Student.objects.select_related('result').prefetch_related(
            'result__subjects',
            Prefetch('enrollments', queryset=Enrollment.objects.select_related('academic_year', 'grade_level', 'section')),
        )
        if self.action not in ('list', 'export'):
            return queryset

        params = self.request.query_params
        year, _ = resolve_year(self.request)
        self._year = year

        enrollment_filter = Q()
        if year is not None:
            enrollment_filter &= Q(enrollments__academic_year=year)
        if params.get('grade'):
            enrollment_filter &= Q(enrollments__grade_level_id=params['grade'])
        if params.get('section') == 'none':
            enrollment_filter &= Q(enrollments__section__isnull=True)
        elif params.get('section'):
            enrollment_filter &= Q(enrollments__section_id=params['section'])
        if params.get('specialization'):
            enrollment_filter &= Q(enrollments__specialization=params['specialization'])
        if params.get('status'):
            enrollment_filter &= Q(enrollments__status=params['status'])
        if enrollment_filter:
            queryset = queryset.filter(enrollment_filter).distinct()

        search = (params.get('search') or '').strip()
        if search:
            queryset = queryset.filter(student_search(search))

        if year is not None and self.action == 'list':
            # Totals of the listed year in three subqueries instead of
            # several queries per row.
            net = Charge.objects.filter(
                enrollment__student=OuterRef('pk'), enrollment__academic_year=year
            ).values('enrollment__student').annotate(
                s=Sum(ExpressionWrapper(F('amount') - F('discount'), output_field=MONEY))
            ).values('s')
            paid = Payment.objects.filter(
                enrollment__student=OuterRef('pk'), enrollment__academic_year=year, voided_at__isnull=True,
            ).values('enrollment__student').annotate(s=Sum('amount')).values('s')
            allocated = PaymentAllocation.objects.filter(
                charge__enrollment__student=OuterRef('pk'), charge__enrollment__academic_year=year
            ).values('charge__enrollment__student').annotate(s=Sum('amount')).values('s')
            queryset = queryset.annotate(
                year_net=Coalesce(Subquery(net, output_field=MONEY), Value(Decimal('0')), output_field=MONEY),
                year_paid=Coalesce(Subquery(paid, output_field=MONEY), Value(Decimal('0')), output_field=MONEY),
                year_allocated=Coalesce(Subquery(allocated, output_field=MONEY), Value(Decimal('0')), output_field=MONEY),
            )
        return queryset.order_by('-created_at')

    def destroy(self, request, *args, **kwargs):
        """
        Only a student registered by mistake (no payments, no subject
        scores) can be deleted, together with their empty enrollments.
        """
        student = self.get_object()
        has_history = (
            Payment.objects.filter(enrollment__student=student).exists()
            or student.receipts.exists()
            or SubjectResult.objects.filter(result__student=student).exists()
            or Score.objects.filter(enrollment__student=student).exists()
        )
        if has_history:
            return Response(
                {'error': 'لا يمكن حذف طالب له مدفوعات أو تحويلات أو درجات أو تسجيل لامتحان الشهادة أو شهادة صادرة.'},
                status=status.HTTP_409_CONFLICT
            )
        try:
            with changes.recorded('delete', request.user, [student.pk]):
                Charge.objects.filter(enrollment__student=student).delete()
                student.enrollments.all().delete()
                Result.objects.filter(student=student).delete()
                student.delete()
        except ProtectedError:
            return Response(
                {'error': 'لا يمكن حذف طالب له مدفوعات أو تحويلات أو درجات أو تسجيل لامتحان الشهادة أو شهادة صادرة.'},
                status=status.HTTP_409_CONFLICT
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


# The roles that see a student's fees and balances (StudentDetailSerializer.MONEY_ROLES).
STUDENT_MONEY_ROLES = (ADMIN, REGISTRAR, FINANCE)


class EnrollmentViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    role_map = {
        # Enrollments carry fee totals: only the people who handle a student's money.
        'list': STUDENT_MONEY_ROLES, 'retrieve': STUDENT_MONEY_ROLES,
        'create': (ADMIN, REGISTRAR), 'close': (ADMIN, REGISTRAR), 'discount': (ADMIN,),
        'joining': (ADMIN,),
    }

    def get_serializer_class(self):
        return EnrollmentDetailSerializer if self.action == 'retrieve' else EnrollmentSerializer

    @action(detail=True, methods=['post'])
    def discount(self, request, pk=None):
        """A percentage off every tuition charge of this year (sibling, staff child, grant)."""
        enrollment = self.get_object()
        try:
            percent = Decimal(latin_digits(str(request.data.get('percent', ''))).strip())
        except Exception:
            raise ValidationError({'percent': 'أدخل نسبة الخصم بالأرقام.'})
        with changes.recorded('discount', request.user, [enrollment.student_id]):
            result = services.discount_tuition(enrollment, percent, str(request.data.get('reason', '')), request.user)
        return Response({**result, 'enrollment': EnrollmentDetailSerializer(Enrollment.objects.get(pk=enrollment.pk)).data})

    @action(detail=True, methods=['post'])
    def joining(self, request, pk=None):
        """When a student joined late, and the months of tuition they pay for: {joined_on, months?, preview?}."""
        enrollment = self.get_object()
        data = joining.JoiningInput(data=request.data)
        data.is_valid(raise_exception=True)
        d = data.validated_data
        with changes.recorded('joining', request.user, [enrollment.student_id]):
            return Response(joining.change(enrollment, d['joined_on'], d.get('months', joining.AUTO), d['preview']))

    def get_queryset(self):
        qs = Enrollment.objects.select_related('academic_year', 'grade_level', 'section', 'student')
        student = self.request.query_params.get('student')
        if student:
            qs = qs.filter(student_id=student)
        return qs

    def create(self, request):
        serializer = NewEnrollmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        if d['academic_year'].is_current:
            subscriptions.check_limit(current_school(), 'students')
        with changes.recorded('enroll', request.user, [d['student'].pk]):
            enrollment = services.enroll(
                d['student'], d['academic_year'], d['grade_level'], d.get('specialization'), request.user,
                joined_on=d.get('joined_on'),
            )
        return Response(EnrollmentDetailSerializer(enrollment).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def close(self, request, pk=None):
        """End-of-year decision: promote, repeat, graduate, transfer or withdraw."""
        enrollment = self.get_object()
        serializer = CloseEnrollmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        with changes.recorded('close', request.user, [enrollment.student_id]):
            new = services.close_enrollment(
                enrollment, d['decision'], next_year=d.get('next_year'),
                grade_level=d.get('grade_level'), specialization=d.get('specialization'),
                notes=d.get('notes', ''), user=request.user,
            )
        return Response({
            'closed': EnrollmentSerializer(Enrollment.objects.get(pk=enrollment.pk)).data,
            'new_enrollment': EnrollmentSerializer(new).data if new else None,
        })


# ----------------------------------------------------------------- money

class ChargeViewSet(viewsets.ModelViewSet):
    """
    Amounts owed per enrollment. Finance can add charges (books, transport,
    ...); only admins can change amounts, grant discounts or delete.
    """
    permission_classes = [RolePermission]
    role_map = {
        'list': (ADMIN, FINANCE, REGISTRAR), 'retrieve': (ADMIN, FINANCE, REGISTRAR),
        'create': (ADMIN, FINANCE), '*': (ADMIN,),
    }
    serializer_class = ChargeSerializer

    def get_queryset(self):
        qs = Charge.objects.select_related('enrollment').prefetch_related('allocations')
        enrollment = self.request.query_params.get('enrollment')
        if enrollment:
            qs = qs.filter(enrollment_id=enrollment)
        return qs

    def perform_create(self, serializer):
        if serializer.validated_data.get('discount') and effective_role(self.request.user) != ADMIN:
            raise ValidationError({'discount': 'منح الخصومات من صلاحية الإدارة فقط.'})
        with changes.recorded('charge_add', self.request.user, [serializer.validated_data['enrollment'].student_id]):
            serializer.save(created_by=self.request.user)

    def _recorded(self, act):
        return changes.recorded(act, self.request.user, [self.get_object().enrollment.student_id])

    def _lock_enrollment(self):
        # Payments lock the enrollment; take the same lock before comparing a
        # charge with what has been paid against it.
        Enrollment.objects.select_for_update().get(pk=self.get_object().enrollment_id)

    def perform_update(self, serializer):
        # An amount set by hand is no longer a share of the plan's.
        amount = serializer.validated_data.get('amount', serializer.instance.amount)
        serializer.save(**({'plan_amount': None} if amount != serializer.instance.amount else {}))

    def update(self, request, *args, **kwargs):
        with self._recorded('charge_edit'):
            self._lock_enrollment()
            response = super().update(request, *args, **kwargs)
            # A full exemption settles the first installment like a payment does.
            services.release_uniform_and_books(self.get_object().enrollment)
            return response

    def destroy(self, request, *args, **kwargs):
        with self._recorded('charge_delete'):
            self._lock_enrollment()
            charge = self.get_object()
            if charge.allocations.exists():
                return Response(
                    {'error': 'لا يمكن حذف مطالبة سُدد منها مبلغ.'}, status=status.HTTP_409_CONFLICT
                )
            charge.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)


class PaymentViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                     viewsets.GenericViewSet):
    """Payments are created and read, never edited or deleted."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, FINANCE)}
    serializer_class = PaymentSerializer
    pagination_class = OptionalPagination

    def get_queryset(self):
        qs = Payment.objects.select_related('enrollment__student', 'enrollment__academic_year', 'receipt')
        params = self.request.query_params
        if params.get('enrollment'):
            qs = qs.filter(enrollment_id=params['enrollment'])
        if params.get('student'):
            qs = qs.filter(enrollment__student_id=params['student'])
        return qs

    def get_permissions(self):
        # Voiding is the admin's decision; finance staff record and read.
        if self.action == 'void':
            self.role_map = {'*': (ADMIN,)}
        return super().get_permissions()

    @action(detail=True, methods=['post'])
    def void(self, request, pk=None):
        payment = services.void_payment(self.get_object(), request.user, request.data.get('reason'))
        return Response({
            'payment': PaymentSerializer(payment).data,
            'receipt': ReceiptSerializer(Receipt.objects.get(payment=payment)).data,
        })

    def create(self, request):
        serializer = PaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        payment, receipt, unlocked = services.record_payment(
            d['enrollment'], d['amount'], method=d['method'], reference=d.get('reference', ''),
            notes=d.get('notes', ''), charge=d.get('charge'), user=request.user,
            allow_reused_reference=d.get('allow_reused_reference', False),
            paid_on=d.get('paid_on'), attempt=d.get('attempt'), slip=d['slip'],
        )
        already_recorded = getattr(payment, 'already_recorded', False)
        return Response({
            'message': 'Payment recorded successfully',
            'payment': PaymentSerializer(payment).data,
            'receipt': ReceiptSerializer(receipt).data,
            'uniform_unlocked': unlocked,
            'books_unlocked': unlocked,
            'already_recorded': already_recorded,
        }, status=status.HTTP_200_OK if already_recorded else status.HTTP_201_CREATED)


class ReceiptViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, FINANCE)}
    serializer_class = ReceiptSerializer
    pagination_class = OptionalPagination

    def get_queryset(self):
        qs = Receipt.objects.select_related(
            'student', 'payment__enrollment__academic_year', 'payment__enrollment__grade_level',
            'payment__received_by', 'payment__voided_by',
        ).prefetch_related('payment__allocations__charge')
        params = self.request.query_params
        if params.get('student'):
            qs = qs.filter(student_id=params['student'])
        if params.get('year'):
            qs = qs.filter(payment__enrollment__academic_year_id=params['year'])
        # Closing the cash: a day (or range) by payment date in Khartoum time,
        # one method, or one receipt / transfer number / student.
        for key, lookup in (('from', 'payment__paid_at__date__gte'), ('to', 'payment__paid_at__date__lte')):
            if params.get(key):
                try:
                    qs = qs.filter(**{lookup: datetime.date.fromisoformat(params[key])})
                except ValueError:
                    raise ValidationError({key: 'تاريخ غير صالح.'})
        if params.get('method'):
            qs = qs.filter(payment__method=params['method'])
        q = (params.get('q') or '').strip()
        if q:
            match = Q(payment__reference__icontains=latin_digits(q)) | Q(payment__slip__iexact=latin_digits(q))
            digits = digits_only(q)
            if digits and digits == latin_digits(q).strip():
                # A number: the receipt number itself; phones only once it is long enough to mean one.
                # A phone number is longer than any receipt number and would
                # overflow the integer column.
                if len(digits) <= 9:
                    match |= Q(number=int(digits))
                if len(digits) >= 4:
                    match |= student_search(q, prefix='student__')
            else:
                match |= student_search(q, prefix='student__')
            qs = qs.filter(match)
        return qs.order_by('-payment__paid_at', '-pk')

    @action(detail=False)
    def summary(self, request):
        """Totals of the filtered receipts by payment method, voided ones apart."""
        return Response(self._summary())

    @action(detail=False)
    def export(self, request):
        """The filtered receipts and their totals as an Excel file."""
        params = request.query_params
        return exports.receipts(self.get_queryset(), self._summary(), (params.get('from'), params.get('to')))

    def _summary(self):
        qs = self.get_queryset()
        live = qs.filter(payment__voided_at__isnull=True)
        rows = {m: {'method': m, 'label': label, 'count': 0, 'amount': Decimal('0')} for m, label in Payment.METHODS}
        # order_by(): the list's ordering would otherwise split the groups per receipt.
        for row in live.order_by().values('payment__method').annotate(c=Count('id'), s=Sum('amount')):
            rows[row['payment__method']].update(count=row['c'], amount=row['s'] or Decimal('0'))
        return {
            'methods': [r for r in rows.values() if r['count']],
            'count': sum(r['count'] for r in rows.values()),
            'total': sum((r['amount'] for r in rows.values()), Decimal('0')),
            'exam': services.exam_part(Payment.objects.filter(receipt__in=live.order_by())),  # not income
            'voided': qs.filter(payment__voided_at__isnull=False).count(),
        }


class ArrearsReportView(views.APIView):
    """
    Enrollments of a year that still owe money, with the overdue part
    (charges whose due date has passed).
    """
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, FINANCE)}

    def get(self, request):
        return Response(self.report(request))

    def report(self, request):
        year, _ = resolve_year(request)
        if year is None:
            raise ValidationError({'year': 'اختر عاماً دراسياً.'})
        today = timezone.localdate()
        net = ExpressionWrapper(F('amount') - F('discount'), output_field=MONEY)
        charges = Charge.objects.filter(enrollment__academic_year=year)
        grade = request.query_params.get('grade')
        if grade:
            charges = charges.filter(enrollment__grade_level_id=grade)
        charges = charges.annotate(
            paid=Coalesce(Sum('allocations__amount'), Value(Decimal('0')), output_field=MONEY),
        ).annotate(owed=ExpressionWrapper(net - F('paid'), output_field=MONEY)).filter(owed__gt=0)

        rows = {}
        for c in charges.select_related('enrollment__student', 'enrollment__grade_level', 'enrollment__section'):
            e = c.enrollment
            row = rows.setdefault(e.pk, {
                'enrollment_id': e.pk,
                'student_id': e.student_id,
                'student_name': e.student.name,
                'student_code': e.student.student_code,
                'parent_phone': e.student.parent_phone,
                'parent2_name': e.student.parent2_name,
                'parent2_phone': e.student.parent2_phone,
                'grade_level_id': e.grade_level_id,
                'grade_level_name': e.grade_level.name,
                'class_name': e.class_name,
                'status_display': e.get_status_display(),
                'remaining': Decimal('0'),
                'overdue': Decimal('0'),
            })
            row['remaining'] += c.owed
            if c.due_date and c.due_date < today:
                row['overdue'] += c.owed

        # Money the family says it sent: worth checking before calling them.
        held = dict(transfers.waiting().filter(enrollment__in=rows).order_by().values_list('enrollment')
                    .annotate(s=Sum('amount')))
        for pk, row in rows.items():
            row['waiting'] = held.get(pk, Decimal('0'))

        data = sorted(rows.values(), key=lambda r: (-r['overdue'], -r['remaining']))
        totals = {
            'remaining': sum((r['remaining'] for r in data), Decimal('0')),
            'overdue': sum((r['overdue'] for r in data), Decimal('0')),
            'students': len(data),
        }
        return {'year': year.name, 'rows': data, 'totals': totals, 'families': _families(data)}


class ArrearsExportView(ArrearsReportView):
    """The same report as an Excel file."""

    def get(self, request):
        return exports.arrears(self.report(request))


def _families(rows):
    """
    Arrears rows grouped by the parent's phone (last 9 digits, as the portal
    does), so a father with three children is one call with one total.
    """
    groups = {}
    for r in rows:
        key = digits_only(r['parent_phone'])[-9:]
        family = groups.setdefault(key if len(key) == 9 else f"student-{r['student_id']}", {
            'parent_phone': r['parent_phone'], 'parent2_name': '', 'parent2_phone': '', 'students': [],
            'remaining': Decimal('0'), 'overdue': Decimal('0'), 'waiting': Decimal('0'),
        })
        family['students'].append({k: r[k] for k in ('student_id', 'student_name', 'student_code', 'grade_level_name', 'class_name',
                                                    'remaining', 'overdue')})
        if not family['parent2_phone']:  # often written in one child's file only
            family['parent2_name'], family['parent2_phone'] = r['parent2_name'], r['parent2_phone']
        family['remaining'] += r['remaining']
        family['overdue'] += r['overdue']
        family['waiting'] += r['waiting']
    return sorted(groups.values(), key=lambda f: (-f['overdue'], -f['remaining']))


# --------------------------------------------------------------- results

class ResultViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Results recorded before exams existed (one total per student). Kept
    for reference only; new results are entered through exams.
    """
    permission_classes = [RolePermission]
    role_map = {'*': OFFICE_ROLES}
    serializer_class = ResultSerializer

    def get_queryset(self):
        queryset = Result.objects.select_related('student').prefetch_related('subjects')
        student_id = self.request.query_params.get('student')
        if student_id:
            queryset = queryset.filter(student_id=student_id)
        return queryset


# ------------------------------------------------------------- dashboard

class DashboardStatsView(views.APIView):
    permission_classes = [RolePermission]
    role_map = {'*': ALL_ROLES}

    def get(self, request):
        year = AcademicYear.get_current()
        role = effective_role(request.user)
        limited = getattr(request, 'stage_scope', None) is not None  # figures of their stages only
        enrollments = Enrollment.objects.filter(academic_year=year) if year else Enrollment.objects.none()
        if role == TEACHER:  # the students of their classes only
            enrollments = taught_by(request.user, enrollments)
        active = enrollments.exclude(
            status__in=[Enrollment.STATUS_WITHDRAWN, Enrollment.STATUS_TRANSFERRED]
        )
        by_grade = list(
            active.values('grade_level_id', 'grade_level__name', 'grade_level__order')
            .annotate(count=Count('id')).order_by('grade_level__order')
        )
        data = {
            'academic_year': AcademicYearSerializer(year).data if year else None,
            'total_students': active.count(),
            'students_by_grade': [
                {'id': g['grade_level_id'], 'name': g['grade_level__name'], 'count': g['count']}
                for g in by_grade
            ],
            'total_uniforms_delivered': None if role == TEACHER else active.filter(
                uniform_delivered_at__isnull=False).count(),
            'unread_messages': None,
            'recent_messages': [],
            'finance': None,
            'exams': None,
        }

        if role in (ADMIN, ACADEMIC, TEACHER):
            exams = Exam.objects.filter(academic_year=year) if year else Exam.objects.none()
            if role == TEACHER:
                exams = exams.filter(grade_level__in=TeacherAssignment.objects.filter(
                    user=request.user).values('grade_level'))
            counts = dict(exams.values_list('status').annotate(c=Count('id')))
            data['exams'] = {key: counts.get(key, 0) for key, _ in Exam.STATUSES}

            if role != TEACHER:
                data['exams']['awaiting_review'] = list(exams.filter(status=Exam.STATUS_SUBMITTED)
                    .order_by('updated_at', 'pk').values('id', 'name', 'grade_level__name')[:5])

        if role in (ADMIN, REGISTRAR) and not limited:  # visitor messages are the whole school's
            data['unread_messages'] = ContactMessage.objects.filter(is_read=False).count()
            data['recent_messages'] = ContactMessageSerializer(
                ContactMessage.objects.order_by('-created_at')[:5], many=True
            ).data

        if role in (ADMIN, FINANCE):
            payments = Payment.objects.filter(enrollment__academic_year=year, voided_at__isnull=True)
            charges_net = Charge.objects.filter(enrollment__academic_year=year).aggregate(
                s=Sum(ExpressionWrapper(F('amount') - F('discount'), output_field=MONEY))
            )['s'] or Decimal('0')
            allocated = PaymentAllocation.objects.filter(
                charge__enrollment__academic_year=year
            ).aggregate(s=Sum('amount'))['s'] or Decimal('0')
            exam_part = services.exam_part(payments)
            data['finance'] = {
                'total_collected': (payments.aggregate(s=Sum('amount'))['s'] or Decimal('0')) - exam_part,
                'exam_collected': exam_part,  # for the authority, so not in the line above
                'total_outstanding': charges_net - allocated,
                'payments_count': payments.count(),
                'month_expenses': Expense.objects.filter(  # their stages' when limited
                    voided_at__isnull=True, spent_on__gte=timezone.localdate().replace(day=1),
                ).aggregate(s=Sum('amount'))['s'] or Decimal('0'),
                'waiting_transfers': transfers.waiting_totals(),
                'recent_payments': PaymentSerializer(
                    payments.select_related(
                        'enrollment__student', 'enrollment__academic_year', 'receipt'
                    ).order_by('-paid_at', '-id')[:5], many=True
                ).data,
            }
        return Response(data)


# ---------------------------------------------------------------- contact

class ContactMessageViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
                            mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """
    Visitors' messages, for the owner and registration staff. Visitors write
    from the school's own page (page_views.PublicSchoolMessageView), which
    names the school; there is no anonymous endpoint here.
    """
    serializer_class = ContactMessageSerializer
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, REGISTRAR)}
    school_wide = True

    def get_queryset(self):
        queryset = ContactMessage.objects.all()
        is_read = self.request.query_params.get('is_read')
        if is_read is not None:
            queryset = queryset.filter(is_read=is_read.lower() == 'true')
        return queryset


# ------------------------------------------------------------- owner's schools

class MySchoolsView(views.APIView):
    """
    GET: the owner's schools, each school's headline figures this year side
    by side (each read in its own scope). POST: ask the platform for another
    school; when the platform creates it, it joins this account.
    """

    def post(self, request):
        from . import leads
        from .models import PlatformRequest
        user = request.user
        if not user.is_authenticated or get_role(user) != ADMIN or is_platform_admin(user):
            return Response({'error': 'للمالك فقط.'}, status=status.HTTP_403_FORBIDDEN)
        name = str(request.data.get('school_name', '')).strip()[:150]
        phone = str(request.data.get('phone', '')).strip()[:20]
        if not name:
            raise ValidationError({'school_name': 'أدخل اسم المدرسة.'})
        if not 9 <= len(leads.phone_digits(phone)) <= 15:
            raise ValidationError({'phone': 'أدخل رقم هاتف صحيحاً، مثل 0912345678.'})
        from .subscriptions import multi_school_allowed
        if not multi_school_allowed(user):
            return Response({'error': 'إدارة أكثر من مدرسة من حساب واحد متاحة في باقة المؤسسات (Enterprise). '
                                      'اطلب الترقية أولاً.', 'upgrade': True}, status=status.HTTP_403_FORBIDDEN)
        if PlatformRequest.objects.filter(owner=user, kind=PlatformRequest.KIND_TRIAL, school__isnull=True).exclude(
                status=PlatformRequest.CLOSED).exists():
            raise ValidationError({'error': 'لديك طلب مدرسة قيد المعالجة؛ سنتواصل معك قريباً.'})
        try:
            estimate = int(request.data.get('students_estimate') or 0) or None
        except (TypeError, ValueError):
            estimate = None
        lead = leads.create(
            request, kind=PlatformRequest.KIND_TRIAL, contact_name=(user.get_full_name() or user.username)[:100],
            phone=phone, email=user.email, school_name=name, city=str(request.data.get('city', '')).strip()[:50],
            role='مالك حالي', students_estimate=estimate, message=str(request.data.get('message', ''))[:3000],
        )
        lead.owner = user
        lead.save(update_fields=['owner'])
        return Response({'code': lead.code}, status=status.HTTP_201_CREATED)

    def get(self, request):
        from .permissions import schools_of
        from .subscriptions import summary
        from .tenancy import activate, deactivate, viewing_stages
        user = request.user
        if not user.is_authenticated or get_role(user) != ADMIN or is_platform_admin(user):
            return Response({'error': 'للمالك فقط.'}, status=status.HTTP_403_FORBIDDEN)
        rows = []
        for school in schools_of(user):
            token = activate(school)
            try:
                with viewing_stages(None):
                    year = AcademicYear.get_current()
                    row = {'id': school.pk, 'name': school.name, 'is_active': school.is_active,
                           'year': year.name if year else None, 'subscription': summary(school)}
                    if year and school.is_active:
                        enrollments = Enrollment.objects.filter(academic_year=year)
                        charges = Charge.objects.filter(enrollment__academic_year=year).aggregate(
                            s=Sum(ExpressionWrapper(F('amount') - F('discount'), output_field=MONEY)))['s'] or 0
                        allocated = PaymentAllocation.objects.filter(
                            charge__enrollment__academic_year=year).aggregate(s=Sum('amount'))['s'] or 0
                        payments = Payment.objects.filter(enrollment__academic_year=year, voided_at__isnull=True)
                        row.update({
                            'students': enrollments.exclude(status__in=[
                                Enrollment.STATUS_WITHDRAWN, Enrollment.STATUS_TRANSFERRED]).count(),
                            'collected': (payments.aggregate(s=Sum('amount'))['s'] or 0)
                            - services.exam_part(payments),
                            'outstanding': charges - allocated,
                            'month_expenses': Expense.objects.filter(
                                voided_at__isnull=True, spent_on__gte=timezone.localdate().replace(day=1),
                            ).aggregate(s=Sum('amount'))['s'] or 0,
                        })
                    rows.append(row)
            finally:
                deactivate(token)
        return Response(rows)


class UpgradeRequestView(views.APIView):
    """An owner on a regular plan asks to move up to Enterprise (to run several schools)."""

    def post(self, request):
        from . import leads
        from .models import PlatformRequest
        from .subscriptions import enterprise_plan, multi_school_allowed
        user = request.user
        if not user.is_authenticated or get_role(user) != ADMIN or is_platform_admin(user):
            return Response({'error': 'للمالك فقط.'}, status=status.HTTP_403_FORBIDDEN)
        if multi_school_allowed(user):
            raise ValidationError({'error': 'باقتك تشمل إدارة أكثر من مدرسة بالفعل.'})
        phone = str(request.data.get('phone', '')).strip()[:20]
        if not 9 <= len(leads.phone_digits(phone)) <= 15:
            raise ValidationError({'phone': 'أدخل رقم هاتف صحيحاً، مثل 0912345678.'})
        home = user.staff_profile.school
        if PlatformRequest.objects.filter(owner=user, kind=PlatformRequest.KIND_UPGRADE).exclude(
                status__in=[PlatformRequest.DONE, PlatformRequest.CLOSED]).exists():
            raise ValidationError({'error': 'طلب الترقية قيد المعالجة؛ سنتواصل معك قريباً.'})
        lead = leads.create(
            request, kind=PlatformRequest.KIND_UPGRADE, contact_name=(user.get_full_name() or user.username)[:100],
            phone=phone, email=user.email, school_name=home.name, role='مالك حالي', plan=enterprise_plan(),
            message=str(request.data.get('message', ''))[:3000],
        )
        lead.owner = user
        lead.school = home  # the school whose plan changes (from its subscription page)
        lead.save(update_fields=['owner', 'school'])
        return Response({'code': lead.code}, status=status.HTTP_201_CREATED)
