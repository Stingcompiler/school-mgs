"""
The part of a student's file that certificate exams ask for: the identity
document and its number, birth date and gender, and the track in the grades
split into tracks (without one, a student gets no track subjects in exams).

Schools enrol children whose papers are still missing, so nothing here is
required to save a student; `missing_data` lists who still lacks what.
"""

import re

from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers

from .arabic import latin_digits
from .models import Enrollment, StaffProfile, Student
from .permissions import effective_role

FIELDS = ('id_document', 'id_number', 'birth_date', 'gender', 'previous_school')
# A cashier does not need the number itself; the people who enrol students
# and register them for exams do.
ID_NUMBER_ROLES = (StaffProfile.ROLE_ADMIN, StaffProfile.ROLE_REGISTRAR, StaffProfile.ROLE_ACADEMIC)
MIN_AGE, MAX_AGE = 2, 80
LABELS = {'id_number': 'رقم الوثيقة', 'birth_date': 'تاريخ الميلاد', 'gender': 'الجنس', 'specialization': 'التخصص'}


def sees_id_number(user):
    return effective_role(user) in ID_NUMBER_ROLES


def clean_id_number(document, value):
    """One spelling per number: Latin digits, capitals, no spaces or dashes."""
    number = re.sub(r'[\s\-–_/.]', '', latin_digits(value)).upper()
    if not number:
        return ''
    # The length is not checked: no official source for it was found.
    if document == Student.ID_NATIONAL and not re.fullmatch(r'[0-9]+', number):
        raise serializers.ValidationError(
            {'id_number': 'الرقم الوطني أرقام فقط. إن كانت الوثيقة جواز سفر أو غيره فغيّر نوع الوثيقة.'})
    return number


def validate_birth_date(value):
    if value is None:
        return value
    today = timezone.localdate()
    if value > today:
        raise serializers.ValidationError('تاريخ الميلاد في المستقبل. راجع السنة.')
    age = today.year - value.year - ((today.month, today.day) < (value.month, value.day))
    if not MIN_AGE <= age <= MAX_AGE:
        raise serializers.ValidationError(f'العمر بهذا التاريخ {age} سنة. راجع سنة الميلاد.')
    return value


def validate_identity(attrs, instance, school):
    """Clean the number in `attrs` and refuse one another student already has."""
    if 'id_number' not in attrs and 'id_document' not in attrs:
        return
    document = attrs.get('id_document', instance.id_document if instance else Student.ID_NATIONAL)
    number = clean_id_number(document, attrs.get('id_number', instance.id_number if instance else ''))
    attrs['id_number'] = number
    if not number:
        return
    # Across the whole school, even for an account limited to some stages.
    twins = Student._base_manager.filter(school=school, id_document=document, id_number=number)
    if instance is not None:
        twins = twins.exclude(pk=instance.pk)
    if twins.exists():
        # Named only when this account may open that student.
        other = Student.objects.filter(pk__in=twins.values('pk')).first()
        who = f'{other.name} ({other.student_code})' if other else 'طالب آخر في المدرسة'
        raise serializers.ValidationError(
            {'id_number': f'هذا الرقم مسجل باسم {who}. راجع الرقم، أو ابحث إن كان الطالب مسجلاً مرتين.'})


def missing_fields(enrollment):
    """What this student's file lacks of what the certificate exams ask for."""
    missing = [field for field in ('id_number', 'birth_date', 'gender') if not getattr(enrollment.student, field)]
    if enrollment.grade_level.has_specialization and enrollment.specialization == 'Gen':
        missing.append('specialization')
    return missing


def missing_data(year):
    """Students enrolled in `year` whose exam data is incomplete, by grade (highest first)."""
    if year is None:
        return {'year': None, 'students': 0, 'grades': []}
    enrolled = Enrollment.objects.filter(academic_year=year, status=Enrollment.STATUS_ACTIVE)
    rows = enrolled.filter(
        Q(student__id_number='') | Q(student__birth_date__isnull=True) | Q(student__gender='')
        | Q(grade_level__has_specialization=True, specialization='Gen')
    ).select_related('student', 'grade_level', 'section').order_by('-grade_level__order', 'student__name')
    grades = {}
    for enrollment in rows:
        student, grade = enrollment.student, enrollment.grade_level
        entry = grades.setdefault(grade.pk, {
            'id': grade.pk, 'name': grade.name, 'has_specialization': grade.has_specialization, 'students': [],
        })
        entry['students'].append({
            'id': student.pk, 'name': student.name, 'student_code': student.student_code,
            'parent_phone': student.parent_phone,
            'id_document': student.id_document, 'id_number': student.id_number,
            'birth_date': student.birth_date, 'gender': student.gender,
            'specialization': enrollment.specialization, 'missing': missing_fields(enrollment),
            'section_name': enrollment.section.name if enrollment.section else '',
        })
    return {'year': year.name, 'students': enrolled.count(), 'grades': list(grades.values())}
