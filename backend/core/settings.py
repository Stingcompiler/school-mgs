"""
Django settings for سبورة المقرن (Sabourat Al-Mogran), the school management platform.
Development uses SQLite; production reads DATABASE_URL and SITE_HOSTS from the environment.
"""

import os
import dj_database_url
from pathlib import Path
from datetime import timedelta

BASE_DIR = Path(__file__).resolve().parent.parent

# Security settings - read from environment with development fallbacks
def _load_secret_key():
    """
    SECRET_KEY signs the login tokens, so it must never be a value that is
    published in the repository. Use the environment variable when set;
    otherwise generate a random key once and keep it in an untracked file.
    """
    key = os.environ.get('SECRET_KEY')
    if key:
        return key
    key_file = BASE_DIR / '.secret_key'
    try:
        key = key_file.read_text().strip()
    except OSError:
        key = ''
    if not key:
        from django.core.management.utils import get_random_secret_key
        key = get_random_secret_key()
        try:
            key_file.write_text(key)
            os.chmod(key_file, 0o600)
        except OSError:
            pass  # read-only filesystem: key lasts for this process only
    return key


SECRET_KEY = _load_secret_key()
# Off unless asked for: a server started without its env file must not
# serve debug pages or drop the Secure flag on cookies.
DEBUG = os.environ.get('DEBUG', 'false').lower() == 'true'

# Allowed hosts
ALLOWED_HOSTS = ['localhost', '127.0.0.1']

# Extra domains served over HTTPS, comma separated (e.g. on a VPS:
# SITE_HOSTS=sabouramogran.stingdev.pro). Added to hosts, CORS and CSRF below.
SITE_HOSTS = [h.strip() for h in os.environ.get('SITE_HOSTS', '').split(',') if h.strip()]
ALLOWED_HOSTS += SITE_HOSTS

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    # Third party
    'rest_framework',
    'rest_framework_simplejwt',
    'corsheaders',
    # Local apps
    'school',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',  # Serve static files in production
    'corsheaders.middleware.CorsMiddleware',
    'school.tenancy.CurrentSchoolMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'core.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'frontend_build'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'core.wsgi.application'

# Database - PostgreSQL via DATABASE_URL (production) or SQLite (local)
DATABASES = {
    'default': dj_database_url.config(
        default=f'sqlite:///{BASE_DIR / "db.sqlite3"}',
        conn_max_age=600,
        conn_health_checks=True,
    )
}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'ar'
TIME_ZONE = 'Africa/Khartoum'
USE_I18N = True
USE_TZ = True

# Static files configuration
STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

# Uploads (school logos and covers). On the server they live outside the
# release directories and Caddy serves them directly.
MEDIA_URL = '/media/'
MEDIA_ROOT = Path(os.environ.get('MEDIA_ROOT') or BASE_DIR / 'media')
# Message attachments: never under a public URL, sent only through the API
# after a permission check. On the server: /opt/stingacademy/private_media.
PRIVATE_MEDIA_ROOT = Path(os.environ.get('PRIVATE_MEDIA_ROOT') or MEDIA_ROOT.parent / 'private_media')
FILE_UPLOAD_MAX_MEMORY_SIZE = 3 * 1024 * 1024
DATA_UPLOAD_MAX_MEMORY_SIZE = 4 * 1024 * 1024
STATICFILES_DIRS = [
    BASE_DIR / 'frontend_build',
]

# Built files carry a hash of their content in the name (Vite's name-hash.js,
# Django's name.hash.js), so a browser keeps them without asking again.
WHITENOISE_IMMUTABLE_FILE_TEST = r'/assets/[^/]+-[\w-]{8}\.\w+$|\.[0-9a-f]{12}\.\w+$'

# Use WhiteNoise for serving static files in production
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# CORS settings
CORS_ALLOWED_ORIGINS = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:8000',
    'http://127.0.0.1:8000',
]
CORS_ALLOWED_ORIGINS += [f'https://{h}' for h in SITE_HOSTS]
CORS_ALLOW_CREDENTIALS = True

