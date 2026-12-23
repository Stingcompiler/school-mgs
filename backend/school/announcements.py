"""
Announcements from the school to families: for the whole school, or for
chosen grades and classes. Families with a portal account read them there
and get a notification; for the others the page gives a ready text to paste
in each class's WhatsApp group (bulk SMS costs too much for most schools).

An announcement reaches the students enrolled in the current year, so last
year's grade does not get this year's news.
"""

import datetime
import logging
import threading
from collections import defaultdict

from django.db import IntegrityError, connection, transaction
from django.db.models import Count, Prefetch, Q
from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from . import push, subscriptions
from .exams import EXCLUDED_STATUSES
from .models import AcademicYear, Announcement, Enrollment, GradeLevel, PortalAccount, Section
from .permissions import ACADEMIC, ADMIN, REGISTRAR, RolePermission
from .portal import PortalView, account_students, last9

logger = logging.getLogger(__name__)

MAX_DAYS = 366
ENDED_SHOWN = 50


# ------------------------------------------------------------- who it is for

def _enrolled(school):
    """This year's enrollments of students still at the school."""
    year = AcademicYear.objects.filter(school=school, is_current=True).first()
    if year is None:
        return Enrollment.objects.none()
    return Enrollment.objects.filter(academic_year=year, academic_year__school=school) \
        .exclude(status__in=EXCLUDED_STATUSES)


def _addressed(enrollments, whole_school, grades, sections):
    if whole_school:
        return enrollments
    return enrollments.filter(Q(grade_level__in=grades) | Q(section__in=sections))


def _accounts(school, enrollments):
    """
    The portal accounts in use that belong to these students or their
    guardians, how many students, and each family's phones by its first.
    """
    rows = list(enrollments.values_list('student_id', 'student__parent_phone', 'student__parent2_phone'))
    families = defaultdict(set)
    for _, first, second in rows:
        families[last9(first) or last9(second)] |= {last9(first), last9(second)} - {''}
    families.pop('', None)
    phones = set().union(*families.values())
    return PortalAccount.objects.filter(school=school, is_active=True, activated_at__isnull=False).filter(
        Q(kind=PortalAccount.KIND_GUARDIAN, phone__in=phones)
        | Q(kind=PortalAccount.KIND_STUDENT, student__in=[pk for pk, *_ in rows])), len(rows), families


def _notify(announcement):
    """Tell the browsers of the families it is for; the announcement stays in the portal whatever happens here."""
    school = announcement.school
    try:
        accounts, _, _ = _accounts(school, _addressed(
            _enrolled(school), announcement.whole_school,
            [g.pk for g in GradeLevel._base_manager.filter(announcements=announcement)],
            [s.pk for s in Section._base_manager.filter(announcements=announcement)]))
        for account in accounts.filter(push_subscriptions__isnull=False).select_related('school').distinct():
            push.notify(account, school.name, f'إعلان: {announcement.title}',
                        f'/portal/{school.slug}/announcements#a{announcement.pk}')
    except Exception:
        logger.exception('Notifying families of announcement %s failed', announcement.pk)


def _in_background(work, *args):
    """Hundreds of notifications take longer than a request may; the person publishing does not wait for them."""
    def run():
        try:
            work(*args)
        finally:
            connection.close()
    threading.Thread(target=run, name='announcement-push').start()


# ------------------------------------------------------------- the school's side

class AnnouncementInput(serializers.Serializer):
    title = serializers.CharField(max_length=120, error_messages={
        'blank': 'اكتب عنوان الإعلان.', 'required': 'اكتب عنوان الإعلان.',
        'max_length': 'العنوان أطول من 120 حرفاً. اختصره وضع التفاصيل في النص.'})
    body = serializers.CharField(max_length=2000, error_messages={
        'blank': 'اكتب نص الإعلان.', 'required': 'اكتب نص الإعلان.', 'max_length': 'النص أطول من 2000 حرف.'})
    shown_until = serializers.DateField(error_messages={
        'required': 'اختر آخر يوم يظهر فيه الإعلان.', 'invalid': 'اختر آخر يوم يظهر فيه الإعلان.'})

    def validate_shown_until(self, value):
        today = timezone.localdate()
        if value < today:
            raise ValidationError('آخر يوم للظهور مضى. اختر اليوم أو يوماً بعده.')
        if value > today + datetime.timedelta(days=MAX_DAYS):
            raise ValidationError('لا يظهر الإعلان أكثر من سنة. اختر يوماً أقرب.')
        return value


