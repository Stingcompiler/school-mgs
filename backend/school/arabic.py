"""
Matching Arabic text and numbers the way school staff and parents type them.

Arabic keyboards on phones type ٠١٢…٩ (or Persian ۰۱۲…۹), and the same name
is written with or without hamza, with ة or ه, ى or ي, with or without a
space in «عبد الله». Searches and phone comparisons go through these helpers
so «احمد» finds «أحمد» and ٠٩١٢٣٤٥٦٧٨ matches 0912345678.
"""

import re

_DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
_LETTERS = str.maketrans({'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي', 'ؤ': 'و', 'ئ': 'ي'})
# Tashkeel (fathatan…sukun), superscript alef, and tatweel.
_MARKS = re.compile('[ً-ْٰـ]')


def latin_digits(text):
    return (text or '').translate(_DIGITS)


def digits_only(text):
    """Latin digits only: «+249 ٩١٢-٣٤٥» -> '249912345'. (Python's \\D would keep Arabic digits.)"""
    return re.sub(r'[^0-9]', '', latin_digits(text))


_TRUE = {True, 1, '1', 'true', 'on', 'yes'}
_FALSE = {False, 0, '0', 'false', 'off', 'no', ''}


def as_bool(value):
    """
    A yes/no setting as sent by a JSON body or a form. bool('false') is True,
    so a form-encoded "false" used to switch the setting on.
    """
    key = value.strip().lower() if isinstance(value, str) else value
    if key in _TRUE:
        return True
    if key in _FALSE or key is None:
        return False
    raise ValueError(f'not a yes/no value: {value!r}')


def normalize(text):
    """A search key: no hamza/ة/ى variants, no diacritics, no spaces, Latin digits, lower case."""
    text = _MARKS.sub('', latin_digits(text)).translate(_LETTERS).lower()
    return re.sub(r'\s+', '', text)


def phone_query(text):
    """Digits worth matching inside a stored phone: the country code and leading 0 are dropped."""
    digits = digits_only(text)
    for prefix in ('00249', '249', '0'):
        if digits.startswith(prefix) and len(digits) > len(prefix):
            return digits[len(prefix):]
    return digits


def student_search(text, prefix=''):
    """
    A filter for students (or rows linked to one through `prefix`, e.g.
    'student__') matching a name, parent, code or phone, however typed.
    """
    from django.db.models import Q
    field = f'{prefix}search_key__contains'
    key = normalize(text)
    condition = Q(**{field: key})
    phone = phone_query(text)
    if len(phone) >= 4 and phone != key:
        condition |= Q(**{field: phone})
    return condition
