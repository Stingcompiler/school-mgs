"""
Role-based access. Every view declares which roles may perform each action
and the server refuses anything else, whatever the frontend shows.

The permission also decides which school the request works in (see
tenancy.py): staff always work in their own school; a platform admin
(superuser without a staff profile) picks one with the X-School header.
"""

from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import School, StaffProfile
from .tenancy import activate

ADMIN = StaffProfile.ROLE_ADMIN
REGISTRAR = StaffProfile.ROLE_REGISTRAR
FINANCE = StaffProfile.ROLE_FINANCE
ACADEMIC = StaffProfile.ROLE_ACADEMIC
TEACHER = StaffProfile.ROLE_TEACHER
ALL_ROLES = (ADMIN, REGISTRAR, FINANCE, ACADEMIC, TEACHER)


def _profile(user):
    try:
        return user.staff_profile
    except StaffProfile.DoesNotExist:
        return None


def is_platform_admin(user):
    return bool(
        user is not None and user.is_authenticated and user.is_active
        and user.is_superuser and _profile(user) is None
    )


def get_role(user):
    """The user's role, or None if they may not use the dashboard."""
    if user is None or not user.is_authenticated or not user.is_active:
        return None
    profile = _profile(user)
    if profile is not None:
        return profile.role if profile.school.is_active else None
    if user.is_superuser:
        return ADMIN
    return None


def has_role(user, *roles):
    return get_role(user) in roles


def school_for(user, requested=None):
    """
    The school a request by `user` works in. Staff: their own school,
    whatever is requested. Platform admins: the requested school id, or
    the first active school.
    """
    profile = _profile(user)
    if profile is not None:
        return profile.school if profile.school.is_active else None
    if not is_platform_admin(user):
        return None
    schools = School.objects.filter(is_active=True)
    if requested:
        try:
            return schools.filter(pk=int(requested)).first()
        except (TypeError, ValueError):
            return None
    return schools.order_by('id').first()


def activate_request_school(request):
    school = school_for(request.user, request.headers.get('X-School'))
    request.school = school
    if school is not None:
        activate(school)
    return school


class RolePermission(BasePermission):
    """
    Views set `role_map = {action: roles}`; `'*'` is the fallback entry.
    Without an entry for the action only admins are allowed.
    """

    message = 'ليست لديك صلاحية لتنفيذ هذا الإجراء.'

    def has_permission(self, request, view):
        role = get_role(request.user)
        if role is None:
            return False
        school = activate_request_school(request)
        if school is None:
            self.message = 'لا توجد مدرسة متاحة لهذا الحساب.'
            return False
        operator = is_platform_admin(request.user)
        # An expired subscription leaves the school readable but not writable.
        # The operator can still fix things, inside a support session.
        if request.method not in SAFE_METHODS and not operator:
            from .subscriptions import is_read_only
            if is_read_only(school):
                self.message = 'انتهى اشتراك المدرسة: النظام في وضع القراءة فقط حتى تجديد الاشتراك.'
                return False
        role_map = getattr(view, 'role_map', {})
        action = getattr(view, 'action', None) or request.method.lower()
        allowed = role_map.get(action, role_map.get('*', (ADMIN,)))
        if role not in allowed:
            return False
        if operator:
            # Two-step sign-in, read-only unless in a support session, and logged (support.py).
            from .support import check_operator
            refusal = check_operator(request, school)
            if refusal:
                self.message = refusal
                return False
        return True


class PlatformAdminPermission(BasePermission):
    """Managing schools themselves: superusers without a school."""

    message = 'هذه الصفحة لمدير المنصة فقط.'

    def has_permission(self, request, view):
        if not is_platform_admin(request.user):
            return False
        from .support import has_mfa
        if not has_mfa(request):
            self.message = 'فعّل التحقق بخطوتين لحساب المشغّل أولاً.'
            return False
        return True
