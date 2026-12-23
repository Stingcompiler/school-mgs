"""
Counting the cash box.

Each count keeps the running totals of every cash entry in the books at that
moment. The next count expects what was counted then, plus how those totals
have moved since. So an entry counts once whenever it was typed in, whatever
its date says, and voiding an old one (the money was given back) shows too.

Transfers never enter the box and are told apart: a pound in the bank app
and a pound in the box are not worth the same.
"""

from decimal import Decimal

from django.db import transaction
from django.db.models import F, Sum
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import exports
from .finance_views import user_name
from .models import CashCount, CashMove, ExamRemittance, Expense, Payment, PayrollLine, PayrollRun, SalaryAdvance, School
from .permissions import ADMIN, FINANCE, RolePermission
from .section_views import _get
from .serializers import money
from .tenancy import current_school, viewing_stages

ZERO = Decimal('0')
SIGNS = {'fees': 1, 'moved_in': 1, 'expenses': -1, 'salaries': -1, 'advances': -1, 'exam_fees': -1, 'moved_out': -1}
MAX_COUNTS = 60


def _sum(queryset, field='amount'):
    return queryset.aggregate(s=Sum(field))['s'] or ZERO


def book():
    """The totals of all cash in and out recorded so far; `transfers` is what came in outside the box."""
    with viewing_stages(None):  # one box for the school, whichever stage is on screen
        payments = Payment.objects.filter(voided_at__isnull=True)
        moves = CashMove.objects.filter(voided_at__isnull=True)
        return {
            'fees': _sum(payments.filter(method='cash')),
            'transfers': _sum(payments.exclude(method='cash')),
            'expenses': _sum(Expense.objects.filter(voided_at__isnull=True, method='cash')),
            'advances': _sum(SalaryAdvance.objects.filter(method='cash')),
            'salaries': _sum(
                PayrollLine.objects.filter(run__status=PayrollRun.STATUS_PAID, run__paid_method='cash'),
                F('base_salary') + F('allowances') - F('deductions') - F('advance_deduction')),
            'exam_fees': _sum(ExamRemittance.objects.filter(voided_at__isnull=True, method='cash')),
            'moved_in': _sum(moves.filter(kind__in=CashMove.IN)),
            'moved_out': _sum(moves.exclude(kind__in=CashMove.IN)),
        }


def last_count():
    return CashCount.objects.filter(voided_at__isnull=True).order_by('-pk').first()


def position():
    """(last count, the books now, what moved since, what the box should hold); no expectation before a first count."""
    last, now = last_count(), book()
    if last is None:
        return None, now, None, None
    moved = {key: value - Decimal(last.book.get(key, '0')) for key, value in now.items()}
    return last, now, moved, last.counted + sum(sign * moved[key] for key, sign in SIGNS.items())


# ------------------------------------------------------------ operations

def lock():
    School.objects.select_for_update().get(pk=current_school().pk)


@transaction.atomic
def count(user, counted, expected, note=''):
    """`expected` is what the cashier was shown: if the books moved since, they look again before saving."""
    lock()
    last, now, moved, should_be = position()
    if expected != should_be:
        raise ValidationError({
            'error': 'سُجّلت حركة نقدية بعد المقارنة، فتغيّر المبلغ المتوقع. قارن من جديد ثم احفظ.', 'changed': True})
    if should_be is not None and counted != should_be and not note:
        raise ValidationError({'note': 'اكتب سبب الفرق، أو «غير معروف» إن لم تجده.'})
    return CashCount.objects.create(
        opening=last and last.counted, expected=should_be, counted=counted, note=note, counted_by=user,
        moved=moved and {key: money(value) for key, value in moved.items()},
        book={key: money(value) for key, value in now.items()},
    )


@transaction.atomic
def move(user, attempt=None, **data):
    lock()
    earlier = CashMove.objects.filter(attempt=attempt).first() if attempt else None
    return earlier or CashMove.objects.create(created_by=user, attempt=attempt, **data)


