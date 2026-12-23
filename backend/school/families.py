"""
One payment for several brothers and sisters. The family sends one transfer
(or hands over one sum) and the cashier says how much of it is for each.
Every student keeps a numbered receipt of their own, so balances and voiding
work as for any payment; the receipts share a `family` key, by which they are
printed on one page and, while the transfer waits, confirmed together: the
bank statement shows one amount, not three.
"""

from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.http import Http404
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import services, transfers
from .arabic import digits_only, latin_digits
from .models import Enrollment, Payment, PendingTransfer, Receipt, Student
from .permissions import ADMIN, FINANCE, RolePermission
from .section_views import _get
from .serializers import PaymentCreateSerializer, PendingTransferSerializer, ReceiptSerializer, money

ZERO = Decimal('0')
MAX_LINES = 20


def members(student):
    """The students of this school with the same parent phone (last 9 digits), within what the account may see."""
    key = digits_only(student.parent_phone)[-9:]
    if len(key) != 9:
        return []
    found = [s for s in Student.objects.filter(search_key__contains=key) if digits_only(s.parent_phone)[-9:] == key]
    return sorted(found, key=lambda s: s.name)


def owing(student):
    """What each member of the family still owes, year by year, with the due dates the sum is shared out by."""
    family = members(student) or [student]
    order = {s.pk: n for n, s in enumerate(family)}
    rows = []
    enrollments = Enrollment.objects.filter(student__in=family).select_related(
        'student', 'academic_year', 'grade_level', 'section')
    for e in sorted(enrollments, key=lambda e: (order[e.student_id], e.academic_year.start_date)):
        charges = services._outstanding_charges(e)
        if not charges:
            continue
        waiting = transfers.waiting(e.pending_transfers).aggregate(s=Sum('amount'))['s'] or ZERO
        rows.append({
            'enrollment': e.pk, 'student': e.student_id, 'name': e.student.name, 'code': e.student.student_code,
            'class_name': e.class_name, 'year': e.academic_year.name,
            'remaining': money(sum((owed for _, owed in charges), ZERO)), 'waiting': money(waiting),
            'charges': [{'due_date': c.due_date, 'remaining': money(owed)} for c, owed in charges],
        })
    return rows


# ------------------------------------------------------------ operations

def _lock(lines):
    # Always in the same order, so two cashiers paying for one family never wait for each other in a circle.
    locked = {e.pk: e for e in Enrollment.objects.select_for_update().filter(
        pk__in=[line['enrollment'].pk for line in lines]).order_by('pk')}
    return [(locked[line['enrollment'].pk], line['amount']) for line in lines]


def _same(earlier, lines, method, reference, paid_on, day_of):
    """What this attempt already recorded, unless the cashier has since changed it."""
    same = ({r.enrollment_id: r.amount for r in earlier} == {e.pk: amount for e, amount in lines}
            and all((r.method, r.reference) == (method, reference) for r in earlier)
            and day_of(earlier[0]) == (paid_on or timezone.localdate(earlier[0].created_at)))
    if not same or any(getattr(r, 'voided_at', None) or getattr(r, 'reject_reason', '') for r in earlier):
        raise ValidationError({
            'error': (f'سُجّل من هذه النافذة قبل انقطاع الرد مبلغ {sum(r.amount for r in earlier):,.0f} ج.س لهذه الأسرة. '
                      'راجعه في المالية أولاً، ثم اضغط التسجيل مرة ثانية إن كان هذا مبلغاً آخر.'),
            'attempt_used': True,
        })
    return earlier


@transaction.atomic
def record(lines, method, reference, notes, user, paid_on, attempt, allow_reused_reference):
    """A payment and a receipt for each line, or none at all. Returns (payments, already recorded)."""
    lines = _lock(lines)
    reference = '' if method == 'cash' else latin_digits(reference).strip()
    earlier = list(Payment.objects.filter(attempt=attempt).order_by('pk'))
    if earlier:
        return _same(earlier, lines, method, reference, paid_on, lambda p: timezone.localdate(p.paid_at)), True
    if reference and not allow_reused_reference:
        services.refuse_used_reference(lines[0][0], reference)
    payments = []
    for enrollment, amount in lines:
        services.refuse_above_owed(enrollment, amount)
        payment, _, unlocked = services.record_payment(
            enrollment, amount, method=method, reference=reference, notes=notes, user=user, paid_on=paid_on,
            attempt=attempt, allow_reused_reference=True)
        payment.unlocked = unlocked
        payments.append(payment)
    _join(Payment, payments, attempt)
    return payments, False


