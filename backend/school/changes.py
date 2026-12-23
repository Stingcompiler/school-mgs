"""
The change log: who changed a student's fees, discounts, details or
enrollment, when, and what it was before.

It is not written field by field. `recorded()` wraps a whole operation,
compares the students before and after it, and saves the difference in the
same transaction: whatever the operation touched is found, however it wrote
it, and a change is never kept without its line here. Nothing edits or
deletes these lines.
"""

import datetime
import uuid
from contextlib import contextmanager
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Max, Min, Q
from django.utils import timezone
from django.utils.dateparse import parse_date
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .arabic import latin_digits, student_search
from .models import ChangeLog, Charge, Enrollment, FeePlan, FeePlanItem, Student
from .permissions import ADMIN, RolePermission
from .tenancy import current_school

PAGE = 30
BATCH_PAGE = 200

PERSON = {
    'name': 'الاسم', 'student_code': 'الكود', 'phone': 'هاتف الطالب', 'address': 'العنوان',
    'parent_name': 'اسم ولي الأمر', 'parent_phone': 'هاتف ولي الأمر',
    'parent2_name': 'اسم ولي الأمر الثاني', 'parent2_phone': 'هاتف ولي الأمر الثاني', 'id_document': 'نوع الوثيقة',
    'id_number': 'رقم الوثيقة', 'birth_date': 'تاريخ الميلاد', 'gender': 'النوع', 'previous_school': 'المدرسة السابقة',
}
ENROLLMENT = {
    'grade': 'الصف', 'section': 'الفصل', 'specialization': 'التخصص', 'status': 'حالة القيد',
    'joined_on': 'تاريخ الالتحاق', 'fee_months': 'أشهر الرسوم المحسوبة',
}
CHARGE = {
    'kind': 'نوع الرسوم', 'description': 'البيان', 'amount': 'المبلغ', 'discount': 'الخصم',
    'discount_reason': 'سبب الخصم', 'due_date': 'تاريخ الاستحقاق',
}
LABELS = {**PERSON, **ENROLLMENT, **CHARGE, 'charge': 'مطالبة', 'enrollment': 'قيد', 'student': 'ملف الطالب',
          'plan': 'الصف والعام', 'item': 'بند', 'slip': 'سند مؤقت', 'slip_reason': 'سبب الحذف'}
MONEY = {'amount', 'discount', 'charge', 'item', 'slip'}
DATES = {'birth_date', 'joined_on', 'due_date'}


# ------------------------------------------------------------- before and after

def _text(value):
    """A value as it is kept: text, so a line reads the same after a grade is renamed or a class closed."""
    if value is None or value == '':
        return ''
    if isinstance(value, Decimal):
        return f'{value:.2f}'
    return value.isoformat() if isinstance(value, datetime.date) else str(value)


def _charge(c, **more):
    return {'kind': c.get_kind_display(), 'description': c.description, 'amount': _text(c.amount),
            'due_date': _text(c.due_date), **more}


def _snapshot(ids):
    """{student: {person, enrollments, charges}}. Read past the account's stages: a student may span two."""
    found = {}
    for s in Student._base_manager.filter(pk__in=ids):
        person = {f: _text(getattr(s, f)) for f in PERSON}
        person.update(id_document=s.get_id_document_display() if s.id_number else '', gender=s.get_gender_display())
        found[s.pk] = {'person': person, 'enrollments': {}, 'charges': {}}
    rows = Enrollment._base_manager.filter(student__in=ids).select_related('academic_year', 'grade_level', 'section')
    for e in rows.order_by('academic_year__start_date', 'pk'):
        found[e.student_id]['enrollments'][e.pk] = {
            'year': e.academic_year.name, 'class_name': e.class_name, 'stage': e.grade_level.school_stage_id,
            'fields': {'grade': e.grade_level.name, 'section': e.section.name if e.section else '',
                       'specialization': e.get_specialization_display(), 'status': e.get_status_display(),
                       'joined_on': _text(e.joined_on), 'fee_months': _text(e.fee_months)}}
    for c in Charge._base_manager.filter(enrollment__student__in=ids).select_related('enrollment').order_by('pk'):
        found[c.enrollment.student_id]['charges'][c.pk] = {
            'enrollment': c.enrollment_id,
            'fields': _charge(c, discount=_text(c.discount), discount_reason=c.discount_reason)}
    return found


