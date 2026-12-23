"""
Classes (فصول): the parts a grade is split into, such as أ and ب, and which
students sit in each. A school that keeps one class per grade never needs
them: without a class, everything works on the whole grade.
"""

from django.db import transaction
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from . import changes, services
from .arabic import normalize
from .exams import EXCLUDED_STATUSES
from .models import AcademicYear, Enrollment, GradeLevel, Section
from .permissions import ACADEMIC, ADMIN, ALL_ROLES, REGISTRAR, RolePermission


class SectionSerializer(serializers.ModelSerializer):
    class Meta:
        model = Section
        fields = ['id', 'grade_level', 'name']
        validators = []

    def validate_name(self, value):
        value = ' '.join(value.split())
        if not value:
            raise ValidationError('اكتب اسم الفصل.')
        return value

    def validate(self, attrs):
        grade = attrs.get('grade_level') or self.instance.grade_level
        if self.instance and grade.pk != self.instance.grade_level_id:
            raise ValidationError({'grade_level': 'لا يُنقل الفصل إلى صف آخر.'})
        if 'name' in attrs:
            others = Section.objects.filter(grade_level=grade, is_active=True)
            if self.instance:
                others = others.exclude(pk=self.instance.pk)
            # «أ» and «ا» are one name to a reader.
            if any(normalize(s.name) == normalize(attrs['name']) for s in others):
                raise ValidationError({'name': f'يوجد في {grade.name} فصل بهذا الاسم.'})
        return attrs

    def create(self, validated_data):
        # A class closed in an earlier year opens again under its name.
        section, _ = Section.objects.update_or_create(**validated_data, defaults={'is_active': True})
        return section

    def update(self, instance, validated_data):
        closed = Section.objects.filter(grade_level=instance.grade_level, name=validated_data.get('name', ''),
                                        is_active=False).first()
        if closed:
            raise ValidationError({'name': 'هذا اسم فصل من عام سابق. أضفه فصلاً جديداً ليعود، أو اختر اسماً آخر.'})
        return super().update(instance, validated_data)


class SectionViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                     mixins.DestroyModelMixin, viewsets.GenericViewSet):
    permission_classes = [RolePermission]
    role_map = {'list': ALL_ROLES, '*': (ADMIN, REGISTRAR, ACADEMIC)}
    serializer_class = SectionSerializer

    def get_queryset(self):
        return Section.objects.filter(is_active=True)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        """Removed when never used; kept, closed, when only earlier years used it."""
        section = self.get_object()
        current = AcademicYear.get_current()
        enrolled = section.enrollments.exclude(status__in=EXCLUDED_STATUSES)
        if current:
            enrolled = enrolled.filter(academic_year__start_date__gte=current.start_date)
        if enrolled.exists():
            return Response({'error': f'في الفصل {section.name} طلاب. انقلهم إلى فصل آخر ثم احذفه.'},
                            status=status.HTTP_409_CONFLICT)
        if section.enrollments.exists():
            section.teachers.all().delete()
            section.is_active = False
            section.save(update_fields=['is_active'])
        else:
            section.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False)
    def roster(self, request):
        """A grade's classes and students in one year (the current one by default)."""
        params = request.query_params
        grade = _get(GradeLevel, params.get('grade'), 'اختر الصف.')
        year = _get(AcademicYear, params['year'], 'اختر العام الدراسي.') if params.get('year') \
            else AcademicYear.get_current()
        enrollments = Enrollment.objects.filter(grade_level=grade, academic_year=year).exclude(
            status__in=EXCLUDED_STATUSES).select_related('student').order_by('student__name') if year else []
        return Response({
            'year': year.name if year else None,
            'grade': {'id': grade.pk, 'name': grade.name},
            'sections': SectionSerializer(Section.objects.filter(grade_level=grade, is_active=True), many=True).data,
            'students': [{
                'enrollment': e.pk, 'student': e.student_id, 'name': e.student.name, 'code': e.student.student_code,
                'track': e.specialization if grade.has_specialization else '', 'section': e.section_id,
            } for e in enrollments],
        })

    @action(detail=False, methods=['post'])
    def assign(self, request):
        """Put students in classes: {students: [{enrollment, section}]}, `section` null to take them out."""
        rows = request.data.get('students')
        if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
            raise ValidationError({'students': 'قائمة الطلاب غير صالحة.'})
        try:
            wanted = {int(r['enrollment']): int(r['section']) if r.get('section') else None for r in rows}
        except (KeyError, TypeError, ValueError):
            raise ValidationError({'students': 'قائمة الطلاب غير صالحة.'})
        students = Enrollment.objects.filter(pk__in=wanted).values_list('student', flat=True)
        with changes.recorded('sections', request.user, students):
            return Response({'saved': services.assign_sections(wanted)})


def _get(model, pk, message):
    found = model.objects.filter(pk=pk).first() if str(pk or '').isdecimal() else None
    if found is None:
        raise ValidationError({'error': message})
    return found
