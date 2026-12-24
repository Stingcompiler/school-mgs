"""
A student's two guardians: the first is required and pays, the second is
someone else to call. Either may have a portal account, by their phone.
"""

from rest_framework.exceptions import ValidationError

from .arabic import digits_only, normalize
from .models import Student


def _key(phone):
    return digits_only(phone)[-9:]


def validate_phones(attrs, instance=None):
    """
    A whole number for the first guardian and the student: the school calls it,
    and the guardian's portal account is opened by it. A short number saved
    before this check does not stop the rest of the file from being corrected.
    """
    for field, label in (('parent_phone', 'هاتف ولي الأمر'), ('phone', 'هاتف الطالب')):
        phone = (attrs.get(field) or '').strip()
        if phone and phone != getattr(instance, field, None) and len(digits_only(phone)) < 9:
            raise ValidationError({field: f'{label} «{phone}» غير مكتمل. اكتبه كاملاً، مثل 0912345678.'})


def person_key(name, phone):
    return normalize(name), _key(phone)


def known_students(school):
    """
    Who is already in the school, by name and guardian's phone: {key: (pk or None, text)}.
    Across the whole school, even for an account limited to some stages;
    another student is identified only to an account that may open them.
    """
    visible = set(Student.objects.values_list('pk', flat=True))
    return {
        person_key(name, phone): (pk, f'مسجل في المدرسة بالكود {code}') if pk in visible else (None, 'مسجل في المدرسة')
        for pk, code, name, phone in Student._base_manager.filter(school=school).values_list(
            'pk', 'student_code', 'name', 'parent_phone')
    }


def refuse_repeat(attrs, school):
    """The same student added twice gets two files, and is billed twice."""
    pk, text = known_students(school).get(person_key(attrs['name'], attrs['parent_phone']), (None, ''))
    if text:
        raise ValidationError({
            'error': f'الطالب {text}، بالاسم وهاتف ولي الأمر نفسيهما. افتح ملفه بدل إضافته مرة أخرى.',
            **({'existing_student': pk} if pk else {}),
        })


def validate_second(attrs, instance=None):
    """Name and phone together, a whole number, and not the first guardian's again."""
    def value(field):
        return (attrs[field] if field in attrs else getattr(instance, field, '')) or ''

    name, phone = value('parent2_name').strip(), value('parent2_phone').strip()
    if not name and not phone:
        return
    if not phone:
        raise ValidationError({'parent2_phone': 'اكتب هاتف ولي الأمر الثاني، أو احذف اسمه.'})
    if not name:
        raise ValidationError({'parent2_name': 'اكتب اسم ولي الأمر الثاني وصلته بالطالب، ليعرف الموظف من يتصل به.'})
    if len(digits_only(phone)) < 9:
        raise ValidationError({'parent2_phone': f'هاتف ولي الأمر الثاني «{phone}» غير مكتمل.'})
    if _key(phone) == _key(value('parent_phone')):
        raise ValidationError({'parent2_phone': 'هاتف ولي الأمر الثاني هو هاتف ولي الأمر نفسه. اكتب رقماً آخر أو اتركه فارغاً.'})


def holder(student, key):
    """(name, phone) of the guardian whose phone ends in `key`; the first when neither does any more."""
    if student.parent2_phone and _key(student.parent2_phone) == key:
        return student.parent2_name, student.parent2_phone
    return student.parent_name, student.parent_phone
