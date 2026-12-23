"""
Comparing the school's bank statement with the transfers waiting to be
confirmed (transfers.py).

Banks lay out their files differently and no published format was found, so
no column names are expected. Every line is read whole: a transfer is found
where its number stands as a word of its own, and it matches when the line
also holds its amount. A person still confirms; nothing here records money,
and the file is not kept.
"""

import csv
import datetime
import io
import re
from collections import defaultdict
from decimal import Decimal, InvalidOperation

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .arabic import latin_digits
from .models import Payment, PendingTransfer
from .student_import import _text, open_book
from .tenancy import current_school

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 20_000
MIN_REFERENCE = 4  # a shorter number would be found in dates and balances
MAX_UNSEEN = 200
EXACT_DIGITS = 15  # Excel keeps no more of a number typed as a number, and writes zeros after them

_WORD = re.compile(r'[0-9A-Z]+')
_NUMBER = re.compile(r'\d+(?:[,٬ ]\d{3})*(?:[.٫]\d+)?')
_DATES = (re.compile(r'\b(?P<y>20\d\d)[-/.](?P<m>\d{1,2})[-/.](?P<d>\d{1,2})\b'),
          re.compile(r'\b(?P<d>\d{1,2})[-/.](?P<m>\d{1,2})[-/.](?P<y>20\d\d)\b'))


# --------------------------------------------------------------- reading

def _csv(raw):
    for encoding in ('utf-8-sig', 'utf-16', 'cp1256'):  # the last is what Arabic Windows writes
        try:
            text = raw.decode(encoding)
        except UnicodeError:
            continue
        head = text[:4000]
        mark = max(',;\t|', key=head.count)
        if '\0' not in text and head.count(mark):
            return csv.reader(io.StringIO(text), delimiter=mark)
        if encoding == 'utf-8-sig':
            break
    return None


def read(upload):
    """[(line number, cells)] of every filled line of an Excel or CSV file."""
    if upload is None:
        raise ValidationError({'error': 'اختر ملف كشف الحساب.'})
    if upload.size > MAX_BYTES:
        raise ValidationError({'error': 'الملف أكبر من 5 ميغابايت. نزّل من البنك كشفاً لمدة أقصر.'})
    raw = upload.read()
    lines = []
    try:
        if raw[:2] == b'PK':
            upload.seek(0)
            for sheet in open_book(upload).worksheets:
                sheet.reset_dimensions()
                for number, cells in enumerate(sheet.iter_rows(max_col=60, values_only=True), start=1):
                    if number > 5 * MAX_ROWS:
                        break
                    lines.append((number, cells))
        else:
            # An old .xls, a PDF or a web page saved as .xls is none of these.
            rows = None if raw[:1] in (b'\xd0', b'%', b'<') else _csv(raw)
            if rows is None:
                raise ValueError
            lines = list(enumerate(rows, start=1))
    except Exception as error:  # a damaged file fails anywhere inside the parser
        raise ValidationError({'error': (
            'تعذرت قراءة الملف. نحتاج ملف ‎.xlsx أو ‎.csv. إن كان الكشف بصيغة ‎.xls فافتحه في Excel واحفظه ‎.xlsx، '
            'وإن كان PDF فاطلب من البنك ملف Excel.')}) from error
    lines = [(n, cells) for n, cells in lines if any(_text(c) for c in cells)]
    if not lines:
        raise ValidationError({'error': 'الملف فارغ.'})
    if len(lines) > MAX_ROWS:
        raise ValidationError({'error': f'في الملف أكثر من {MAX_ROWS:,} سطر. نزّل من البنك كشفاً لمدة أقصر.'})
    return lines


