"""
Checking a school's paper by the code printed on it.

Whoever receives a transfer certificate or an enrolment letter types its
code (or scans it) and sees what the school recorded, to compare with the
paper in hand. The code is random and long enough not to be guessed, and
the answer holds only what the comparison needs: no identity number, birth
date, phone or balance. It says the school issued the paper; it is not an
approval by an education authority.
"""

import secrets

from rest_framework import views
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from .arabic import latin_digits

LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'  # no 0/O or 1/I: copied by hand from paper
LENGTH = 10


def new_code():
    return ''.join(secrets.choice(LETTERS) for _ in range(LENGTH))


class VerifyThrottle(AnonRateThrottle):
    # Many phones share one address on the mobile networks.
    scope = 'verify_letter'
    rate = '120/hour'


class VerifyLetterView(views.APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [VerifyThrottle]

    def post(self, request):
        from .models import StudentLetter
        code = ''.join(ch for ch in latin_digits(str(request.data.get('code') or '')).upper() if ch.isalnum())
        # Public: every school's papers, by a code that only the paper carries.
        letter = StudentLetter._base_manager.filter(code=code).first() if len(code) == LENGTH else None
        if letter is None:
            return Response({'error': 'لا توجد ورقة بهذا الرمز. راجع الحروف والأرقام كما هي على الورقة، أو اسأل المدرسة التي أصدرتها.'},
                            status=404)
        data = letter.data
        return Response({
            'code': letter.code, 'kind': letter.kind, 'kind_display': letter.get_kind_display(), 'number': letter.number,
            'school': data['school']['name'], 'student': data['student']['name'], 'class_name': data['class_name'],
            'year': data['year'], 'left_on': letter.left_on, 'addressed_to': letter.addressed_to,
            'issued_at': letter.issued_at, 'voided_at': letter.voided_at,
        })
