"""
Visitor statistics for the platform owner.

Privacy: nothing that identifies a person is stored. The visitor id is a
random value kept in the browser; no IP address is saved; the country is
taken from a trusted proxy header (Cloudflare's CF-IPCountry) when there
is one, otherwise from the browser's time zone.
"""

import datetime
import json
import re
from pathlib import Path
from urllib.parse import urlparse

from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from .models import Visit

TIMEZONE_COUNTRIES = json.loads((Path(__file__).parent / 'timezones.json').read_text())

BOT_RE = re.compile(r'bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python', re.I)

# Model prefixes (from Client Hints or the user agent) -> brand.
BRANDS = [
    (r'^SM-|samsung|galaxy', 'Samsung'), (r'^(Redmi|POCO|M\d{4}|2\d{3}[A-Z0-9]{4,})|xiaomi|\bMi ', 'Xiaomi'),
    (r'^TECNO|tecno', 'Tecno'), (r'^Infinix|infinix', 'Infinix'), (r'^itel|itel', 'itel'),
    (r'^CPH|oppo', 'OPPO'), (r'^RMX|realme', 'realme'), (r'^V\d{4}|vivo', 'vivo'),
    (r'huawei|^[A-Z]{3}-(L|LX|AL|TL)\d', 'Huawei'), (r'honor', 'Honor'), (r'^Pixel', 'Google'),
    (r'nokia|^TA-\d', 'Nokia'), (r'motorola|moto', 'Motorola'), (r'oneplus|^(GM|HD|IN|KB|LE|NE)\d{4}', 'OnePlus'),
    (r'^LM-|\bLG', 'LG'),
]


def parse_device(user_agent, model_hint='', mobile_hint=None):
    ua = user_agent or ''
    if re.search(r'iPad', ua) or (re.search(r'Macintosh', ua) and mobile_hint is True):
        device, os_name, brand, model = 'tablet', 'iPadOS', 'Apple', 'iPad'
    elif re.search(r'iPhone|iPod', ua):
        device, os_name, brand, model = 'mobile', 'iOS', 'Apple', 'iPhone'
    elif 'Android' in ua:
        device = 'mobile' if ('Mobile' in ua or mobile_hint) else 'tablet'
        os_name, brand = 'Android', ''
        found = re.search(r'Android [\d.]+; ([^;)]+?)(?: Build|\))', ua)
        model = model_hint or (found.group(1).strip() if found else '')
        if model in ('K', 'wv'):
            model = model_hint
    else:
        device, brand, model = 'desktop', '', ''
        if 'Windows' in ua:
            os_name = 'Windows'
        elif 'Mac OS X' in ua or 'Macintosh' in ua:
            os_name, brand = 'macOS', 'Apple'
        elif 'CrOS' in ua:
            os_name = 'ChromeOS'
        elif 'Linux' in ua:
            os_name = 'Linux'
        else:
            os_name = 'أخرى'
    if not brand and model:
        brand = next((name for pattern, name in BRANDS if re.search(pattern, model, re.I)), 'أخرى')
    if not brand and os_name == 'Android':
        brand = 'غير معروف'
    if 'Edg/' in ua:
        browser = 'Edge'
    elif 'OPR/' in ua or 'Opera' in ua:
        browser = 'Opera'
    elif 'SamsungBrowser' in ua:
        browser = 'Samsung Internet'
    elif 'Firefox/' in ua or 'FxiOS' in ua:
        browser = 'Firefox'
    elif 'Chrome/' in ua or 'CriOS' in ua:
        browser = 'Chrome'
    elif 'Safari/' in ua:
        browser = 'Safari'
    else:
        browser = 'أخرى'
    return {'device': device, 'os': os_name, 'brand': brand, 'model': model[:50], 'browser': browser}


def country_for(request, time_zone):
    header = (request.headers.get('CF-IPCountry') or '').upper()
    if re.fullmatch(r'[A-Z]{2}', header) and header not in ('XX', 'T1'):
        return header
    return TIMEZONE_COUNTRIES.get(time_zone or '', '')


def referrer_host(referrer, own_host):
    host = urlparse(referrer or '').hostname or ''
    host = host.removeprefix('www.')
    return '' if not host or host == (own_host or '').split(':')[0].removeprefix('www.') else host[:100]