def _fields(old, new, of=''):
    return [{'field': f, 'of': of, 'old': old[f], 'new': new[f]} for f in new if old[f] != new[f]]


def _charges(old, new, year, field='charge'):
    """
    `old` and `new`: {key: fields}. A charge taken out and issued again under
    the same name, as when the grade is corrected, reads as one that changed.
    """
    def of(c):
        return '، '.join(filter(None, [c['description'], year]))

    items = [i for key in old if key in new for i in _fields(old[key], new[key], of(old[key]))]
    gone = [old[key] for key in old if key not in new]
    for added in [new[key] for key in new if key not in old]:
        same = next((c for c in gone if (c['kind'], c['description']) == (added['kind'], added['description'])), None)
        if same:
            gone.remove(same)
            items += _fields(same, added, of(added))
            continue
        items.append({'field': field, 'of': of(added), 'old': '', 'new': added['amount']})
        if Decimal(added.get('discount') or 0):
            items.append({'field': 'discount', 'of': of(added), 'old': '', 'new': added['discount']})
    for c in gone:
        items.append({'field': field, 'of': of(c), 'old': c['amount'], 'new': ''})
        if Decimal(c.get('discount') or 0):
            items.append({'field': 'discount', 'of': of(c), 'old': c['discount'], 'new': ''})
    return items


def _difference(old, new):
    """(changes, stage they belong to) between two snapshots of one student; `new` None: deleted."""
    kept = new or old
    stages = [e['stage'] for e in kept['enrollments'].values()]
    stage = stages[-1] if stages else None
    if new is None:
        # What the file held goes with it; that it existed, and where, stays.
        last = next(reversed(old['enrollments'].values()), None)
        return [{'field': 'student', 'of': '', 'old': f"{last['class_name']}، {last['year']}" if last else '-', 'new': ''}], stage
    items = _fields(old['person'], new['person']) if old else []
    touched = []
    for pk, e in new['enrollments'].items():
        before = old and old['enrollments'].get(pk)
        if not before:
            items.append({'field': 'enrollment', 'of': e['year'], 'old': '', 'new': e['class_name']})
            continue
        found = _fields(before['fields'], e['fields'], e['year']) + _charges(
            {k: c['fields'] for k, c in old['charges'].items() if c['enrollment'] == pk},
            {k: c['fields'] for k, c in new['charges'].items() if c['enrollment'] == pk}, e['year'])
        if found:
            items += found
            touched.append(e['stage'])
    return items, touched[0] if touched else stage


def write(act, user, lines):
    """`lines`: (student id or None, subject, code, items, stage id). One operation shares one batch and one time."""
    batch, now = uuid.uuid4(), timezone.now()
    ChangeLog.objects.bulk_create([
        ChangeLog(school=current_school(), student_id=student, subject=subject, code=code, stage_id=stage,
                  action=act, batch=batch, user=user, items=items, created_at=now,
                  money=any(i['field'] in CHARGE or i['field'] in MONEY for i in items),
                  data=any(i['field'] in PERSON or i['field'] in ENROLLMENT or i['field'] in ('enrollment', 'student')
                           for i in items))
        for student, subject, code, items, stage in lines if items], batch_size=500)


@contextmanager
def recorded(act, user, students=()):
    """
    Everything done inside is one operation on `students` (ids), saved with
    its lines or not at all. Students added inside are appended to the list
    it gives. They are locked first, so two people saving the same student
    each leave their own change, not each other's.
    """
    with transaction.atomic():
        ids = list(students)
        list(Student._base_manager.select_for_update(no_key=True).filter(pk__in=ids).order_by('pk').values_list('pk', flat=True))
        before = _snapshot(ids)
        yield ids
        after = _snapshot(ids)
        lines = []
        for pk in ids:
            old, new = before.get(pk), after.get(pk)
            if old or new:
                person = (new or old)['person']
                items, stage = _difference(old, new)
                lines.append((pk if new else None, person['name'], person['student_code'], items, stage))
        write(act, user, lines)


def _plan(pk):
    plan = FeePlan._base_manager.select_related('grade_level', 'academic_year').filter(pk=pk).first()
    return plan and {
        'plan': {'plan': f'{plan.grade_level.name}، {plan.academic_year.name}'}, 'stage': plan.grade_level.school_stage_id,
        'items': {i.pk: _charge(i) for i in FeePlanItem._base_manager.filter(plan=plan)}}


