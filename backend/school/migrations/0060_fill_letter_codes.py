from django.db import migrations

from school.verify import new_code


def fill(apps, schema_editor):
    """Papers issued before get a code too, so a reprint can be checked."""
    letters = apps.get_model('school', 'StudentLetter')._base_manager
    for pk in letters.filter(code=None).values_list('pk', flat=True):
        letters.filter(pk=pk).update(code=new_code())


class Migration(migrations.Migration):
    dependencies = [('school', '0059_letter_code')]
    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
