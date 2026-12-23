"""
Students who join after the year began.

The date they joined is kept on the enrollment. No instalment falls due
before it, and tuition may cover only the months that were left: always when
the owner chose so for the school, or for one student by hand. Books,
uniform and the other fees stay whole.

A charge changed this way keeps the plan's own amount and date beside the
new ones, so the figures can be worked out again at any time and discounts
stay apart from them.
"""

from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Sum
from rest_framework import serializers, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import services
from .arabic import as_bool
from .models import Charge, Enrollment, PaymentAllocation
from .permissions import ADMIN, FINANCE, REGISTRAR, RolePermission

AUTO = object()  # count the months from the date
CENT = Decimal('0.01')


def months_between(start, end):
    """Calendar months from `start` to `end`, both counted."""
    return (end.year - start.year) * 12 + end.month - start.month + 1


def check_date(year, joined_on):
    if not year.start_date <= joined_on <= year.end_date:
        raise ValidationError({'joined_on': f'تاريخ الالتحاق خارج عام {year.name} '
                                            f'({year.start_date:%Y/%m/%d} إلى {year.end_date:%Y/%m/%d}). راجع التاريخ.'})
    return joined_on


def set_terms(enrollment, joined_on, months):
    """Put the date and the months of tuition on the enrollment (not saved). `months` None: the whole year."""
    year = enrollment.academic_year
    whole = months_between(year.start_date, year.end_date)
    if joined_on is None:
        months = None
    else:
        check_date(year, joined_on)
        if months is AUTO:
            months = months_between(joined_on, year.end_date)
    if months is not None and not 1 <= months <= whole:
        raise ValidationError({'months': f'عدد الأشهر من 1 إلى {whole}.'})
    enrollment.joined_on = joined_on
    enrollment.fee_months = None if months in (None, whole) else months
    enrollment.year_months = None if enrollment.fee_months is None else whole


def share(enrollment, amount):
    """The part of a tuition amount for the months left, to the nearest 100 pounds (small amounts: 1 pound)."""
    if not enrollment.fee_months:
        return amount
    step = Decimal(100) if amount >= 10000 else Decimal(1)
    part = amount * enrollment.fee_months / enrollment.year_months
    return min(amount, max(step, (part / step).quantize(Decimal(1), ROUND_HALF_UP) * step))


def terms_of(enrollment, kind, amount, due_date):
    """What a charge of the plan becomes for this student: the fields of Charge."""
    new = share(enrollment, amount) if kind == 'tuition' else amount
    late = bool(enrollment.joined_on and due_date and due_date < enrollment.joined_on)
    return {
        'amount': new, 'plan_amount': None if new == amount else amount,
        'due_date': enrollment.joined_on if late else due_date, 'plan_due_date': due_date if late else None,
    }


@transaction.atomic
def change(enrollment, joined_on, months, preview=False):
    """
    Record or correct when a student joined and work their charges out again.
    A discount keeps its share of the charge. Refused when a family already
    paid more on an instalment than it becomes. Returns each charge as it was
    and as it is; with `preview` nothing is saved.
    """
    # Same lock as record_payment, so no payment lands in between.
    enrollment = Enrollment.objects.select_for_update(of=('self',)).select_related('academic_year').get(pk=enrollment.pk)
    if enrollment.status != Enrollment.STATUS_ACTIVE:
        raise ValidationError({'error': 'القيد مغلق، فلا يتغير تاريخ الالتحاق.'})
    set_terms(enrollment, joined_on, months)
    charges = list(Charge.objects.select_for_update().filter(enrollment=enrollment))
    paid = dict(PaymentAllocation.objects.filter(charge__in=charges).order_by().values('charge')
                .annotate(s=Sum('amount')).values_list('charge', 's'))
    rows = []
    for c in charges:
        before = {'net': c.net_amount, 'due_date': c.due_date}
        new = terms_of(enrollment, c.kind, c.plan_amount or c.amount, c.plan_due_date or c.due_date)
        discount = (c.discount * new['amount'] / c.amount).quantize(CENT, ROUND_HALF_UP)
        if new['amount'] - discount < paid.get(c.pk, 0):
            raise ValidationError({'error': (
                f'دُفع من «{c.description}» {paid[c.pk]:,.0f} ج.س، وهو أكثر من قيمته الجديدة '
                f"{new['amount'] - discount:,.0f} ج.س. اترك الرسوم كاملة هنا، ثم اخصم الفرق من قسط لم يُدفع.")})
        for field, value in new.items():
            setattr(c, field, value)
        c.discount = discount
        rows.append({'id': c.pk, 'description': c.description, 'kind': c.kind, 'before': before,
                     'after': {'net': c.net_amount, 'due_date': c.due_date}})
    if not preview:
        enrollment.save(update_fields=['joined_on', 'fee_months', 'year_months', 'updated_at'])
        Charge.objects.bulk_update(charges, ['amount', 'plan_amount', 'due_date', 'plan_due_date', 'discount'])
        services.release_uniform_and_books(enrollment)
    whole = months_between(enrollment.academic_year.start_date, enrollment.academic_year.end_date)
    return {
        'joined_on': joined_on, 'months': enrollment.fee_months or whole, 'year_months': whole, 'charges': rows,
        'before': sum((r['before']['net'] for r in rows), Decimal('0')),
        'after': sum((r['after']['net'] for r in rows), Decimal('0')),
    }


class JoiningInput(serializers.Serializer):
    """`months` left out: counted from the date. None: the whole year's tuition."""
    joined_on = serializers.DateField(allow_null=True)
    months = serializers.IntegerField(required=False, allow_null=True)
    preview = serializers.BooleanField(required=False, default=False)


class LateJoinersView(views.APIView):
    """Whether tuition covers only the months left when a student joins late: the owner's choice for the school."""
    permission_classes = [RolePermission]
    role_map = {'get': (ADMIN, REGISTRAR, FINANCE), 'patch': (ADMIN,)}
    owner_only = 'writes'

    def get(self, request):
        return Response({'by_month': request.school.late_joiners_by_month})

    def patch(self, request):
        school = request.school
        school.late_joiners_by_month = as_bool(request.data.get('by_month'))
        school.save(update_fields=['late_joiners_by_month'])
        return self.get(request)
