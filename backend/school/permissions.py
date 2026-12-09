"""
Role-based access. Every view declares which roles may perform each action
and the server refuses anything else, whatever the frontend shows.

The permission also decides which school the request works in (see
tenancy.py): staff always work in their own school; a platform admin
(superuser without a staff profile) never works in a school: they run
the platform's own pages and every school endpoint refuses them.
"""

from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import School, StaffProfile
from .tenancy import activate, activate_stages

ADMIN = StaffProfile.ROLE_ADMIN
STAGE_MANAGER = StaffProfile.ROLE_STAGE_MANAGER
REGISTRAR = StaffProfile.ROLE_REGISTRAR
FINANCE = StaffProfile.ROLE_FINANCE
ACADEMIC = StaffProfile.ROLE_ACADEMIC
TEACHER = StaffProfile.ROLE_TEACHER
ALL_ROLES = (ADMIN, STAGE_MANAGER, REGISTRAR, FINANCE, ACADEMIC, TEACHER)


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
        return profile.role if profile.school.is_active or _owns_active_school(user, profile) else None
    if user.is_superuser:
        return ADMIN
    return None


def effective_role(user):
    """The role a view's own logic should follow: a stage manager acts as the owner (within their stages)."""
    role = get_role(user)
    return ADMIN if role == STAGE_MANAGER else role


def has_role(user, *roles):
    return get_role(user) in roles


def _owns_active_school(user, profile):
    return profile.role == ADMIN and School.objects.filter(extra_owners__user=user, is_active=True).exists()


def schools_of(user):
    """The schools `user` works in: their own, and for an owner the others linked to them."""
    profile = _profile(user)
    if profile is None:
        return []
    if profile.role != ADMIN:
        return [profile.school]
    extra = School.objects.filter(extra_owners__user=user).exclude(pk=profile.school_id).order_by('name')
    return [profile.school, *extra]


def school_for(user, requested=None):
    """
    The school a request by `user` works in. Staff: their own school,
    whatever is requested. An owner of several schools: the requested
    one of theirs (X-School), else their first. Platform admins: the
    requested school id, or the first active school.
    """
    profile = _profile(user)
    if profile is not None:
        schools = [s for s in schools_of(user) if s.is_active]
        if requested and len(schools) > 1:
            try:
                wanted = int(requested)
            except (TypeError, ValueError):
                wanted = None
            for school in schools:
                if school.pk == wanted:
                    return school
        return schools[0] if schools else None
    if not is_platform_admin(user):
        return None
    schools = School.objects.filter(is_active=True)
    if requested:
        try:
            return schools.filter(pk=int(requested)).first()
        except (TypeError, ValueError):
            return None
    return schools.order_by('id').first()


def stage_scope(user):
    """The stage ids `user` is limited to, or None for the whole school."""
    profile = _profile(user)
    return profile.stage_scope() if profile is not None else None


def activate_request_school(request):
    school = school_for(request.user, request.headers.get('X-School'))
    request.school = school
    if school is not None:
        activate(school)
        # What the account is limited to (decides school-wide pages)...
        request.stage_scope = stage_scope(request.user)
        # ...and what this read shows: one stage chosen with X-Stage, within that.
        activate_stages(_viewed_stages(request, school, request.stage_scope))
    return school


def _viewed_stages(request, school, scope):
    wanted = request.headers.get('X-Stage')
    if not wanted or request.method not in SAFE_METHODS:
        return scope
    try:
        wanted = int(wanted)
    except (TypeError, ValueError):
        return scope
    from .models import Stage
    if scope is not None:
        return {wanted} if wanted in scope else scope
    return {wanted} if Stage._base_manager.filter(school=school, pk=wanted).exists() else scope


class RolePermission(BasePermission):
    """
    Views set `role_map = {action: roles}`; `'*'` is the fallback entry.
    Without an entry for the action only admins are allowed.

    A stage manager counts as the owner inside their stages (the data is
    already limited to them, see models.py), except where a view sets:
      owner_only = '*' | 'writes' | (actions...)   -- the owner's alone
      school_wide = True   -- refused to anyone limited to some stages
                              (expenses, payroll, visitor messages...)
    """

    message = 'ليست لديك صلاحية لتنفيذ هذا الإجراء.'

    def has_permission(self, request, view):
        role = get_role(request.user)
        if role is None:
            return False
        if is_platform_admin(request.user):
            # A school's data is the school's: the operator sees only the
            # platform's figures (plans, subscriptions, counts per school).
            self.message = 'حساب مشغّل المنصة لا يفتح بيانات المدارس. استخدم صفحات المنصة.'
            return False
        school = activate_request_school(request)
        if school is None:
            self.message = 'لا توجد مدرسة متاحة لهذا الحساب.'
            return False
        # An expired subscription leaves the school readable but not writable.
        if request.method not in SAFE_METHODS:
            from .subscriptions import is_read_only
            if is_read_only(school):
                self.message = 'انتهى اشتراك المدرسة: النظام في وضع القراءة فقط حتى تجديد الاشتراك.'
                return False
        role_map = getattr(view, 'role_map', {})
        action = getattr(view, 'action', None) or request.method.lower()
        allowed = role_map.get(action, role_map.get('*', (ADMIN,)))
        if getattr(request, 'stage_scope', None) is not None and getattr(view, 'school_wide', False):
            self.message = 'هذه الصفحة تخص المدرسة كلها، وحسابك مرتبط بمراحل محددة.'
            return False
        if role == STAGE_MANAGER:
            owner_only = getattr(view, 'owner_only', ())
            if (owner_only == '*'
                    or (owner_only == 'writes' and request.method not in SAFE_METHODS)
                    or (isinstance(owner_only, (tuple, list, set)) and action in owner_only)):
                self.message = 'هذا الإجراء لمالك المدرسة فقط.'
                return False
            return STAGE_MANAGER in allowed or ADMIN in allowed
        return role in allowed


class PlatformAdminPermission(BasePermission):
    """Managing schools themselves: superusers without a school."""

    message = 'هذه الصفحة لمدير المنصة فقط.'

    def has_permission(self, request, view):
        if not is_platform_admin(request.user):
            return False
        from .operator_auth import has_mfa
        if not has_mfa(request):
            self.message = 'فعّل التحقق بخطوتين لحساب المشغّل أولاً.'
            return False
        return True
