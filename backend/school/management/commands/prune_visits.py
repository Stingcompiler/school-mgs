from django.core.management.base import BaseCommand

from school.analytics import prune


class Command(BaseCommand):
    help = 'Delete visitor statistics older than --days (default 400).'

    def add_arguments(self, parser):
        parser.add_argument('--days', type=int, default=400)

    def handle(self, *args, **options):
        self.stdout.write(f'Deleted {prune(options["days"])} visits.')
