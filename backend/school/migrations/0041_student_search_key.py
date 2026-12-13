from django.db import migrations, models

from school.arabic import digits_only, normalize


def fill_search_keys(apps, schema_editor):
    # Same key as Student.build_search_key; the historical model has no methods.
    Student = apps.get_model('school', 'Student')
    batch = []
    for s in Student.objects.all().only('pk', 'name', 'parent_name', 'student_code', 'parent_phone', 'phone').iterator():
        s.search_key = '|'.join([normalize(s.name), normalize(s.parent_name), normalize(s.student_code),
                                 digits_only(s.parent_phone), digits_only(s.phone)])[:600]
        batch.append(s)
        if len(batch) >= 500:
            Student.objects.bulk_update(batch, ['search_key'])
            batch = []
    if batch:
        Student.objects.bulk_update(batch, ['search_key'])


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0040_receipt_number_required'),
    ]

    operations = [
        migrations.AddField(
            model_name='student',
            name='search_key',
            field=models.CharField(blank=True, editable=False, max_length=600),
        ),
        migrations.RunPython(fill_search_keys, migrations.RunPython.noop),
    ]
