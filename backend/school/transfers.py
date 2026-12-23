"""
Transfers waiting for confirmation.

A Bankak screenshot is not money: it can be forged, and a real transfer can
arrive late. The cashier may record one as waiting; nothing counts as paid
until someone sees the amount in the school's account and confirms it, which
records the payment and issues its receipt (services.record_payment).
"""

from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import bank_match, services
from .arabic import latin_digits
from .models import Enrollment, Payment, PendingTransfer
from .permissions import ADMIN, FINANCE, RolePermission
from .serializers import PaymentCreateSerializer, PaymentSerializer, PendingTransferSerializer, ReceiptSerializer, money

MAX_REJECTED = 200


def waiting(queryset=None):
    return (PendingTransfer.objects if queryset is None else queryset).filter(decided_at__isnull=True)


def waiting_totals():
    # One transfer for several brothers and sisters is one line in the bank statement.
    found = waiting().aggregate(alone=Count('id', filter=Q(family__isnull=True)),
                                families=Count('family', distinct=True), amount=Sum('amount'))
    return {'count': found['alone'] + found['families'], 'amount': found['amount'] or Decimal('0')}


# ------------------------------------------------------------ operations

@transaction.atomic
def hold(enrollment, amount, method, reference, notes='', charge=None, user=None, sent_on=None,
         allow_reused_reference=False, attempt=None, slip=''):
    """Record a transfer as waiting. Returns (transfer, whether this attempt had already recorded it)."""
    # The lock payments take, so the balance checked here is the current one.
    enrollment = Enrollment.objects.select_for_update().select_related('student').get(pk=enrollment.pk)
    reference = latin_digits(reference).strip()
    if method == 'cash':
        raise ValidationError({'method': 'النقد يُسجّل دفعة مباشرة، ولا ينتظر التأكيد.'})
    if attempt:
        earlier = PendingTransfer.objects.filter(enrollment=enrollment, attempt=attempt).first()
        if earlier:
            if (earlier.amount, earlier.method, earlier.reference) != (amount, method, reference):
                raise ValidationError({
                    'error': (f'سُجّل من هذه النافذة قبل انقطاع الرد تحويل بمبلغ {earlier.amount:,.0f} ج.س. '
                              'راجعه في المالية، ثم اضغط التسجيل مرة ثانية إن كان هذا تحويلاً آخر.'),
                    'attempt_used': True,
                })
            if slip and not earlier.slip:
                earlier.slip = slip
                earlier.save(update_fields=['slip'])
            return earlier, True
    if not reference:
        raise ValidationError({'reference': 'أدخل رقم العملية: به تجد التحويل في كشف الحساب.'})
    services.check_payment_day(sent_on)
    if not allow_reused_reference:
        services.refuse_used_reference(enrollment, reference)
    if charge is not None and charge.enrollment_id != enrollment.pk:
        raise ValidationError({'charge_id': 'هذه المطالبة لا تخص هذا القيد.'})
    held = waiting(enrollment.pending_transfers).aggregate(s=Sum('amount'))['s'] or Decimal('0')
    room = enrollment.totals()['remaining'] - held
    if amount > room:
        raise ValidationError({'amount': (
            f'المبلغ أكبر من المتبقي بعد التحويلات المنتظرة على هذا القيد ({max(room, Decimal("0")):,.2f}).'
            if held else f'المبلغ أكبر من المتبقي على هذا القيد ({max(room, Decimal("0")):,.2f}).')})
    return PendingTransfer.objects.create(
        enrollment=enrollment, charge=charge, amount=amount, method=method, reference=reference, notes=notes,
        sent_on=sent_on or timezone.localdate(), attempt=attempt, slip=slip, created_by=user,
    ), False


def _locked(transfer):
    """The transfer, or every part of it when it was split between brothers and sisters: decided together."""
    parts = [transfer]
    if transfer.family:
        parts = list(PendingTransfer.objects.filter(family=transfer.family))
        if len(parts) != len(family_parts(transfer)):
            raise ValidationError({'error': 'يشمل هذا التحويل إخوة في مرحلة أخرى، فيؤكده أو يرفضه من يرى المراحل كلها.'})
    # The enrollments first and in one order, as every payment does, then the transfers.
    list(Enrollment.objects.select_for_update().filter(pk__in=[t.enrollment_id for t in parts]).order_by('pk'))
    return list(PendingTransfer.objects.select_for_update().filter(pk__in=[t.pk for t in parts]).order_by('pk'))


def family_parts(transfer):
    """All parts of a split transfer, whichever stages the viewer sees: the bank shows their sum."""
    return PendingTransfer._base_manager.filter(
        family=transfer.family, enrollment__student__school_id=transfer.enrollment.student.school_id)