@contextmanager
def plan_recorded(user, pk=None):
    """The same for a grade's fee plan; a new plan's id is appended to the list it gives."""
    with transaction.atomic():
        ids = [pk] if pk else []
        list(FeePlan._base_manager.select_for_update().filter(pk__in=ids).values_list('pk', flat=True))
        before = _plan(pk) if pk else None
        yield ids
        after = _plan(ids[0])
        items = _charges(before['items'] if before else {}, after['items'] if after else {}, '', 'item')
        if before and after:
            items = _fields(before['plan'], after['plan']) + items
        kept = after or before
        write('plan', user, [(None, f"خطة رسوم {kept['plan']['plan']}", '', items, kept['stage'])])


# ------------------------------------------------------------------- API

def _user_name(user):
    return (user.get_full_name() or user.username) if user else ''


def _row(line, count=1):
    return {
        'id': line.pk, 'batch': line.batch, 'at': line.created_at, 'user': _user_name(line.user),
        'action': line.get_action_display(), 'student': line.student_id, 'subject': line.subject, 'code': line.code,
        'count': count, 'items': labelled(line.items) if count == 1 else [],
    }


def labelled(items):
    return [{**i, 'label': LABELS.get(i['field'], i['field']),
             'type': 'money' if i['field'] in MONEY else 'date' if i['field'] in DATES else ''} for i in items]


class ChangeLogViewSet(viewsets.GenericViewSet):
    """
    ?student= ?user= ?type=money|data ?q= ?from= ?to= ?page=. An operation on
    many students is one row with their number; ?batch=<uuid> lists them.
    """
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN,)}

    def get_queryset(self):
        rows, params = ChangeLog.objects.select_related('user'), self.request.query_params
        for name in ('student', 'user'):
            if params.get(name):
                if not params[name].isdecimal():
                    raise ValidationError({'error': 'رابط غير صالح. افتح السجل من القائمة.'})
                rows = rows.filter(**{f'{name}_id': int(params[name])})
        if params.get('type') in ('money', 'data'):
            rows = rows.filter(**{params['type']: True})
        if (params.get('q') or '').strip():
            q = params['q'].strip()
            rows = rows.filter(student_search(q, 'student__') | Q(subject__icontains=q) | Q(code__iexact=latin_digits(q)))
        for name, lookup in (('from', 'created_at__date__gte'), ('to', 'created_at__date__lte')):
            if params.get(name):
                try:
                    day = parse_date(params[name])
                except ValueError:
                    day = None
                if day is None:
                    raise ValidationError({'error': 'أدخل التاريخ كاملاً.'})
                rows = rows.filter(**{lookup: day})
        return rows

    def list(self, request):
        rows = self.get_queryset()
        page = max(int(request.query_params['page']), 1) if request.query_params.get('page', '').isdecimal() else 1
        if request.query_params.get('batch'):
            batch = serializers.UUIDField().run_validation(request.query_params['batch'])
            start = (page - 1) * BATCH_PAGE
            found = list(rows.filter(batch=batch).order_by('pk')[start:start + BATCH_PAGE + 1])
            return Response({'changes': [_row(r) for r in found[:BATCH_PAGE]], 'more': len(found) > BATCH_PAGE})
        start = (page - 1) * PAGE
        groups = list(rows.order_by().values('batch').annotate(count=Count('pk'), first=Min('pk'), last=Max('pk'))
                      .order_by('-last')[start:start + PAGE + 1])
        lines = {r.pk: r for r in rows.filter(pk__in=[g['first'] for g in groups])}
        return Response({
            'changes': [_row(lines[g['first']], g['count']) for g in groups[:PAGE]], 'more': len(groups) > PAGE,
            'users': [{'id': r['user'], 'name': f"{r['user__first_name']} {r['user__last_name']}".strip() or r['user__username']}
                      for r in ChangeLog.objects.filter(user__isnull=False).order_by('user__username')
                      .values('user', 'user__first_name', 'user__last_name', 'user__username').distinct()],
        })

    @action(detail=False)
    def export(self, request):
        from . import exports
        params = request.query_params
        return exports.changes(self.get_queryset().order_by('-pk'), (params.get('from'), params.get('to')))
