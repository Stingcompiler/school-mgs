from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0037_school_page_stages_group'),
    ]

    operations = [
        migrations.AddField(
            model_name='receipt',
            name='school',
            field=models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT,
                                    related_name='+', to='school.school'),
        ),
        migrations.AddField(
            model_name='receipt',
            name='number',
            field=models.PositiveIntegerField(editable=False, null=True),
        ),
    ]