@transaction.atomic
def confirm(transfer, user):
    """The money is in the account: record it as payments dated the day it was sent. Returns them."""
    parts = _locked(transfer)
    if all(t.payment_id for t in parts):  # a second click, or a retry after a lost reply
        return [t.payment for t in parts]
    if any(t.decided_at for t in parts):
        raise ValidationError({'error': 'سُجّل أن هذا التحويل لم يصل. إن وصل بعد ذلك فسجّله دفعة من ملف الطالب.'})
    payments = [_pay(t, user) for t in parts]
    if transfer.family:
        Payment.objects.filter(pk__in=[p.pk for p in payments]).update(family=transfer.family)
    return payments


def _pay(transfer, user):
    if transfer.family:
        services.refuse_above_owed(transfer.enrollment, transfer.amount)
    charge = transfer.charge
    if charge is not None and charge.amount - charge.discount <= services.charge_paid(charge):
        charge = None  # settled since by another payment: the oldest due takes this one
    payment, _, _ = services.record_payment(
        transfer.enrollment, transfer.amount, method=transfer.method, reference=transfer.reference,
        notes=transfer.notes, charge=charge, user=user, paid_on=transfer.sent_on, slip=transfer.slip,
        # Asked when it was recorded, and of anything recorded after it.
        allow_reused_reference=True,
    )
    transfer.payment, transfer.decided_at, transfer.decided_by = payment, timezone.now(), user
    transfer.save(update_fields=['payment', 'decided_at', 'decided_by'])
    return payment


@transaction.atomic
def reject(transfer, user, reason):
    """The money did not arrive: the transfer stays on record with the reason, and its number is free again."""
    reason = str(reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'اذكر السبب.'})
    for part in _locked(transfer):
        if part.payment_id:
            raise ValidationError({'error': f'أُكّد هذا التحويل من قبل بالإيصال رقم {part.payment.receipt.number}. '
                                            'لإلغائه افتح الإيصال.'})
        if not part.decided_at:
            part.decided_at, part.decided_by, part.reject_reason = timezone.now(), user, reason[:300]
            part.save(update_fields=['decided_at', 'decided_by', 'reject_reason'])
    transfer.refresh_from_db()
    return transfer


# ------------------------------------------------------------------- API

class PendingTransferViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Waiting transfers of every year, oldest first; `status=rejected` lists those that never arrived."""
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, FINANCE)}
    serializer_class = PendingTransferSerializer
    pagination_class = None

    def get_queryset(self):
        qs = PendingTransfer.objects.select_related(
            'enrollment__student', 'enrollment__academic_year', 'enrollment__grade_level', 'enrollment__section',
            'created_by', 'decided_by', 'charge')
        if self.action != 'list':
            return qs
        if self.request.query_params.get('status') == 'rejected':
            return qs.filter(decided_at__isnull=False, payment__isnull=True).order_by('-decided_at')[:MAX_REJECTED]
        return waiting(qs)

    def create(self, request):
        serializer = PaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        transfer, already = hold(
            d['enrollment'], d['amount'], d['method'], d['reference'], notes=d['notes'], charge=d.get('charge'),
            user=request.user, sent_on=d.get('paid_on'), attempt=d.get('attempt'),
            allow_reused_reference=d['allow_reused_reference'], slip=d['slip'],
        )
        return Response({'transfer': PendingTransferSerializer(transfer).data, 'already_recorded': already},
                        status=status.HTTP_200_OK if already else status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'])
    def match(self, request):
        """The waiting transfers beside the bank's statement (`file`). Records nothing."""
        statement = bank_match.Statement(bank_match.read(request.FILES.get('file')))
        transfers = list(waiting(self.get_queryset()))
        found = bank_match.compare(statement, transfers)
        return Response({
            'lines': len(statement.lines), 'start': statement.start, 'end': statement.end,
            'transfers': [{**row, **found[row['id']]} for row in self.get_serializer(transfers, many=True).data],
            'unseen': [{
                'id': p.pk, 'receipt': p.receipt.pk, 'number': p.receipt.number, 'student_name': p.enrollment.student.name,
                'amount': money(p.amount), 'reference': p.reference, 'paid_on': timezone.localdate(p.paid_at),
            } for p in bank_match.unseen(statement)],
        })

    @action(detail=True, methods=['post'])
    def confirm(self, request, pk=None):
        transfer = self.get_object()
        payment = confirm(transfer, request.user)[0]
        return Response({'payment': PaymentSerializer(payment).data, 'receipt': ReceiptSerializer(payment.receipt).data,
                         'family': transfer.family})

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        transfer = reject(self.get_object(), request.user, request.data.get('reason'))
        return Response(self.get_serializer(transfer).data)

