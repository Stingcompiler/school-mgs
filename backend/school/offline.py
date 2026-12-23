"""
Taking fees while there is no connection.

The cashier's device keeps the list below (who owes what), so a student can
be found and paid for although their page was never opened on it. The payment
waits on the device under a temporary number and is sent through the usual
endpoints when the connection returns: the server alone numbers receipts,
and the attempt key keeps a payment sent twice from being recorded twice.
"""

from django.db.models import DecimalField, F, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from . import changes
from .models import Charge, Enrollment
from .permissions import ADMIN, FINANCE, RolePermission
from .serializers import SLIP, money


def owing():
    """Every student with something still owed, with each year's open charges, oldest due first."""
    zero = Value(0, output_field=DecimalField(max_digits=12, decimal_places=2))
    rows = (Charge.objects.annotate(left=F('amount') - F('discount') - Coalesce(Sum('allocations__amount'), zero))
            .filter(left__gt=0)
            .order_by('enrollment__student__name', 'enrollment__student_id', '-enrollment__academic_year__start_date',
                      'enrollment_id', F('due_date').asc(nulls_last=True), 'installment_number', 'id')
            .values_list('id', 'description', 'left', 'enrollment_id', 'enrollment__academic_year__name',
                         'enrollment__grade_level__name', 'enrollment__student_id', 'enrollment__student__name',
                         'enrollment__student__student_code', 'enrollment__student__search_key'))
    students = {}
    for pk, description, left, enrollment, year, grade, student, name, code, key in rows.iterator():
        s = students.setdefault(student, {'id': student, 'name': name, 'student_code': code, 'key': key, 'enrollments': {}})
        e = s['enrollments'].setdefault(enrollment, {
            'id': enrollment, 'academic_year_name': year, 'grade_level_name': grade, 'remaining': 0, 'charges': []})
        e['remaining'] += left
        e['charges'].append({'id': pk, 'description': description, 'remaining': money(left)})
    for s in students.values():
        s['enrollments'] = [{**e, 'remaining': money(e['remaining'])} for e in s['enrollments'].values()]
    return list(students.values())


class DropSerializer(serializers.Serializer):
    slip = serializers.RegexField(SLIP)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    enrollment_id = serializers.IntegerField()
    reason = serializers.CharField(max_length=300)


class OfflineViewSet(viewsets.ViewSet):
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, FINANCE)}

    def list(self, request):
        return Response({'at': timezone.now(), 'students': owing()})

    @action(detail=False, methods=['post'])
    def drop(self, request):
        """A slip the server refused is taken off the device: the owner sees who dropped it, how much and why."""
        data = DropSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        d = data.validated_data
        # The enrollment may be gone, which can be why it was refused.
        e = (Enrollment.objects.select_related('student', 'grade_level')
             .filter(pk=d['enrollment_id']).first())
        changes.write('slip_drop', request.user, [(
            e and e.student_id, e.student.name if e else 'سند مؤقت', e.student.student_code if e else '', [
                {'field': 'slip', 'of': d['slip'], 'old': f"{d['amount']:.2f}", 'new': ''},
                {'field': 'slip_reason', 'of': d['slip'], 'old': '', 'new': d['reason']},
            ], e and e.grade_level.school_stage_id)])
        return Response({'dropped': True})
