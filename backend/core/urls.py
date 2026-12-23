"""
URL configuration for سبورة المقرن (Sabourat Al-Mogran).

There is no Django admin site: the operator account is a superuser, and the
admin would show it every school's data. The operator works from the
platform pages; maintenance goes through `manage.py` on the server.
"""

from django.conf import settings
from django.db import connection
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.urls import path, include, re_path
from django.views.generic import RedirectView, TemplateView


def healthz(request):
    """For the deploy script and monitoring: the app answers and the database is reachable."""
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1')
    return JsonResponse({'status': 'ok'})


def portal_service_worker(request):
    """Served from the site root so it may control /portal/."""
    from pathlib import Path
    from django.http import HttpResponse
    body = (Path(__file__).resolve().parent.parent / 'school' / 'portal_sw.js').read_text()
    response = HttpResponse(body, content_type='application/javascript; charset=utf-8')
    response['Cache-Control'] = 'no-cache'
    response['Service-Worker-Allowed'] = '/portal/'
    return response


def app_service_worker(request):
    """Served from the site root so it may control the website and the dashboard."""
    from pathlib import Path
    from django.http import HttpResponse
    body = (Path(__file__).resolve().parent.parent / 'school' / 'app_sw.js').read_text()
    response = HttpResponse(body, content_type='application/javascript; charset=utf-8')
    response['Cache-Control'] = 'no-cache'
    return response


urlpatterns = [
    path('healthz', healthz),
    path('portal-sw.js', portal_service_worker),
    path('app-sw.js', app_service_worker),
    # Browsers ask for the icon at the root; the built one lives under /static/.
    re_path(r'^favicon\.(svg|ico)$', RedirectView.as_view(url='/static/favicon.svg', permanent=True)),
    path('api/', include('school.urls')),
]

# Uploads: Caddy serves them in production; the dev server does locally.
if settings.DEBUG:
    from django.conf.urls.static import static
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

# The app page is never cached by the browser: a new release shows at once, and
# offline the service worker's copy (app_sw.js) is used instead of a stale one.
# A file of an older release is "not found", not this page: the app then reloads.
urlpatterns.append(re_path(r'^(?!media/|static/).*$', never_cache(TemplateView.as_view(template_name='index.html'))))
