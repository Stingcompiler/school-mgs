from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0039_backfill_receipt_numbers'),
    ]

    operations = [
        migrations.AlterField(
            model_name='receipt',
            name='school',
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                    related_name='+', to='school.school'),
        ),
        migrations.AlterField(
            model_name='receipt',
            name='number',
            field=models.PositiveIntegerField(editable=False),
        ),
        migrations.AddConstraint(
            model_name='receipt',
            constraint=models.UniqueConstraint(fields=('school', 'number'), name='receipt_number_per_school'),
        ),
    ]
