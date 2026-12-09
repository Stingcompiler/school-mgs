"""
Multi-school support (row-level tenancy).

Every record belongs to one school, directly (`school` field) or through
its parent (an Enrollment through its student). Each request runs with a
"current school"; the default manager of every model only returns rows of
that school, so lookups by id from another school find nothing.

The current school is set by RolePermission once the user is known:
staff always get their own school, a platform admin (superuser without a
staff profile) gets the school chosen with the X-School header. Outside
a request (migrations, shell, Django admin) no school is set and managers
are not filtered.
"""

import contextlib
import contextvars

from django.db import models

_current_school = contextvars.ContextVar('current_school', default=None)
# The stage ids the request is limited to (None: the whole school). See models.py, "stage scoping".
_current_stages = contextvars.ContextVar('current_stages', default=None)


def current_school():
    return _current_school.get()


def activate(school):
    """Set the current school; returns a token for `deactivate`."""
    return _current_school.set(school)


def deactivate(token):
    _current_school.reset(token)


def current_stages():
    return _current_stages.get()


def activate_stages(stages):
    return _current_stages.set(None if stages is None else frozenset(stages))


@contextlib.contextmanager
def viewing_stages(stages):
    """Queries inside see these stages only (None: the whole school)."""
    token = activate_stages(stages)
    try:
        yield
    finally:
        _current_stages.reset(token)


class SchoolScopedManager(models.Manager):
    """Rows of the current school only (all rows when none is set)."""

    def get_queryset(self):
        queryset = super().get_queryset()
        school = current_school()
        if school is None:
            return queryset
        queryset = queryset.filter(**{self.model.SCHOOL_PATH: school})
        stages = current_stages()
        scope = getattr(self.model, 'scope_to_stages', None)
        if stages is not None and scope is not None:
            queryset = scope(queryset, stages)
        return queryset


class SchoolOwned(models.Model):
    """Base for models that carry the school themselves."""

    SCHOOL_PATH = 'school'

    school = models.ForeignKey('school.School', on_delete=models.PROTECT, related_name='+')

    objects = SchoolScopedManager()

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if self.school_id is None:
            school = current_school()
            if school is None:
                raise ValueError(f'{type(self).__name__} saved without a school.')
            self.school = school
        super().save(*args, **kwargs)


class CurrentSchoolMiddleware:
    """Start every request with no school and restore the previous one after."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        token = activate(None)
        stages_token = activate_stages(None)
        try:
            return self.get_response(request)
        finally:
            _current_stages.reset(stages_token)
            deactivate(token)
