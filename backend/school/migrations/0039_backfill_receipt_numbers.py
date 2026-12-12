from django.db import migrations


def number_receipts(apps, schema_editor):
    """Number each school's existing receipts 1, 2, 3… by payment date, then id."""
    Receipt = apps.get_model('school', 'Receipt')
    receipts = (Receipt.objects.select_related('student')
                .order_by('student__school_id', 'payment__paid_at', 'pk'))
    counters = {}
    for receipt in receipts.iterator():
        school_id = receipt.student.school_id
        counters[school_id] = counters.get(school_id, 0) + 1
        receipt.school_id = school_id
        receipt.number = counters[school_id]
        receipt.save(update_fields=['school', 'number'])


class Migration(migrations.Migration):

    dependencies = [
        ('school', '0038_receipt_number_fields'),
    ]

    operations = [
        migrations.RunPython(number_receipts, migrations.RunPython.noop),
    ]
