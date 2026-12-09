"""
Seeds the subject catalog with common subjects of the Sudanese curriculum
and every distinct subject name already typed into the old results
screen. Subjects are only a catalog: which grade studies which subject,
and its marks, is set from the settings screen.
"""

from django.db import migrations

COMMON = [
    'التربية الإسلامية', 'اللغة العربية', 'اللغة الإنجليزية', 'الرياضيات',
    'العلوم', 'الفيزياء', 'الكيمياء', 'الأحياء', 'الجغرافيا', 'التاريخ',
    'الدراسات الاجتماعية', 'الحاسوب', 'التربية الفنية',
]


def forwards(apps, schema_editor):
    Subject = apps.get_model('school', 'Subject')
    SubjectResult = apps.get_model('school', 'SubjectResult')
    order = 0
    for name in COMMON:
        order += 10
        Subject.objects.get_or_create(name=name, defaults={'order': order})
    legacy = SubjectResult.objects.values_list('subject_name', flat=True).distinct()
    for name in sorted({n.strip() for n in legacy if n and n.strip()}):
        order += 10
        Subject.objects.get_or_create(name=name[:100], defaults={'order': order})


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0010_exams'),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
