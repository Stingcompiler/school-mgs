"""
A student's two guardians: the first is required and pays, the second is
someone else to call. Either may have a portal account, by their phone.
"""

from rest_framework.exceptions import ValidationError

from .arabic import digits_only


def _key(phone):
    return digits_only(phone)[-9:]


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