def _amounts(cell):
    """The amounts a cell may mean: a number, or text such as «1,500.00 SDG»."""
    if isinstance(cell, bool) or isinstance(cell, (datetime.date, datetime.time)):
        return
    if isinstance(cell, (int, float, Decimal)):
        yield abs(Decimal(str(cell))).quantize(Decimal('0.01'))
        return
    for found in _NUMBER.findall(latin_digits(_text(cell))):
        try:
            value = Decimal(re.sub('[,٬ ]', '', found).replace('٫', '.'))
            if value < Decimal('1e10'):  # longer is a number of something, not money
                yield value.quantize(Decimal('0.01'))
        except InvalidOperation:
            continue


def _days(cell):
    if isinstance(cell, datetime.datetime):
        yield cell.date()
        return
    text = latin_digits(_text(cell))
    for pattern in _DATES:
        for m in pattern.finditer(text):
            try:
                yield datetime.date(int(m['y']), int(m['m']), int(m['d']))
            except ValueError:
                continue


def _key(reference):
    return ''.join(_WORD.findall(latin_digits(reference).upper()))


class Statement:
    def __init__(self, lines):
        self.lines = lines
        self.words, self.rounded = defaultdict(list), defaultdict(list)
        today, days = timezone.localdate(), set()
        for at, (_, cells) in enumerate(lines):
            for cell in cells:
                text = _text(cell)
                for word in {*_WORD.findall(latin_digits(text).upper()), _key(text)}:
                    if len(word) >= MIN_REFERENCE:
                        self.words[word].append(at)
                if isinstance(cell, (int, float)) and len(text) > EXACT_DIGITS:
                    self.rounded[len(text), text[:EXACT_DIGITS]].append(at)
                days.update(d for d in _days(cell) if d <= today)
        self.start, self.end = (min(days), max(days)) if days else (None, None)

    def find(self, reference):
        """The lines that carry this number, in order."""
        key = _key(reference)
        found = self.words.get(key) or (self.rounded.get((len(key), key[:EXACT_DIGITS])) if key.isdigit() else None)
        return sorted(set(found or []))

    def line(self, at):
        number, cells = self.lines[at]
        return {'number': number, 'text': ' · '.join(t for t in map(_text, cells) if t)[:300]}

    def holds(self, at, amount):
        return any(value == amount for cell in self.lines[at][1] for value in _amounts(cell))


# ------------------------------------------------------------- comparing

def compare(statement, transfers):
    """
    {transfer id: {status, line}}: `match` when the number and the sum agree,
    `differs` when the number is there with another amount, `missing`, or
    `short` for a number too short to look for.
    """
    # One transfer may pay for several students, and some of them may be
    # recorded already or in a stage this account does not see: the bank's
    # line is compared with everything that carries its number.
    school, sums = current_school(), defaultdict(Decimal)
    for reference, amount in [
        *PendingTransfer._base_manager.filter(enrollment__student__school=school, decided_at=None).values_list('reference', 'amount'),
        *Payment._base_manager.filter(enrollment__student__school=school, voided_at=None).exclude(method='cash')
            .values_list('reference', 'amount')]:
        sums[_key(reference)] += amount
    results = {}
    for t in transfers:
        key = _key(t.reference)
        if len(key) < MIN_REFERENCE:
            results[t.pk] = {'status': 'short', 'line': None}
            continue
        found = statement.find(t.reference)
        exact = next((at for at in found if statement.holds(at, sums[key])), None)
        results[t.pk] = {
            'status': 'match' if exact is not None else 'differs' if found else 'missing',
            'line': statement.line(found[0] if exact is None else exact) if found else None,
        }
    return results


def unseen(statement):
    """Payments recorded as arrived, dated inside the statement's days, whose number is nowhere in it."""
    if statement.start is None:
        return []
    payments = (Payment.objects.filter(voided_at=None, method__in=('bankak', 'bank_transfer'),
                                       paid_at__date__range=(statement.start, statement.end))
                .select_related('receipt', 'enrollment__student').order_by('-paid_at'))
    return [p for p in payments if len(_key(p.reference)) >= MIN_REFERENCE and not statement.find(p.reference)][:MAX_UNSEEN]
