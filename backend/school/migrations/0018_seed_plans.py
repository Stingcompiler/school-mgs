import datetime

from django.db import migrations

# Prices start at 0: the platform owner sets them from the operations console.
PLANS = [
    # (name, max_students, max_staff, description, order)
    ('الأساسية', 300, 10, 'مدرسة صغيرة أو مرحلة واحدة', 10),
    ('المتقدمة', 1000, 30, 'مدرسة متوسطة بعدة مراحل', 20),
    ('المؤسسات', None, None, 'بلا حدود للطلاب أو الموظفين', 30),
]


def forwards(apps, schema_editor):
    Plan = apps.get_model('school', 'Plan')
    School = apps.get_model('school', 'School')
    Subscription = apps.get_model('school', 'Subscription')
    plans = [
        Plan.objects.create(name=name, max_students=students, max_staff=staff, description=desc, order=order)
        for name, students, staff, desc, order in PLANS
    ]
    today = datetime.date.today()
    first = School.objects.order_by('id').first()
    for school in School.objects.all():
        if school == first:
            # The platform owner's own school: never expires.
            Subscription.objects.create(school=school, plan=plans[-1], is_trial=False,
                                        complimentary=True, period_end=today)
        else:
            Subscription.objects.create(school=school, plan=plans[0], is_trial=True,
                                        period_end=today + datetime.timedelta(days=30))


def backwards(apps, schema_editor):
    apps.get_model('school', 'Subscription').objects.all().delete()
    apps.get_model('school', 'Plan').objects.all().delete()


class Migration(migrations.Migration):
    dependencies = [('school', '0017_subscriptions')]
    operations = [migrations.RunPython(forwards, backwards)]
