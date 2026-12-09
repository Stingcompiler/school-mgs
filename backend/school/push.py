"""
Web Push for the portal: a notification when the school answers.

The VAPID key pair is derived from SECRET_KEY, so there is no extra secret
to install on the server. If SECRET_KEY changes, the key changes too:
subscriptions made for the old key are dropped and browsers subscribe again
on their next visit (the key id tells them apart).
"""
import base64
import hashlib
import hmac
import json
import logging
from functools import lru_cache
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from django.conf import settings
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from .models import PushSubscription
from .portal import PortalView

logger = logging.getLogger(__name__)

# Only the browsers' own push services: the server posts to these URLs, so
# anything else (an internal address, say) is refused.
PUSH_HOSTS = ('.googleapis.com', '.mozilla.com', '.push.apple.com', '.notify.windows.com')
# The header colour of each school theme (frontend/src/lib/schoolThemes.js, "dark").
THEME_COLORS = {'green': '#14532d', 'blue': '#1e3a8a', 'teal': '#134e4a', 'indigo': '#312e81',
                'maroon': '#7f1d1d', 'orange': '#7c2d12'}
_P256_ORDER = int('FFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551', 16)


def _b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


@lru_cache(maxsize=4)
def _keys(secret):
    seed = hmac.new(secret.encode(), b'portal-web-push-vapid', hashlib.sha256).digest()
    private = ec.derive_private_key(int.from_bytes(seed, 'big') % (_P256_ORDER - 1) + 1, ec.SECP256R1())
    public = private.public_key().public_bytes(serialization.Encoding.X962,
                                               serialization.PublicFormat.UncompressedPoint)
    pem = private.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption()).decode()
    return pem, _b64(public), hashlib.sha256(public).hexdigest()[:16]


def public_key():
    _, key, key_id = _keys(settings.SECRET_KEY)
    return key, key_id


def _contact():
    site = settings.SITE_URL or f'https://{settings.ALLOWED_HOSTS[-1]}'
    return site if site.startswith('https://') else 'https://localhost'


def valid_endpoint(url):
    parts = urlsplit(url or '')
    host = (parts.hostname or '').lower()
    return parts.scheme == 'https' and any(host.endswith(h) or host == h.lstrip('.') for h in PUSH_HOSTS)


def notify(account, title, body, url):
    """Send to every browser of this account; forget the ones that are gone."""
    subs = list(PushSubscription.objects.filter(school=account.school, account=account))
    if not subs:
        return 0
    from pywebpush import WebPushException, webpush
    from py_vapid import Vapid

    pem, _, key_id = _keys(settings.SECRET_KEY)
    vapid = Vapid.from_pem(pem.encode())
    payload = json.dumps({'title': title, 'body': body, 'url': url}, ensure_ascii=False)
    sent = 0
    for sub in subs:
        if sub.key_id != key_id:
            sub.delete()
            continue
        try:
            webpush({'endpoint': sub.endpoint, 'keys': {'p256dh': sub.p256dh, 'auth': sub.auth}},
                    payload, vapid_private_key=vapid, vapid_claims={'sub': _contact()}, ttl=86400, timeout=5)
            sent += 1
        except WebPushException as exc:
            status = getattr(exc.response, 'status_code', None)
            if status in (401, 403, 404, 410):
                sub.delete()
            else:
                logger.warning('Push failed (%s) for subscription %s', status, sub.pk)
        except Exception:
            logger.exception('Push failed for subscription %s', sub.pk)
    return sent


class PortalPushView(PortalView):
    """GET: the server key and whether this browser is subscribed. POST: subscribe. DELETE: unsubscribe."""

    def get(self, request):
        key, key_id = public_key()
        endpoint = request.query_params.get('endpoint')
        subscribed = bool(endpoint) and PushSubscription.objects.filter(
            account=request.portal_account, endpoint=endpoint, key_id=key_id).exists()
        return Response({'key': key, 'subscribed': subscribed})

    def post(self, request):
        account = request.portal_account
        endpoint = request.data.get('endpoint')
        keys = request.data.get('keys') or {}
        if not valid_endpoint(endpoint) or not keys.get('p256dh') or not keys.get('auth'):
            raise ValidationError({'error': 'هذا المتصفح لا يدعم الإشعارات.'})
        if len(keys['p256dh']) > 200 or len(keys['auth']) > 100 or len(endpoint) > 500:
            raise ValidationError({'error': 'بيانات الاشتراك غير صالحة.'})
        _, key_id = public_key()
        PushSubscription.objects.filter(endpoint=endpoint).delete()  # a browser belongs to one account
        PushSubscription.objects.create(school=account.school, account=account, endpoint=endpoint,
                                        p256dh=keys['p256dh'], auth=keys['auth'], key_id=key_id)
        # Keep the list small: the last 10 browsers of an account.
        old = PushSubscription.objects.filter(account=account).order_by('-created_at').values_list('pk', flat=True)[10:]
        PushSubscription.objects.filter(pk__in=list(old)).delete()
        return Response({'subscribed': True}, status=201)

    def delete(self, request):
        PushSubscription.objects.filter(account=request.portal_account,
                                        endpoint=request.data.get('endpoint')).delete()
        return Response(status=204)


def manifest(request, slug):
    """Web app manifest for one school's portal, so it can be added to the home screen."""
    from django.http import JsonResponse
    from django.shortcuts import get_object_or_404
    from .models import School
    from .portal import _school_info

    school = get_object_or_404(School, slug=slug, is_active=True)
    info = _school_info(school)
    color = THEME_COLORS.get(info['theme'], THEME_COLORS['green'])
    icons = [{'src': f'/static/icons/portal-{n}.png', 'sizes': f'{n}x{n}', 'type': 'image/png', 'purpose': 'any'}
             for n in (192, 512)]
    icons.append({'src': '/static/icons/portal-maskable-512.png', 'sizes': '512x512', 'type': 'image/png',
                  'purpose': 'maskable'})
    data = {
        'id': f'/portal/{school.slug}/',
        'name': f'{school.name} · بوابة أولياء الأمور',
        'short_name': school.name[:12],
        'lang': 'ar', 'dir': 'rtl',
        'start_url': f'/portal/{school.slug}/home',
        'scope': f'/portal/{school.slug}/',
        'display': 'standalone',
        'background_color': '#ffffff',
        'theme_color': color,
        'icons': icons,
    }
    response = JsonResponse(data, json_dumps_params={'ensure_ascii': False})
    response['Content-Type'] = 'application/manifest+json'
    response['Cache-Control'] = 'public, max-age=3600'
    return response
