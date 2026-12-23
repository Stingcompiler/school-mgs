"""
Adding many students at once from an Excel file, for a school that starts
with its lists already typed.

The file is read twice: once to show what it holds and every row that needs
correcting, then again to save it. It is saved whole or not at all, so a
corrected file is never half entered already. Each row goes through the same
serializer as the student form, so a student from a file and one typed by
hand meet the same rules and get the same enrollment and charges.
"""

import datetime
import re
import zipfile

from django.db import transaction
from openpyxl import load_workbook
from rest_framework.exceptions import ValidationError

from . import changes, services, subscriptions
from .arabic import digits_only, latin_digits, normalize
from .models import AcademicYear, FeePlan, GradeLevel, School, Section, Student

MAX_BYTES = 2 * 1024 * 1024
MAX_UNPACKED = 60 * 1024 * 1024  # an .xlsx is a zip: a small one can unpack to gigabytes
MAX_STUDENTS = 1000
MAX_ERRORS = 100
PREVIEW = 5

# (field, heading in our template, width, required, other headings schools use)
COLUMNS = [
    ('student_code', 'كود الطالب', 14, False, ('الكود', 'رقم الطالب', 'رقم القيد')),
    ('name', 'اسم الطالب', 32, True, ('الاسم', 'اسم الطالبة', 'اسم التلميذ', 'الاسم الرباعي', 'الاسم رباعي')),
    ('grade_level', 'الصف', 22, True, ('الصف الدراسي',)),
    ('section', 'الفصل', 10, False, ('الشعبة',)),
    ('specialization', 'التخصص', 10, False, ('المساق',)),
    ('parent_name', 'ولي الأمر', 28, True, ('اسم ولي الأمر',)),
    ('parent_phone', 'هاتف ولي الأمر', 16, True, (
        'رقم هاتف ولي الأمر', 'تلفون ولي الأمر', 'رقم تلفون ولي الأمر', 'جوال ولي الأمر', 'رقم ولي الأمر')),
    ('parent2_name', 'ولي الأمر الثاني', 28, False, ('اسم ولي الأمر الثاني',)),
    ('parent2_phone', 'هاتف ولي الأمر الثاني', 18, False, ('رقم هاتف ولي الأمر الثاني', 'تلفون ولي الأمر الثاني')),
    ('phone', 'هاتف الطالب', 16, False, ('رقم هاتف الطالب', 'تلفون الطالب')),
    ('gender', 'الجنس', 8, False, ('النوع',)),
    ('birth_date', 'تاريخ الميلاد', 14, False, ()),
    ('id_document', 'نوع الوثيقة', 16, False, ()),
    ('id_number', 'رقم الوثيقة', 20, False, ('الرقم الوطني',)),
    ('previous_school', 'المدرسة السابقة', 24, False, ()),
    ('address', 'العنوان', 28, False, ('السكن',)),
    # Only for one who came after the year began.
    ('joined_on', 'تاريخ الالتحاق', 14, False, ()),
]
HEADINGS = {field: heading for field, heading, *_ in COLUMNS}
REQUIRED = [field for field, _, _, required, _ in COLUMNS if required]


def _heading_key(text):
    return normalize(re.sub(r'[*:()]', '', text))


_FIELD_OF = {_heading_key(h): field for field, heading, _, _, others in COLUMNS for h in (heading, *others)}
_GENDERS = {normalize(word): key for key, words in (('m', ('ذكر', 'ولد')), ('f', ('أنثى', 'بنت'))) for word in words}
_TRACKS = {normalize(name): key for key, name in Student.SPECIALIZATIONS}
_DOCUMENTS = {normalize(name): key for key, name in Student.ID_DOCUMENTS}


# --------------------------------------------------------------- reading

def _text(value):
    """A cell as it reads on screen: 912345678.0 is «912345678»."""
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, datetime.datetime):
        value = value.date()
    return ' '.join(str(value).split())


def open_book(upload):
    """An Excel file opened for reading. Fails in many ways when it is damaged or is not one."""
    with zipfile.ZipFile(upload) as archive:
        if sum(part.file_size for part in archive.infolist()) > MAX_UNPACKED:
            raise ValueError('unpacks too large')
    upload.seek(0)
    return load_workbook(upload, read_only=True, data_only=True)


