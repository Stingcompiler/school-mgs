"""
Slowing down password guessing, and two-step sign-in codes.

Failed sign-ins are counted in the database (not the cache) so the limits
hold across all server processes:
  * 5 failures for one account from one address in 15 minutes;
  * 30 failures from one address in 15 minutes;
  * 100 failures for one account from anywhere in an hour.
A success clears that account's count from that address.

Two-step codes are standard authenticator-app codes (TOTP, RFC 6238:
6 digits, 30 seconds), so Google Authenticator, Microsoft Authenticator
and the like all work. Each code is accepted once.
"""

import base64
import datetime
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from django.conf import settings
from django.utils import timezone

from .models import LoginFailure

WINDOW = datetime.timedelta(minutes=15)
LIMITS = [
    # (key, limit, window)
    ('pair', 5, WINDOW),
    ('ip', 30, WINDOW),
    ('account', 100, datetime.timedelta(hours=1)),
]
BLOCKED_MESSAGE = 'محاولات دخول كثيرة. انتظر 15 دقيقة ثم حاول مرة أخرى.'


def client_ip(request):
    """The visitor's address. Behind the proxy, the address it appended last."""
    forwarded = request.META.get('HTTP_X_FORWARDED_FOR', '')
    if forwarded and getattr(settings, 'TRUST_PROXY_IP', False):
        return forwarded.split(',')[-1].strip()[:64]
    return (request.META.get('REMOTE_ADDR') or '')[:64]


def _keys(identifier, ip):
    account = hashlib.sha256(identifier.strip().lower().encode()).hexdigest()[:32]
    return {'pair': f'p:{account}:{ip}', 'ip': f'i:{ip}', 'account': f'a:{account}'}


def blocked(identifier, ip):
    keys = _keys(identifier, ip)
    now = timezone.now()
    return any(
        LoginFailure.objects.filter(key=keys[name], created_at__gte=now - window).count() >= limit
        for name, limit, window in LIMITS
    )


def record_failure(identifier, ip):
    keys = _keys(identifier, ip)
    LoginFailure.objects.bulk_create([LoginFailure(key=k) for k in keys.values()])
    LoginFailure.objects.filter(created_at__lt=timezone.now() - datetime.timedelta(days=1)).delete()


def clear(identifier, ip):
    LoginFailure.objects.filter(key=_keys(identifier, ip)['pair']).delete()


# ------------------------------------------------------------------ TOTP

def new_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip('=')


def _code(secret, step):
    key = base64.b32decode(secret + '=' * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return f'{value % 1_000_000:06d}'


def verify_code(two_factor, code):
    """True if `code` is valid now (or one step either side) and not used before."""
    code = ''.join(ch for ch in str(code or '') if ch.isdigit())
    if len(code) != 6:
        return False
    now = int(time.time() // 30)
    for step in (now - 1, now, now + 1):
        if step > two_factor.last_step and hmac.compare_digest(_code(two_factor.secret, step), code):
            two_factor.last_step = step
            two_factor.save(update_fields=['last_step'])
            return True
    return False


def provisioning_uri(secret, username):
    issuer = getattr(settings, 'PLATFORM_NAME', None) or 'Sabboura'
    label = quote(f'{issuer}:{username}')
    return f'otpauth://totp/{label}?secret={secret}&issuer={quote(issuer)}&digits=6&period=30'
