import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    """
    Removes the single-year fields now that 0008 has moved their data
    into enrollments, charges and payments.
    """

    dependencies = [
        ('school', '0008_migrate_to_enrollments'),
    ]

    operations = [
        migrations.RemoveField(model_name='receipt', name='installment'),
        migrations.AlterField(
            model_name='receipt',
            name='payment',
            field=models.OneToOneField(
                on_delete=django.db.models.deletion.PROTECT, related_name='receipt', to='school.payment'
            ),
        ),
        migrations.DeleteModel(name='Installment'),
        migrations.RemoveField(model_name='student', name='academic_level'),
        migrations.RemoveField(model_name='student', name='specialization'),
    ]