class AudienceInput(serializers.Serializer):
    whole_school = serializers.BooleanField(default=False)
    grades = serializers.ListField(child=serializers.IntegerField(), default=list, max_length=200)
    sections = serializers.ListField(child=serializers.IntegerField(), default=list, max_length=500)

    def validate(self, attrs):
        if attrs['whole_school']:
            if self.context['request'].stage_scope is not None:
                raise ValidationError({'error': 'حسابك مرتبط بمراحل محددة. اختر الصفوف التي يخصها الإعلان.'})
            return {'whole_school': True, 'grades': [], 'sections': []}
        # Both lists are read through the account's school and stages.
        grades = list(GradeLevel.objects.filter(pk__in=attrs['grades'], is_active=True))
        sections = list(Section.objects.filter(pk__in=attrs['sections'], is_active=True))
        if len(grades) != len(set(attrs['grades'])) or len(sections) != len(set(attrs['sections'])):
            raise ValidationError({'error': 'أحد الصفوف أو الفصول لم يعد موجوداً. حدّث الصفحة واختر من جديد.'})
        if not grades and not sections:
            raise ValidationError({'error': 'اختر لمن هذا الإعلان: المدرسة كلها، أو صفوفاً أو فصولاً.'})
        chosen = {g.pk for g in grades}
        return {'whole_school': False, 'grades': grades,
                'sections': [s for s in sections if s.grade_level_id not in chosen]}


def _classes():
    """Every open grade this account sees, with its open classes."""
    return GradeLevel.objects.filter(is_active=True).prefetch_related(
        Prefetch('sections', Section.objects.filter(is_active=True), to_attr='open_sections'))


def _payload(a, classes, scope):
    grades, sections = a.grades_all, a.sections_all
    chosen = {g.pk for g in grades}
    picked = {s.pk for s in sections}
    groups = []  # one ready WhatsApp text for each
    for grade in classes:
        whole = a.whole_school or grade.pk in chosen
        if whole:
            groups.append(grade.name)
        groups += [f'{grade.name} ({s.name})' for s in grade.open_sections if whole or s.pk in picked]
    today = timezone.localdate()
    return {
        'id': a.pk, 'title': a.title, 'body': a.body, 'whole_school': a.whole_school,
        'audience': [g.name for g in grades] + [f'{s.grade_level.name} ({s.name})' for s in sections],
        'groups': groups, 'shown_until': a.shown_until, 'published_at': a.created_at, 'edited_at': a.edited_at,
        'state': 'withdrawn' if a.withdrawn_at else 'ended' if a.shown_until < today else 'shown',
        'by': (a.created_by.get_full_name() or a.created_by.username) if a.created_by else '',
        'seen': a.seen_count, 'can_change': _may_change(a, scope),
    }


def _may_change(a, scope):
    """Staff limited to stages change only what is wholly theirs."""
    if scope is None:
        return True
    return not a.whole_school and {
        *(g.school_stage_id for g in a.grades_all), *(s.grade_level.school_stage_id for s in a.sections_all)} <= set(scope)


class AnnouncementViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, REGISTRAR, ACADEMIC)}

    def get_queryset(self):
        # Every grade it names is read, so someone limited to one stage still sees it is not theirs alone.
        return Announcement.objects.select_related('created_by').annotate(
            seen_count=Count('seen_by', distinct=True)).order_by('-created_at', '-id').prefetch_related(
            Prefetch('grades', GradeLevel._base_manager.all(), to_attr='grades_all'),
            Prefetch('sections', Section._base_manager.select_related('grade_level'), to_attr='sections_all'))

    def _one(self, pk):
        return _payload(self.get_queryset().get(pk=pk), list(_classes()), self.request.stage_scope)

    def _changeable(self):
        a = self.get_object()
        if not _may_change(a, self.request.stage_scope):
            raise PermissionDenied('هذا الإعلان يخص صفوفاً خارج مراحلك. تعدّله إدارة المدرسة.')
        if a.withdrawn_at:
            raise ValidationError({'error': 'سُحب هذا الإعلان. اكتب إعلاناً جديداً.'})
        return a

    def list(self, request):
        """What families see now; ?ended=1: the latest that ended or were withdrawn."""
        rows, today = self.get_queryset(), timezone.localdate()
        if request.query_params.get('ended'):
            rows = rows.filter(Q(shown_until__lt=today) | Q(withdrawn_at__isnull=False))[:ENDED_SHOWN]
        else:
            rows = rows.filter(shown_until__gte=today, withdrawn_at__isnull=True)
        classes = list(_classes())
        # The school being viewed: an owner may have several, each with its own portal.
        enabled = subscriptions.portal_enabled(request.school)
        return Response({
            'portal_enabled': enabled, 'portal_path': f'/portal/{request.school.slug}' if enabled else '',
            'announcements': [_payload(a, classes, request.stage_scope) for a in rows],
        })

    def create(self, request):
        key = serializers.UUIDField(error_messages={'invalid': 'حدّث الصفحة وأعد المحاولة.'}) \
            .run_validation(request.data.get('attempt'))
        data = AnnouncementInput(data=request.data)
        data.is_valid(raise_exception=True)
        audience = AudienceInput(data=request.data, context={'request': request})
        audience.is_valid(raise_exception=True)
        who = audience.validated_data
        try:
            with transaction.atomic():
                a = Announcement.objects.create(
                    school=request.school, created_by=request.user, attempt=key,
                    whole_school=who['whole_school'], **data.validated_data)
                a.grades.set(who['grades'])
                a.sections.set(who['sections'])
                if subscriptions.portal_enabled(request.school):
                    transaction.on_commit(lambda: _in_background(_notify, a))
        except IntegrityError:
            # The answer to the first try was lost on the way: one announcement, one notification.
            before = Announcement.objects.filter(attempt=key).first()
            if before is None:
                raise
            return Response(self._one(before.pk))
        return Response(self._one(a.pk), status=201)

    def partial_update(self, request, pk=None):
        """Correct the text or the last day. Who it is for stays: they were already told."""
        a = self._changeable()
        data = AnnouncementInput(data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        new = data.validated_data
        if any(new.get(f, getattr(a, f)) != getattr(a, f) for f in ('title', 'body')):
            a.edited_at = timezone.now()
        for field, value in new.items():
            setattr(a, field, value)
        a.save(update_fields=[*new, 'edited_at'])
        return Response(self._one(a.pk))

    @action(detail=True, methods=['post'])
    def withdraw(self, request, pk=None):
        a = self._changeable()
        a.withdrawn_at = timezone.now()
        a.save(update_fields=['withdrawn_at'])
        return Response(self._one(a.pk))

    @action(detail=False, methods=['post'])
    def reach(self, request):
        """Before publishing: how many families it is for, and how many of them have the portal."""
        audience = AudienceInput(data=request.data, context={'request': request})
        audience.is_valid(raise_exception=True)
        accounts, students, families = _accounts(
            request.school, _addressed(_enrolled(request.school), **audience.validated_data))
        # A family is reached once either of its guardians has an account.
        active = set(accounts.filter(kind=PortalAccount.KIND_GUARDIAN).values_list('phone', flat=True))
        return Response({'students': students, 'families': len(families),
                         'with_portal': sum(1 for phones in families.values() if phones & active)})


# ------------------------------------------------------------- the family's side

def for_account(account):
    """[(announcement, names of the children it is for)] shown to this account now, newest first."""
    children = list(_enrolled(account.school).filter(student__in=account_students(account))
                    .values_list('grade_level_id', 'section_id', 'student__name'))
    if not children:
        return []
    rows = Announcement.objects.filter(school=account.school, withdrawn_at__isnull=True,
                                       shown_until__gte=timezone.localdate()).prefetch_related('grades', 'sections')
    found = []
    for a in rows:
        grades, sections = {g.pk for g in a.grades.all()}, {s.pk for s in a.sections.all()}
        names = [name for grade, section, name in children if grade in grades or section in sections]
        if a.whole_school or names:
            found.append((a, names))
    return found


def home_summary(account):
    """For the portal's home page: the newest three, and how many are not read yet."""
    rows = for_account(account)
    seen = set(account.seen_announcements.filter(school=account.school).values_list('pk', flat=True))
    return {
        'unread': sum(a.pk not in seen for a, _ in rows), 'total': len(rows),
        'latest': [{'id': a.pk, 'title': a.title, 'published_at': a.created_at, 'new': a.pk not in seen}
                   for a, _ in rows[:3]],
    }


class PortalAnnouncementsView(PortalView):
    """The announcements for this family; reading the list marks them read."""

    def get(self, request):
        account = request.portal_account
        rows = for_account(account)
        seen = set(account.seen_announcements.filter(school=account.school).values_list('pk', flat=True))
        account.seen_announcements.add(*[a for a, _ in rows if a.pk not in seen])
        return Response([{
            'id': a.pk, 'title': a.title, 'body': a.body, 'published_at': a.created_at, 'edited_at': a.edited_at,
            'children': names if account.kind == PortalAccount.KIND_GUARDIAN else [], 'new': a.pk not in seen,
        } for a, names in rows])
