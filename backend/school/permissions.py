"""
Role-based access. Every view declares which roles may perform each action
and the server refuses anything else, whatever the frontend shows.
"""

from rest_framework.permissions import BasePermission

from .models import StaffProfile

ADMIN = StaffProfile.ROLE_ADMIN
REGISTRAR = StaffProfile.ROLE_REGISTRAR
FINANCE = StaffProfile.ROLE_FINANCE
ACADEMIC = StaffProfile.ROLE_ACADEMIC
TEACHER = StaffProfile.ROLE_TEACHER
ALL_ROLES = (ADMIN, REGISTRAR, FINANCE, ACADEMIC, TEACHER)


def get_role(user):
    """The user's role, or None if they may not use the dashboard."""
    if user is None or not user.is_authenticated or not user.is_active:
        return None
    profile = getattr(user, 'staff_profile', None)
    if profile is not None:
        return profile.role
    if user.is_superuser:
        return ADMIN
    return None


def has_role(user, *roles):
    return get_role(user) in roles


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
        role_map = getattr(view, 'role_map', {})
        action = getattr(view, 'action', None) or request.method.lower()
        allowed = role_map.get(action, role_map.get('*', (ADMIN,)))
        return role in allowed