def read(upload):
    """The filled rows of the first sheet that has our headings: ([(row number, {field: value})], unused headings)."""
    if upload is None:
        raise ValidationError({'error': 'اختر ملف Excel.'})
    if upload.size > MAX_BYTES:
        raise ValidationError({'error': 'الملف أكبر من 2 ميغابايت. احذف منه الصور والأوراق الأخرى، أو قسّمه إلى ملفين.'})
    unreadable = ValidationError({
        'error': 'تعذرت قراءة الملف. افتحه في Excel واحفظه بصيغة ‎.xlsx بلا كلمة مرور، ثم أعد رفعه.'})
    try:
        for sheet in open_book(upload).worksheets:
            sheet.reset_dimensions()  # some programs write a wrong size, which would cut the list short
            found = _read_sheet(sheet)
            if found:
                return found
    except ValidationError:
        raise
    except Exception as error:  # a damaged file fails anywhere inside the parser
        raise unreadable from error
    raise ValidationError({
        'error': 'لم نجد في الملف سطر عناوين فيه: ' + '، '.join(HEADINGS[f] for f in REQUIRED)
                 + '. نزّل النموذج وانسخ قائمتك إليه.'})


def _read_sheet(sheet):
    fields, unused, rows = None, [], []
    for number, cells in enumerate(sheet.iter_rows(max_col=60, values_only=True), start=1):
        if fields is None:
            if number > 15:
                return None
            named = {}
            for at, cell in enumerate(cells):
                field = _FIELD_OF.get(_heading_key(_text(cell)))
                if field and field not in named:
                    named[field] = at
            if all(field in named for field in REQUIRED):
                fields = named
                unused = [_text(c) for at, c in enumerate(cells) if _text(c) and at not in named.values()]
            continue
        row = {field: cells[at] if at < len(cells) else None for field, at in fields.items()}
        if any(_text(value) for value in row.values()):
            rows.append((number, row))
            if len(rows) > MAX_STUDENTS:
                raise ValidationError({'error': f'في الملف أكثر من {MAX_STUDENTS} طالب. قسّمه إلى ملفين أو أكثر.'})
        elif number > 20 * MAX_STUDENTS:  # formatted but empty rows down to the end of the sheet
            break
    return (rows, unused) if fields else None


def _phone(value):
    """Excel drops the first 0 of a number: 912345678 is 0912345678."""
    text = latin_digits(_text(value))
    digits = digits_only(text)
    return f'0{digits}' if len(digits) == 9 and digits[0] in '19' else text


def _date(value, heading):
    """An ISO date from a date cell, or from text with the day first (or the year first)."""
    if isinstance(value, datetime.datetime):
        return value.date().isoformat()
    text = latin_digits(_text(value))
    if not text:
        return None
    first = re.fullmatch(r'(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})', text)
    last = re.fullmatch(r'(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})', text)
    try:
        year, month, day = first.groups() if first else reversed(last.groups())
        return datetime.date(int(year), int(month), int(day)).isoformat()
    except (AttributeError, ValueError):
        raise ValidationError(f'{heading} «{text}» غير مفهوم. اكتبه هكذا: 25/03/2015.')


def _choice(options, value, label, allowed):
    text = _text(value)
    if not text:
        return ''
    if normalize(text) not in options:
        raise ValidationError(f'{label} «{text}» غير معروف. اكتب: {allowed}.')
    return options[normalize(text)]


# -------------------------------------------------------------- checking

def _code_number(code):
    return int(code) if re.fullmatch(r'[0-9]{1,9}', code) else 0


def next_code(school):
    """
    A free code for a student added by hand: after the highest number in the
    whole school, as the import numbers them. A school that writes letters
    before the number (STD045) gets the next one of its latest student's kind.
    """
    codes = list(Student._base_manager.filter(school=school).order_by('-pk').values_list('student_code', flat=True))
    highest = max(map(_code_number, codes), default=0)
    if not highest:
        latest = next(filter(None, (re.fullmatch(r'(.*?[^0-9])([0-9]{1,9})', c) for c in codes)), None)
        if latest:
            prefix, width = latest[1], len(latest[2])
            number = max(_code_number(c[len(prefix):]) for c in codes if c.startswith(prefix)) + 1
            return f'{prefix}{number:0{width}d}'
    return str(max(highest, 1000) + 1)


