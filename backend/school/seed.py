"""Starting data for a new school: grade ladder, subjects, expense categories, current year."""

import datetime

from django.db import transaction
from django.utils import timezone

from .models import AcademicYear, ExpenseCategory, GradeLevel, Stage, Subject

STAGES = ['kg', 'primary', 'intermediate', 'secondary']

GRADES = [
    # (stage, name, order, has_specialization)
    ('kg', 'الروضة الأولى', 1, False),
    ('kg', 'الروضة الثانية', 2, False),
    ('primary', 'الصف الأول الابتدائي', 11, False),
    ('primary', 'الصف الثاني الابتدائي', 12, False),
    ('primary', 'الصف الثالث الابتدائي', 13, False),
    ('primary', 'الصف الرابع الابتدائي', 14, False),
    ('primary', 'الصف الخامس الابتدائي', 15, False),
    ('primary', 'الصف السادس الابتدائي', 16, False),
    ('intermediate', 'الصف الأول المتوسط', 21, False),
    ('intermediate', 'الصف الثاني المتوسط', 22, False),
    ('intermediate', 'الصف الثالث المتوسط', 23, False),
    ('secondary', 'الصف الأول الثانوي', 31, False),
    ('secondary', 'الصف الثاني الثانوي', 32, False),
    ('secondary', 'الصف الثالث الثانوي', 33, True),
]

SUBJECTS = [
    'التربية الإسلامية', 'اللغة العربية', 'اللغة الإنجليزية', 'الرياضيات',
    'العلوم', 'الفيزياء', 'الكيمياء', 'الأحياء', 'الجغرافيا', 'التاريخ',
    'الدراسات الاجتماعية', 'الحاسوب', 'التربية الفنية',
]

EXPENSE_CATEGORIES = [
    'إيجار', 'كهرباء ومياه', 'صيانة', 'قرطاسية ومستلزمات', 'وقود ومولد',
    'ترحيل', 'اتصالات وإنترنت', 'ضيافة ونظافة', 'كتب وزي للبيع', 'أخرى',
]


def current_year_bounds(today=None):
    """Sudanese school years start in July."""
    today = today or timezone.localdate()
    start = today.year if today.month >= 7 else today.year - 1
    return f'{start}-{start + 1}', datetime.date(start, 7, 1), datetime.date(start + 1, 6, 30)


@transaction.atomic
def seed_school(school, stages=None):
    """Grades of the stages the school teaches are active; the others can be activated later."""
    stages = set(stages or STAGES)
    # The built-in stages; those the school doesn't teach stay off until its owner turns them on.
    made = {}
    for kind in STAGES:
        made[kind] = Stage.for_kind(school, kind)
        if made[kind].is_active != (kind in stages):
            made[kind].is_active = kind in stages
            made[kind].save(update_fields=['is_active'])
    GradeLevel.objects.bulk_create([
        GradeLevel(school=school, stage=stage, school_stage=made[stage], name=name, order=order,
                   has_specialization=spec, is_active=stage in stages)
        for stage, name, order, spec in GRADES
    ])
    Subject.objects.bulk_create([
        Subject(school=school, name=name, order=i * 10) for i, name in enumerate(SUBJECTS, start=1)
    ])
    ExpenseCategory.objects.bulk_create([
        ExpenseCategory(school=school, name=name, order=i * 10)
        for i, name in enumerate(EXPENSE_CATEGORIES, start=1)
    ])
    name, start, end = current_year_bounds()
    AcademicYear.objects.create(school=school, name=name, start_date=start, end_date=end, is_current=True)
