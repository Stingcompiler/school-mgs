"""
Every email the system sends: one branded HTML layout (RTL, works in
Gmail and phone mail apps: tables and inline styles only) plus a plain
text copy for mail apps that don't show HTML.

Failures are logged, never raised: an SMTP outage must not break the
request that triggered the email.
"""

import logging
from urllib.parse import urlparse

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.core.mail.backends.base import BaseEmailBackend
from django.template.loader import render_to_string

logger = logging.getLogger(__name__)


def site_url(request=None):
    if settings.SITE_URL:
        return settings.SITE_URL
    return request.build_absolute_uri('/').rstrip('/') if request is not None else ''


def _text(title, greeting, paragraphs, facts, button_label, button_url, note, school):
    lines = [title, '']
    if greeting:
        lines += [greeting, '']
    lines += [p for p in paragraphs] + ([''] if paragraphs else [])
    lines += [f'{label}: {value}' for label, value in facts] + ([''] if facts else [])
    if button_url:
        lines += [f'{button_label}:', button_url, '']
    if note:
        lines += [note, '']
    lines += ['—', f'{school} · {settings.PLATFORM_NAME}' if school else settings.PLATFORM_NAME]
    return '\n'.join(lines) + '\n'


class NotSentBackend(BaseEmailBackend):
    """
    A server with no SMTP settings. The console backend printed every email,
    password-reset and welcome links included, into the server journal where
    anyone reading logs could use them. This logs only that an email was not
    sent, and to whom.
    """

    def send_messages(self, email_messages):
        for message in email_messages:
            logger.warning('Email not sent (EMAIL_HOST is not set): "%s" to %s',
                           message.subject, ', '.join(message.to))
        return 0


def send(to, subject, *, title, greeting='', paragraphs=(), facts=(), button_label='', button_url='',
         note='', school='', preheader='', request=None):
    """Send one email to a list of addresses. Returns True when the mail server accepted it."""
    to = [address for address in to if address]
    if not to:
        return False
    site = site_url(request)
    facts = [(label, value) for label, value in facts if value not in (None, '')]
    context = {
        'subject': subject, 'title': title, 'greeting': greeting, 'paragraphs': list(paragraphs),
        'facts': facts, 'button_label': button_label, 'button_url': button_url, 'note': note,
        'school': school, 'preheader': preheader or (paragraphs[0] if paragraphs else title),
        'platform': settings.PLATFORM_NAME, 'site': site, 'site_host': urlparse(site).netloc,
        'logo_url': f'{site}/static/icons/apple-touch-icon.png' if site.startswith('https://') else '',
    }
    message = EmailMultiAlternatives(
        f'{subject} · {settings.PLATFORM_NAME}',
        _text(title, greeting, list(paragraphs), facts, button_label, button_url, note, school),
        settings.DEFAULT_FROM_EMAIL, to,
    )
    message.attach_alternative(render_to_string('emails/base.html', context), 'text/html')
    try:
        # 0 means the backend sent nothing (NotSentBackend: no SMTP settings).
        return message.send(fail_silently=False) > 0
    except Exception:  # SMTP down or misconfigured: log it, never tell the requester.
        logger.exception('Could not send email "%s"', subject)
        return False
