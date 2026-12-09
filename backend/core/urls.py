"""
URL configuration for Al-Najah School Management System.
"""

from django.contrib import admin
from django.conf import settings
from django.db import connection
from django.http import JsonResponse
from django.urls import path, include, re_path
from django.views.generic import TemplateView


def healthz(request):
    """For the deploy script and monitoring: the app answers and the database is reachable."""
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1')
    return JsonResponse({'status': 'ok'})


urlpatterns = [
    path('healthz', healthz),
    path('admin/', admin.site.urls),
    path('api/', include('school.urls')),
]

# Uploads: Caddy serves them in production; the dev server does locally.
if settings.DEBUG:
    from django.conf.urls.static import static
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

urlpatterns.append(re_path(r'^(?!media/).*$', TemplateView.as_view(template_name='index.html')))
