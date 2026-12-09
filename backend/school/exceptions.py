from django.db import IntegrityError
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler


def exception_handler(exc, context):
    """A database uniqueness clash becomes a 400, not a server error."""
    if isinstance(exc, IntegrityError):
        return Response({'error': 'تتعارض هذه البيانات مع سجل موجود.'}, status=status.HTTP_400_BAD_REQUEST)
    return drf_exception_handler(exc, context)
