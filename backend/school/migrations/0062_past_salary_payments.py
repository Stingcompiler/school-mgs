from django.db import migrations


def fill(apps, schema_editor):
    """Months already marked paid were paid whole: one payment for each salary, as the reports counted them."""
    line_model, payment = apps.get_model('school', 'PayrollLine'), apps.get_model('school', 'SalaryPayment')
    rows = []
    for line in line_model._base_manager.filter(run__status='paid', payments=None).select_related('run'):
        run, net = line.run, line.base_salary + line.allowances - line.deductions - line.advance_deduction
        if net > 0:
            rows.append(payment(line=line, amount=net, method=run.paid_method or 'cash', created_by_id=run.paid_by_id,
                                paid_on=run.paid_on or run.created_at.date()))
    payment._base_manager.bulk_create(rows, batch_size=500)


class Migration(migrations.Migration):
    dependencies = [('school', '0061_salary_payments')]
    operations = [migrations.RunPython(fill, migrations.RunPython.noop)]
