"""
Turn off two-step sign-in for an account whose phone is lost:

    manage.py reset_two_factor operator

The account then signs in with its password and sets up a new app. Run it
only after confirming who is asking.
"""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from school.models import TwoFactor


class Command(BaseCommand):
    help = 'Turn off two-step sign-in for one account (lost phone).'

    def add_arguments(self, parser):
        parser.add_argument('username')

    def handle(self, username, **options):
        user = get_user_model().objects.filter(username=username).first()
        if user is None:
            raise CommandError(f'No account named {username!r}.')
        deleted, _ = TwoFactor.objects.filter(user=user).delete()
        self.stdout.write(f'Two-step sign-in {"turned off" if deleted else "was not set up"} for {username}.')