class _Import:
    """One file checked against the school as it is now."""

    def __init__(self, rows, unused, school, request):
        from .serializers import StudentWriteSerializer
        self.serializer_class, self.context = StudentWriteSerializer, {'request': request}
        self.unused, self.school = unused, school
        self.year = AcademicYear.get_current()
        if self.year is None:
            raise ValidationError({'error': 'لا يوجد عام دراسي حالي. أنشئه من الإعدادات أولاً.'})
        if not rows:
            raise ValidationError({'error': 'لا يوجد طلاب تحت سطر العناوين.'})
        subscriptions.check_limit(school, 'students', adding=len(rows))

        self.grades = list(GradeLevel.objects.filter(is_active=True).prefetch_related('sections'))
        self.grade_of = {}
        for grade in self.grades:  # «الأول المتوسط» is also found as «الصف الأول المتوسط»
            self.grade_of.setdefault(re.sub('^الصف', '', normalize(grade.name)), grade)
        self.sections = {(g.pk, normalize(s.name)): s for g in self.grades for s in g.sections.all() if s.is_active}
        self.new_sections = {}  # (grade id, name key) -> (grade, name)

        # Across the whole school, even for an account limited to some stages;
        # another student is named only to an account that may open them.
        visible = set(Student.objects.values_list('pk', flat=True))
        self.known, self.codes, self.next_code = {}, {}, 1000
        for pk, code, name, phone in Student._base_manager.filter(school=school).values_list(
                'pk', 'student_code', 'name', 'parent_phone'):
            self.known[self._person(name, phone)] = f'مسجل في المدرسة بالكود {code}' if pk in visible else 'مسجل في المدرسة'
            self._count_code(code)
        for _, row in rows:
            self._count_code(latin_digits(_text(row.get('student_code'))))
        self.made_codes = 0
        self.numbers = {}
        self.items, self.errors = [], []
        for number, row in rows:
            self._check(number, row)

    @staticmethod
    def _person(name, phone):
        return normalize(name), digits_only(phone)[-9:]

    def _count_code(self, code):
        self.next_code = max(self.next_code, _code_number(code))

    def _check(self, number, row):
        problems = []

        def tried(make, default=None):
            try:
                return make()
            except ValidationError as error:
                problems.extend(_messages(error.detail))
                return default

        data = {f: _text(row.get(f)) for f in ('name', 'parent_name', 'parent2_name', 'previous_school', 'address', 'id_number')}
        data['student_code'] = latin_digits(_text(row.get('student_code')))
        phones = ('parent_phone', 'parent2_phone', 'phone')
        data.update({f: _phone(row.get(f)) for f in phones})
        missing = [HEADINGS[f] for f in REQUIRED if not _text(row.get(f))]
        if missing:
            problems.append('ناقص: ' + '، '.join(missing) + '.')
        for field in phones:
            if data[field] and len(digits_only(data[field])) < 9:
                problems.append(f'{HEADINGS[field]} «{data[field]}» غير مكتمل.')

        track = tried(lambda: _choice(_TRACKS, row.get('specialization'), 'التخصص', 'علمي أو أدبي')) or 'Gen'
        data['gender'] = tried(lambda: _choice(_GENDERS, row.get('gender'), 'الجنس', 'ذكر أو أنثى'), '')
        data['id_document'] = tried(lambda: _choice(
            _DOCUMENTS, row.get('id_document'), 'نوع الوثيقة', '، '.join(n for _, n in Student.ID_DOCUMENTS),
        )) or Student.ID_NATIONAL
        for field in ('birth_date', 'joined_on'):
            data[field] = tried(lambda: _date(row.get(field), HEADINGS[field]))

        grade, section = self._grade(row, problems), None
        if grade:
            data['grade_level'] = grade.pk
            data['specialization'] = tried(lambda: services.validate_specialization(grade, track))
            section = self._section(grade, _text(row.get('section')), problems)

        # The same student twice, in the file or already in the school: most
        # often the same file uploaded again.
        if data['name'] and data['parent_phone']:
            person = self._person(data['name'], data['parent_phone'])
            if person in self.known:
                problems.append(f'الطالب {self.known[person]}، بالاسم وهاتف ولي الأمر نفسيهما.')
            self.known.setdefault(person, f'مكرر من السطر {number}')
        if not data['student_code']:
            self.next_code += 1
            self.made_codes += 1
            data['student_code'] = str(self.next_code)
        elif data['student_code'] in self.codes:
            problems.append(f"الكود {data['student_code']} مكرر من السطر {self.codes[data['student_code']]}.")
        self.codes.setdefault(data['student_code'], number)

        if not problems:
            serializer = self.serializer_class(data=data, context=self.context)
            if serializer.is_valid():
                clean = serializer.validated_data
                identity = (clean['id_document'], clean['id_number'])
                if clean['id_number'] and identity in self.numbers:
                    problems.append(f"رقم الوثيقة {clean['id_number']} مكرر من السطر {self.numbers[identity]}.")
                self.numbers.setdefault(identity, number)
                self.items.append((serializer, grade, section))
            else:
                problems.extend(_messages(serializer.errors))
        if problems:
            self.errors.append({'row': number, 'name': data['name'], 'messages': problems})

    def _grade(self, row, problems):
        text = _text(row.get('grade_level'))
        if not text:
            return None
        grade = self.grade_of.get(re.sub('^الصف', '', normalize(text)))
        if grade is None:
            problems.append(f'الصف «{text}» ليس من صفوف المدرسة: ' + '، '.join(g.name for g in self.grades) + '.')
        return grade

    def _section(self, grade, name, problems):
        """The key of the class, noting it as new when the grade has none by this name."""
        if not name:
            return None
        if len(name) > 30:
            problems.append(f'اسم الفصل «{name}» طويل.')
            return None
        key = (grade.pk, normalize(name))
        if key not in self.sections:
            self.new_sections.setdefault(key, (grade, name))
        return key

    def report(self):
        counts = {}
        for _, grade, _ in self.items:
            counts[grade.pk] = counts.get(grade.pk, 0) + 1
        used = [g for g in self.grades if g.pk in counts]
        planned = set(FeePlan.objects.filter(academic_year=self.year, items__isnull=False).values_list('grade_level', flat=True))
        return {
            'saved': False, 'year': self.year.name, 'students': len(self.items) if not self.errors else None,
            'grades': [{'name': g.name, 'students': counts[g.pk]} for g in used],
            'new_sections': [f'{grade.name} ({name})' for grade, name in self.new_sections.values()],
            'without_fees': [g.name for g in used if g.pk not in planned],
            'unused': self.unused, 'made_codes': self.made_codes,
            'errors': self.errors[:MAX_ERRORS], 'error_count': len(self.errors),
            'preview': [{
                'code': s.validated_data['student_code'], 'name': s.validated_data['name'],
                'grade': grade.name, 'section': self._section_name(section),
                'parent_name': s.validated_data['parent_name'], 'parent_phone': s.validated_data['parent_phone'],
                'birth_date': s.validated_data.get('birth_date'),
            } for s, grade, section in self.items[:PREVIEW]],
        }

    def _section_name(self, key):
        if key is None:
            return ''
        return self.sections[key].name if key in self.sections else self.new_sections[key][1]

    def save(self, user):
        for key, (grade, name) in self.new_sections.items():
            # One closed in an earlier year opens again under its name.
            self.sections[key], _ = Section.objects.update_or_create(
                grade_level=grade, name=name, defaults={'is_active': True})
        with changes.recorded('import', user) as added:
            for serializer, _, section in self.items:
                added.append(serializer.save(section=self.sections.get(section)).pk)


def _messages(detail):
    """Every message of a DRF error, with the column it is about when the message does not say."""
    if isinstance(detail, dict):
        return [f'{HEADINGS[field]}: {text}' if field in HEADINGS else text
                for field, value in detail.items() for text in _messages(value)]
    if isinstance(detail, (list, tuple)):
        return [text for value in detail for text in _messages(value)]
    return [str(detail)]


def check(upload, school, request):
    return _Import(*read(upload), school, request).report()


@transaction.atomic
def save(upload, school, request):
    """Save the file if every row is right; otherwise change nothing and report as `check` does."""
    rows, unused = read(upload)
    # A second click waits here, then finds the students already registered.
    School.objects.select_for_update().get(pk=school.pk)
    batch = _Import(rows, unused, school, request)
    report = batch.report()
    if not batch.errors:
        batch.save(request.user)
        report['saved'] = True
    return report
