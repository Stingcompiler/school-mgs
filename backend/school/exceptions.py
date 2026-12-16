import logging
from decimal import InvalidOperation

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import DataError, IntegrityError
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)

# What the database or Decimal raise on a value the user sent that cannot be
# stored or compared: an id that is not a number (?grade=abc), a malformed
# date (?from=2026-13-01), "NaN" as an amount, a number too long for its
# column. These were server errors; they are the sender's mistake.
BAD_INPUT = (ValueError, DjangoValidationError, InvalidOperation, DataError)


def exception_handler(exc, context):
    """A database uniqueness clash or an unusable value becomes a 400, not a server error."""
    if isinstance(exc, IntegrityError):
        return Response({'error': 'تتعارض هذه البيانات مع سجل موجود.'}, status=status.HTTP_400_BAD_REQUEST)
    if isinstance(exc, BAD_INPUT):
        # Logged with the traceback, so a real bug that raises one of these
        # still shows up in the journal.
        logger.warning('Bad input on %s', context['request'].get_full_path(), exc_info=exc)
        return Response(
            {'error': 'بعض القيم المرسلة غير صالحة. راجع الأرقام والتواريخ ثم أعد المحاولة.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return drf_exception_handler(exc, context)