def record(request, data):
    """Store one page view; returns False for bots and bad input."""
    ua = request.headers.get('User-Agent', '')
    if not ua or BOT_RE.search(ua):
        return False
    visitor, session = str(data.get('visitor') or ''), str(data.get('session') or '')
    path = str(data.get('path') or '')
    if not re.fullmatch(r'[0-9a-f-]{8,36}', visitor) or not re.fullmatch(r'[0-9a-f-]{8,36}', session):
        return False
    if not path.startswith('/') or path.startswith('/api/'):
        return False
    # Ids in a path (/dashboard/students/15) are grouped as one page.
    path = re.sub(r'/\d+(?=/|$)', '/:id', path.split('?')[0])[:200]
    mobile = data.get('mobile')
    info = parse_device(ua, str(data.get('model') or '')[:50].strip(), mobile if isinstance(mobile, bool) else None)
    Visit.objects.create(
        visitor_id=visitor, session_id=session, path=path,
        section='dashboard' if path.startswith('/dashboard') or path == '/login' else 'public',
        referrer=referrer_host(str(data.get('referrer') or ''), request.get_host()),
        country=country_for(request, str(data.get('tz') or '')), **info,
    )
    return True


def _top(queryset, field, limit=10, by_views=False):
    order = ('-views', '-visitors') if by_views else ('-visitors', '-views')
    rows = (queryset.exclude(**{field: ''}).values(field)
            .annotate(visitors=Count('visitor_id', distinct=True), views=Count('id'))
            .order_by(*order, field)[:limit])
    return [{'key': r[field], 'visitors': r['visitors'], 'views': r['views']} for r in rows]


def stats(days=30, section=None):
    now = timezone.now()
    start_date = timezone.localdate() - datetime.timedelta(days=days - 1)
    start = timezone.make_aware(datetime.datetime.combine(start_date, datetime.time.min))
    visits = Visit.objects.filter(created_at__gte=start)
    if section:
        visits = visits.filter(section=section)

    def totals(qs):
        return {
            'visitors': qs.values('visitor_id').distinct().count(),
            'sessions': qs.values('session_id').distinct().count(),
            'views': qs.count(),
        }

    today = timezone.make_aware(datetime.datetime.combine(timezone.localdate(), datetime.time.min))
    previous = Visit.objects.filter(created_at__gte=start - datetime.timedelta(days=days), created_at__lt=start)
    if section:
        previous = previous.filter(section=section)

    by_day = {
        r['day']: r for r in visits.annotate(day=TruncDate('created_at')).values('day')
        .annotate(visitors=Count('visitor_id', distinct=True), views=Count('id'))
    }
    daily = []
    for offset in range(days):
        day = start_date + datetime.timedelta(days=offset)
        row = by_day.get(day, {})
        daily.append({'date': day.isoformat(), 'visitors': row.get('visitors', 0), 'views': row.get('views', 0)})

    with_country = visits.exclude(country='')
    return {
        'days': days,
        'totals': totals(visits),
        'previous': totals(previous),
        'today': totals(visits.filter(created_at__gte=today)),
        'live': visits.filter(created_at__gte=now - datetime.timedelta(minutes=5))
                      .values('visitor_id').distinct().count(),
        'daily': daily,
        'countries': _top(with_country, 'country', 50),
        'unknown_country_visitors': visits.filter(country='').values('visitor_id').distinct().count(),
        'devices': _top(visits, 'device'),
        'os': _top(visits, 'os'),
        'brands': _top(visits.filter(device__in=['mobile', 'tablet']), 'brand'),
        'models': _top(visits.exclude(model__in=['', 'iPhone', 'iPad']), 'model'),
        'browsers': _top(visits, 'browser'),
        'pages': _top(visits, 'path', by_views=True),  # shown as page views
        'referrers': _top(visits, 'referrer'),
        'sections': _top(visits, 'section'),
    }


def prune(days=400):
    """Delete visits older than `days` (run from a scheduled task)."""
    cutoff = timezone.now() - datetime.timedelta(days=days)
    return Visit.objects.filter(created_at__lt=cutoff).delete()[0]