# CSRF trusted origins for production
CSRF_TRUSTED_ORIGINS = [f'https://{h}' for h in SITE_HOSTS]

# REST Framework settings
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'school.authentication.CookieJWTAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'EXCEPTION_HANDLER': 'school.exceptions.exception_handler',
}

# JWT Settings - HttpOnly Cookies
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=60),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': False,
    'AUTH_COOKIE': 'access_token',
    'AUTH_COOKIE_SECURE': not DEBUG,  # True in production (HTTPS)
    'AUTH_COOKIE_HTTP_ONLY': True,
    'AUTH_COOKIE_PATH': '/',
    # The frontend is served from this same origin, so the auth cookies never
    # need to travel on cross-site requests. 'Lax' blocks cross-site POSTs
    # (CSRF) from carrying the session.
    'AUTH_COOKIE_SAMESITE': 'Lax',
}

# Cookie names
ACCESS_TOKEN_COOKIE = 'access_token'
REFRESH_TOKEN_COOKIE = 'refresh_token'

# Production security headers
if not DEBUG:
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = 'DENY'
    SECURE_SSL_REDIRECT = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # The local health check talks plain HTTP to the app.
    SECURE_REDIRECT_EXEMPT = [r'^healthz$']

# Behind a reverse proxy that terminates HTTPS (Caddy on the VPS) and always
# sets X-Forwarded-Proto. Only enable where that is true.
if os.environ.get('TRUST_X_FORWARDED_PROTO', '').lower() == 'true':
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
# The same proxy appends the visitor's address to X-Forwarded-For (used to
# limit failed sign-ins per address, see school/login_guard.py).
TRUST_PROXY_IP = os.environ.get('TRUST_X_FORWARDED_PROTO', '').lower() == 'true'

# ---------------------------------------------------------------- logging
# Without this, Django sends unhandled request errors only to ADMINS by
# email (none are set), so with DEBUG off a 500 left no trace at all.
# Everything goes to stderr, which systemd keeps in the journal.
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {'plain': {'format': '%(levelname)s %(name)s: %(message)s'}},
    'handlers': {'stderr': {'class': 'logging.StreamHandler', 'formatter': 'plain'}},
    'root': {'handlers': ['stderr'], 'level': 'WARNING'},
    'loggers': {
        'django': {'handlers': ['stderr'], 'level': 'WARNING', 'propagate': False},
        # 4xx are logged as warnings there; keep only real failures.
        'django.request': {'handlers': ['stderr'], 'level': 'ERROR', 'propagate': False},
        'school': {'handlers': ['stderr'], 'level': 'INFO', 'propagate': False},
    },
}

# ---------------------------------------------------------------- email
# Password reset emails. Set EMAIL_HOST (and the rest) on the server. Without
# it nothing is sent: locally the whole email is printed (DEBUG); on a server
# only who it was for, since the body holds working password links.
EMAIL_HOST = os.environ.get('EMAIL_HOST', '')
if EMAIL_HOST:
    EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
    EMAIL_PORT = int(os.environ.get('EMAIL_PORT', '587'))
    EMAIL_HOST_USER = os.environ.get('EMAIL_HOST_USER', '')
    EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_HOST_PASSWORD', '')
    EMAIL_USE_SSL = EMAIL_PORT == 465
    EMAIL_USE_TLS = not EMAIL_USE_SSL
    EMAIL_TIMEOUT = 15
elif DEBUG:
    EMAIL_BACKEND = 'django.core.mail.backends.console.EmailBackend'
else:
    EMAIL_BACKEND = 'school.emails.NotSentBackend'
DEFAULT_FROM_EMAIL = os.environ.get('DEFAULT_FROM_EMAIL') or os.environ.get('EMAIL_HOST_USER') or 'no-reply@localhost'

# Reset links are valid for one hour.
PASSWORD_RESET_TIMEOUT = 60 * 60

# Address of the site used in emailed links, e.g. https://sabouramogran.stingdev.pro
SITE_URL = os.environ.get('SITE_URL', '').rstrip('/')

# The platform's name, used in emails.
PLATFORM_NAME = os.environ.get('PLATFORM_NAME', 'سبورة المقرن')
