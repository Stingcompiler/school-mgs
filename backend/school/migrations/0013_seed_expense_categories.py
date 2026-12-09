from django.db import migrations

CATEGORIES = [
    'إيجار', 'كهرباء ومياه', 'صيانة', 'قرطاسية ومستلزمات', 'وقود ومولد',
    'ترحيل', 'اتصالات وإنترنت', 'ضيافة ونظافة', 'كتب وزي للبيع', 'أخرى',
]


def forwards(apps, schema_editor):
    ExpenseCategory = apps.get_model('school', 'ExpenseCategory')
    for i, name in enumerate(CATEGORIES, start=1):
        ExpenseCategory.objects.get_or_create(name=name, defaults={'order': i * 10})


class Migration(migrations.Migration):
    dependencies = [('school', '0012_expenses_payroll')]
    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