@transaction.atomic
def hold(lines, method, reference, notes, user, paid_on, attempt, allow_reused_reference):
    """The same, waiting until the whole amount is seen in the school's account. Returns (transfers, already)."""
    lines = _lock(lines)
    reference = latin_digits(reference).strip()
    earlier = list(PendingTransfer.objects.filter(attempt=attempt).order_by('pk'))
    if earlier:
        return _same(earlier, lines, method, reference, paid_on, lambda t: t.sent_on), True
    if reference and not allow_reused_reference:
        services.refuse_used_reference(lines[0][0], reference)
    held = []
    for enrollment, amount in lines:
        waiting = transfers.waiting(enrollment.pending_transfers).aggregate(s=Sum('amount'))['s'] or ZERO
        services.refuse_above_owed(enrollment, amount, waiting)
        held.append(transfers.hold(enrollment, amount, method, reference, notes=notes, user=user, sent_on=paid_on,
                                   allow_reused_reference=True, attempt=attempt)[0])
    _join(PendingTransfer, held, attempt)
    return held, False


def _join(model, records, key):
    if len(records) > 1:  # one line is an ordinary payment
        model.objects.filter(pk__in=[r.pk for r in records]).update(family=key)
        for r in records:
            r.family = key


# ------------------------------------------------------------------- API

class LineSerializer(serializers.Serializer):
    enrollment_id = serializers.PrimaryKeyRelatedField(queryset=Enrollment.objects, source='enrollment')
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))


class FamilyPaymentInput(PaymentCreateSerializer):
    enrollment_id = None
    charge_id = None
    lines = LineSerializer(many=True, allow_empty=False, max_length=MAX_LINES)
    attempt = serializers.UUIDField()
    arrived = serializers.BooleanField(default=True)  # False: not seen in the school's account yet

    def validate(self, attrs):
        lines = attrs['lines']
        if len({line['enrollment'].pk for line in lines}) != len(lines):
            raise ValidationError({'lines': 'الطالب نفسه مكرر في التوزيع.'})
        total = sum((line['amount'] for line in lines), ZERO)
        if total != attrs.pop('amount'):
            raise ValidationError({'amount': f'مجموع ما وُزّع على الأبناء ({total:,.0f} ج.س) لا يساوي المبلغ المدفوع.'})
        return attrs


class FamilyPaymentViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, FINANCE)}
    lookup_value_regex = '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'

    def list(self, request):
        """?student=<id>: what that student and their brothers and sisters owe."""
        student = _get(Student, request.query_params.get('student'), 'هذا الطالب غير موجود.')
        return Response({'parent_name': student.parent_name, 'parent_phone': student.parent_phone,
                         'lines': owing(student)})

    def create(self, request):
        data = FamilyPaymentInput(data=request.data)
        data.is_valid(raise_exception=True)
        d = data.validated_data
        arrived = d.pop('arrived')
        done, already = (record if arrived else hold)(
            d['lines'], d['method'], d['reference'], d['notes'], request.user, d.get('paid_on'), d['attempt'],
            d['allow_reused_reference'])
        body = {'family': done[0].family, 'already_recorded': already}
        if arrived:
            body['receipts'] = [{'id': p.receipt.pk, 'number': p.receipt.number} for p in done]
            body['unlocked'] = [p.enrollment.student.name for p in done if getattr(p, 'unlocked', False)]
        else:
            body['transfers'] = PendingTransferSerializer(done, many=True).data
        return Response(body, status=200 if already else 201)

    def retrieve(self, request, pk=None):
        """The receipts of one payment, for the page printed for the family."""
        receipts = list(Receipt.objects.filter(payment__family=pk).select_related(
            'student', 'school', 'payment__enrollment__academic_year', 'payment__enrollment__grade_level',
            'payment__received_by', 'payment__voided_by').prefetch_related('payment__allocations__charge')
            .order_by('number'))
        if not receipts:
            raise Http404
        everyone = Payment._base_manager.filter(
            family=pk, enrollment__student__school_id=receipts[0].school_id).count()
        return Response({
            'receipts': ReceiptSerializer(receipts, many=True).data,
            'total': money(sum((r.amount for r in receipts if not r.payment.voided_at), ZERO)),
            'hidden': everyone - len(receipts),  # brothers and sisters in stages this account does not see
        })
