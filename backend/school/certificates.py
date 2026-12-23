"""
Certificate exam candidates: which students of a grade were registered with
the authority, their seat numbers and exam centres, and what a file still
lacks. The school picks the grade; the ministry's own form is not reproduced
here (we have not seen it), so the list is for checking and copying from.
"""

from collections import defaultdict

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import exports, student_identity
from .arabic import latin_digits
from .exams import EXCLUDED_STATUSES
from .models import AcademicYear, CertificateCandidate, Enrollment, GradeLevel
from .permissions import ACADEMIC, ADMIN, REGISTRAR, RolePermission
from .section_views import _get

FULL_NAME_PARTS = 4  # the name as it is on the identity document


def candidate_of(enrollment):
    """What is recorded for one student, or None (the parent portal and the student's page)."""
    found = CertificateCandidate.objects.filter(enrollment=enrollment).first()
    return found and {'registered_on': found.registered_on, 'seat_number': found.seat_number, 'center': found.center}


def candidates(grade, year):
    # One who transferred after being registered may still sit the exam under this school's name.
    enrollments = Enrollment.objects.filter(
        ~Q(status__in=EXCLUDED_STATUSES) | Q(status=Enrollment.STATUS_TRANSFERRED, certificate__isnull=False),
        grade_level=grade, academic_year=year).select_related(
        'student', 'section', 'grade_level', 'certificate').order_by('student__name', 'pk')
    rows = []
    for e in enrollments:
        s, c = e.student, getattr(e, 'certificate', None)
        rows.append({
            'enrollment': e.pk, 'student': s.pk, 'name': s.name, 'code': s.student_code,
            'section': e.section.name if e.section else '', 'track': e.specialization if grade.has_specialization else '',
            'gender': s.gender, 'birth_date': s.birth_date, 'id_document': s.get_id_document_display(),
            'id_number': s.id_number, 'previous_school': s.previous_school, 'parent_phone': s.parent_phone,
            'missing': student_identity.missing_fields(e), 'short_name': len(s.name.split()) < FULL_NAME_PARTS,
            'registered_on': c.registered_on if c else None, 'seat_number': c.seat_number if c else '',
            'center': c.center if c else '', 'transferred': e.status == Enrollment.STATUS_TRANSFERRED,
        })
    return rows


class EntrySerializer(serializers.Serializer):
    """One student's change; a key left out stays as it was."""
    enrollment = serializers.PrimaryKeyRelatedField(queryset=Enrollment.objects)
    registered_on = serializers.DateField(required=False, allow_null=True)
    seat_number = serializers.CharField(required=False, allow_blank=True, max_length=30)
    center = serializers.CharField(required=False, allow_blank=True, max_length=150)

    def validate_registered_on(self, value):
        if value and value > timezone.localdate():
            raise ValidationError('تاريخ التسجيل لا يكون في المستقبل.')
        return value

    def validate_seat_number(self, value):
        return ''.join(latin_digits(value).split())


@transaction.atomic
def save(entries, user):
    """Save every entry or none; a seat number belongs to one student of the grade in a year."""
    ids = [e['enrollment'].pk for e in entries]
    if len(set(ids)) != len(ids):
        raise ValidationError({'error': 'الطالب نفسه مكرر في القائمة.'})
    groups = {(e['enrollment'].grade_level_id, e['enrollment'].academic_year_id) for e in entries}
    # Two people saving the same grade wait for each other, so both see every number.
    list(GradeLevel.objects.select_for_update().filter(pk__in={g for g, _ in groups}).order_by('pk'))
    for entry in entries:
        found = CertificateCandidate.objects.filter(enrollment=entry['enrollment']).first() \
            or CertificateCandidate(enrollment=entry['enrollment'])
        for field in ('registered_on', 'seat_number', 'center'):
            if field in entry:
                setattr(found, field, entry[field])
        if found.registered_on or found.seat_number or found.center:
            found.updated_by = user
            found.save()
        elif found.pk:
            found.delete()
    for grade, year in groups:
        holders = defaultdict(list)
        for number, name in CertificateCandidate.objects.filter(
                enrollment__grade_level=grade, enrollment__academic_year=year).exclude(
                seat_number='').values_list('seat_number', 'enrollment__student__name'):
            holders[number].append(name)
        for number, names in holders.items():
            if len(names) > 1:
                raise ValidationError({
                    'error': f"رقم الجلوس {number} مسجل لأكثر من طالب: {'، '.join(names)}. صحّحه ثم احفظ من جديد."})
    return len(entries)


class CertificateViewSet(viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'*': (ADMIN, REGISTRAR, ACADEMIC)}  # who sees identity numbers

    def _chosen(self, request):
        params = request.query_params
        grade = _get(GradeLevel, params.get('grade'), 'اختر الصف.')
        year = _get(AcademicYear, params['year'], 'اختر العام الدراسي.') if params.get('year') \
            else AcademicYear.get_current()
        if year is None:
            raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
        return grade, year

    def list(self, request):
        grade, year = self._chosen(request)
        return Response({'year': year.name, 'grade': {'id': grade.pk, 'name': grade.name,
                                                      'has_specialization': grade.has_specialization},
                         'students': candidates(grade, year)})

    @action(detail=False)
    def export(self, request):
        grade, year = self._chosen(request)
        return exports.certificate_candidates(candidates(grade, year), grade, year)

    @action(detail=False, methods=['post'])
    def save(self, request):
        """{students: [{enrollment, registered_on?, seat_number?, center?}]}"""
        serializer = EntrySerializer(data=request.data.get('students'), many=True, allow_empty=False)
        serializer.is_valid(raise_exception=True)
        return Response({'saved': save(serializer.validated_data, request.user)})
