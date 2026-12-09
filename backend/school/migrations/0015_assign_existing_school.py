"""
All data that existed before multi-school support belongs to the original
school. Its name can be changed afterwards from the schools screen.
"""

from django.db import migrations

ROOT_MODELS = [
    'Student', 'StaffProfile', 'AcademicYear', 'GradeLevel', 'Subject', 'ExpenseCategory',
    'Expense', 'Employee', 'PayrollRun', 'ContactMessage',
]


def forwards(apps, schema_editor):
    School = apps.get_model('school', 'School')
    school = School.objects.order_by('id').first()
    if school is None:
        school = School.objects.create(name='أكاديمية ستينج الخاصة بنين - بنات', slug='sting')
    for name in ROOT_MODELS:
        apps.get_model('school', name).objects.filter(school__isnull=True).update(school=school)


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0014_schools'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