@transaction.atomic
def void(record, user, reason):
    """Taken back with a reason and kept on record. Of the counts, only the last: later ones start from it."""
    reason = str(reason or '').strip()
    if not reason:
        raise ValidationError({'reason': 'اذكر سبب الإلغاء.'})
    lock()
    record.refresh_from_db()
    if record.voided_at:
        raise ValidationError({'error': 'أُلغي من قبل. حدّث الصفحة.'})
    if isinstance(record, CashCount) and record != last_count():
        raise ValidationError({'error': 'لا يُلغى إلا آخر عدّ، لأن ما بعده بُني عليه.'})
    record.voided_at, record.voided_by, record.void_reason = timezone.now(), user, reason[:300]
    record.save(update_fields=['voided_at', 'voided_by', 'void_reason'])
    return record


# ------------------------------------------------------------------- API

class CashCountSerializer(serializers.ModelSerializer):
    counted_by = serializers.SerializerMethodField()
    voided_by = serializers.SerializerMethodField()
    difference = serializers.SerializerMethodField()

    class Meta:
        model = CashCount
        fields = ['id', 'counted_at', 'counted_by', 'opening', 'moved', 'expected', 'counted', 'difference', 'note',
                  'voided_at', 'voided_by', 'void_reason']

    def get_difference(self, obj):
        return None if obj.difference is None else money(obj.difference)

    def get_counted_by(self, obj):
        return user_name(obj.counted_by)

    def get_voided_by(self, obj):
        return user_name(obj.voided_by)


class CashMoveSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source='get_kind_display', read_only=True)
    is_in = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()

    class Meta:
        model = CashMove
        fields = ['id', 'kind', 'kind_display', 'is_in', 'amount', 'note', 'attempt', 'created_at', 'created_by',
                  'voided_at', 'void_reason']
        read_only_fields = ['created_at', 'voided_at', 'void_reason']
        extra_kwargs = {'attempt': {'write_only': True}}

    def get_is_in(self, obj):
        return obj.kind in CashMove.IN

    def get_created_by(self, obj):
        return user_name(obj.created_by)

    def validate(self, attrs):
        attrs['note'] = attrs.get('note', '').strip()
        if attrs['kind'].startswith('other') and not attrs['note']:
            raise ValidationError({'note': 'اكتب من أين جاء النقد أو إلى أين ذهب.'})
        return attrs


class CountInput(serializers.Serializer):
    counted = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=ZERO)
    expected = serializers.DecimalField(max_digits=16, decimal_places=2, allow_null=True)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')


class CashViewSet(viewsets.GenericViewSet):
    """The school's one cash box: not for accounts limited to some stages."""
    permission_classes = [RolePermission]
    role_map = {'void_count': (ADMIN,), 'void_move': (ADMIN,), '*': (ADMIN, FINANCE)}
    school_wide = True

    def list(self, request):
        last, _, moved, expected = position()
        moves = CashMove.objects.select_related('created_by').order_by('-pk')
        if last:
            moves = moves.filter(created_at__gt=last.counted_at)
        counts = CashCount.objects.select_related('counted_by', 'voided_by').order_by('-pk')[:MAX_COUNTS]
        return Response({
            'last': last and CashCountSerializer(last).data,
            'moved': moved and {key: money(value) for key, value in moved.items()},
            'expected': None if expected is None else money(expected),
            'moves': CashMoveSerializer(moves[:200], many=True).data,
            'counts': CashCountSerializer(counts, many=True).data,
        })

    @action(detail=False, methods=['post'])
    def count(self, request):
        data = CountInput(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(CashCountSerializer(count(request.user, **data.validated_data)).data, status=201)

    @action(detail=False, methods=['post'])
    def move(self, request):
        data = CashMoveSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(CashMoveSerializer(move(request.user, **data.validated_data)).data, status=201)

    @action(detail=True, methods=['post'])
    def void_count(self, request, pk=None):
        record = void(_get(CashCount, pk, 'هذا العدّ غير موجود.'), request.user, request.data.get('reason'))
        return Response(CashCountSerializer(record).data)

    @action(detail=True, methods=['post'])
    def void_move(self, request, pk=None):
        record = void(_get(CashMove, pk, 'هذه الحركة غير موجودة.'), request.user, request.data.get('reason'))
        return Response(CashMoveSerializer(record).data)

    @action(detail=False)
    def export(self, request):
        """Every count and every movement of the box as an Excel file."""
        return exports.cash(CashCount.objects.select_related('counted_by', 'voided_by').order_by('-pk'),
                            CashMove.objects.select_related('created_by', 'voided_by').order_by('-pk'))
