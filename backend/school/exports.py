"""
Excel files of what a list on the dashboard shows: students, receipts,
arrears, expenses and exam marks. Each view passes the rows its own list
would return, so the school, stage, role and filters are already applied;
this file only lays them out.
"""

import datetime
import io
import re
from decimal import Decimal

from django.db.models import F, Sum
from django.http import HttpResponse
from django.utils import timezone
from django.utils.http import content_disposition_header
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

from . import exams, student_identity, student_import
from .models import Attendance, Charge, Payment, PaymentAllocation, Score, Student
from .serializers import _current_enrollment

XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
HEADER_FONT = Font(bold=True)
HEADER_FILL = PatternFill('solid', fgColor='E5E7EB')
OUTCOMES = {'passed': 'ناجح', 'failed': 'راسب', 'incomplete': 'غير مكتمل'}


# -------------------------------------------------------------- workbook

def _cell(sheet, value):
    if isinstance(value, str):
        cell = WriteOnlyCell(sheet, ILLEGAL_CHARACTERS_RE.sub('', value))
        # A name typed as «=...» stays text; Excel must never run it as a formula.
        cell.data_type = 's'
        return cell
    if isinstance(value, datetime.datetime):
        value = timezone.localtime(value).date()
    cell = WriteOnlyCell(sheet, value)
    if isinstance(value, Decimal):
        cell.number_format = '#,##0' if value == value.to_integral_value() else '#,##0.00'
    elif isinstance(value, datetime.date):
        cell.number_format = 'yyyy-mm-dd'
    return cell


def _sheet(book, title, columns, rows):
    """`columns` is [(heading, width)]; the heading row stays in view and filters the list."""
    # Excel refuses these characters and names longer than 31.
    sheet = book.create_sheet(re.sub(r'[\[\]:*?/\\\']', ' ', ILLEGAL_CHARACTERS_RE.sub('', title))[:31])
    sheet.sheet_view.rightToLeft = True
    sheet.freeze_panes = 'A2'
    sheet.page_setup.orientation = 'landscape'
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    for index, (_, width) in enumerate(columns, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width
    heads = []
    for heading, _ in columns:
        cell = _cell(sheet, heading)
        cell.font, cell.fill = HEADER_FONT, HEADER_FILL
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
        heads.append(cell)
    sheet.append(heads)
    count = 1
    for row in rows:
        sheet.append([_cell(sheet, value) for value in row])
        count += 1
    sheet.auto_filter.ref = f'A1:{get_column_letter(len(columns))}{count}'


def _response(book, name, period=None):
    """`period` is the (from, to) the list was filtered on; without one the name carries today's date."""
    start, end = period or (None, None)
    dates = ' '.join(filter(None, [start and f'من {start}', end and f'إلى {end}']))
    buffer = io.BytesIO()
    book.save(buffer)
    response = HttpResponse(buffer.getvalue(), content_type=XLSX)
    filename = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', ' ', f'{name} {dates or timezone.localdate()}.xlsx')
    response['Content-Disposition'] = content_disposition_header(True, filename)
    # Children's data: never kept by the browser or anything in between.
    response['Cache-Control'] = 'no-store'
    return response


def _user_name(user):
    return (user.get_full_name() or user.username) if user else ''


# -------------------------------------------------------------- students

def _balances(enrollment_ids):
    """{enrollment id: (net fees, paid, remaining)} in three queries, whatever the number of students."""
    def sums(rows, key, amount):
        return dict(rows.order_by().values(key).annotate(total=Sum(amount)).values_list(key, 'total'))

    net = sums(Charge.objects.filter(enrollment__in=enrollment_ids), 'enrollment', F('amount') - F('discount'))
    paid = sums(Payment.objects.filter(enrollment__in=enrollment_ids, voided_at__isnull=True), 'enrollment', 'amount')
    settled = sums(PaymentAllocation.objects.filter(charge__enrollment__in=enrollment_ids),
                   'charge__enrollment', 'amount')
    zero = Decimal('0')
    return {pk: (net.get(pk, zero), paid.get(pk, zero), net.get(pk, zero) - settled.get(pk, zero))
            for pk in enrollment_ids}


def students(rows, year, user, with_money):
    """The student list: one row per student, with the listed year's enrollment (else the latest)."""
    context = {'year': year}
    pairs = [(s, _current_enrollment(s, context)) for s in rows]
    pairs.sort(key=lambda p: (p[1].grade_level.order if p[1] else 999,
                              p[1].section.name if p[1] and p[1].section else '', p[0].name))
    with_number = student_identity.sees_id_number(user)
    balances = _balances([e.pk for _, e in pairs if e]) if with_money else {}
    tracks = dict(Student.SPECIALIZATIONS)

    columns = [('كود الطالب', 14), ('اسم الطالب', 32), ('العام الدراسي', 14), ('الصف', 20), ('الفصل', 10),
               ('التخصص', 10),
               ('حالة القيد', 16), ('تاريخ الالتحاق', 13), ('ولي الأمر', 28), ('هاتف ولي الأمر', 16),
               ('ولي الأمر الثاني', 28), ('هاتف ولي الأمر الثاني', 18), ('هاتف الطالب', 16), ('العنوان', 28),
               ('الجنس', 8), ('تاريخ الميلاد', 13), ('نوع الوثيقة', 16)]
    columns += [('رقم الوثيقة', 20)] if with_number else []
    columns += [('المدرسة السابقة', 24), ('الزي', 10), ('الكتب', 10)]
    columns += [('صافي الرسوم', 14), ('المدفوع', 14), ('المتبقي', 14)] if with_money else []

    def line(s, e):
        # The document type has a default, so it says something only beside a number.
        row = [s.student_code, s.name, e.academic_year.name if e else '', e.grade_level.name if e else 'غير مقيد',
               e.section.name if e and e.section else '',
               tracks[e.specialization] if e and e.grade_level.has_specialization else '',
               e.get_status_display() if e else '', e.joined_on if e else None, s.parent_name, s.parent_phone,
               s.parent2_name, s.parent2_phone, s.phone, s.address,
               s.get_gender_display(), s.birth_date, s.get_id_document_display() if s.id_number else '']
        row += [s.id_number] if with_number else []
        row += [s.previous_school, 'سُلّم' if e and e.uniform_delivered_at else '',
                'سُلّمت' if e and e.books_delivered_at else '']
        if with_money:
            row += balances[e.pk] if e else [None, None, None]
        return row

    book = Workbook(write_only=True)
    _sheet(book, 'الطلاب', columns, (line(s, e) for s, e in pairs))
    return _response(book, f'الطلاب {year.name}' if year else 'الطلاب')


def certificate_candidates(rows, grade, year):
    """A certificate grade's list with every student's papers, registration and seat number."""
    genders, tracks = dict(Student.GENDERS), dict(Student.SPECIALIZATIONS)
    columns = [('م', 6), ('اسم الطالب', 34), ('الجنس', 8), ('تاريخ الميلاد', 13), ('نوع الوثيقة', 16),
               ('رقم الوثيقة', 20)]
    columns += [('التخصص', 10)] if grade.has_specialization else []
    columns += [('الفصل', 10), ('كود الطالب', 14), ('المدرسة السابقة', 24), ('هاتف ولي الأمر', 16),
                ('تاريخ التسجيل', 13), ('رقم الجلوس', 16), ('مركز الامتحان', 28), ('ينقصه', 36), ('حالة القيد', 14)]

    def line(n, r):
        row = [n, r['name'], genders.get(r['gender'], ''), r['birth_date'], r['id_document'] if r['id_number'] else '',
               r['id_number']]
        if grade.has_specialization:
            row.append('' if r['track'] == 'Gen' else tracks[r['track']])
        return row + [r['section'], r['code'], r['previous_school'], r['parent_phone'], r['registered_on'],
                      r['seat_number'], r['center'], '، '.join(student_identity.LABELS[m] for m in r['missing']),
                      'محوَّل' if r['transferred'] else 'مقيد']

    book = Workbook(write_only=True)
    _sheet(book, 'مرشحو الشهادة', columns, (line(n, r) for n, r in enumerate(rows, start=1)))
    return _response(book, f'مرشحو الشهادة {grade.name} {year.name}')


def letters(gone, issued, year):
    """`gone`: [(enrollment, its transfer certificate or None)]; `issued`: every letter, void ones marked."""
    genders = dict(Student.GENDERS)
    book = Workbook(write_only=True)
    _sheet(book, 'المحوَّلون', [
        ('م', 6), ('اسم الطالب', 34), ('كود الطالب', 14), ('الجنس', 8), ('تاريخ الميلاد', 13), ('نوع الوثيقة', 16),
        ('رقم الوثيقة', 20), ('الصف', 20), ('الفصل', 10), ('المدرسة المنقول إليها', 30), ('آخر يوم', 13),
        ('سبب النقل', 30), ('رقم شهادة النقل', 14),
    ], ([n, e.student.name, e.student.student_code, genders.get(e.student.gender, ''), e.student.birth_date,
         e.student.get_id_document_display() if e.student.id_number else '', e.student.id_number, e.grade_level.name,
         e.section.name if e.section else '',
         *((x.addressed_to, x.left_on, x.note, x.number) if x else ('', None, '', 'لم تصدر'))]
        for n, (e, x) in enumerate(gone, start=1)))
    _sheet(book, 'كل ما صدر', [
        ('الرقم', 10), ('النوع', 14), ('تاريخ الإصدار', 13), ('اسم الطالب', 34), ('الصف', 20), ('موجهة إلى', 30),
        ('السبب أو الغرض', 30), ('أصدرها', 20), ('الحالة', 10), ('سبب الإلغاء', 28), ('ألغاها', 20),
    ], ([x.number, x.get_kind_display(), x.issued_at, x.data['student']['name'], x.data['class_name'], x.addressed_to,
         x.note, _user_name(x.issued_by), 'ملغاة' if x.voided_at else 'سارية', x.void_reason, _user_name(x.voided_by)]
        for x in issued))
    return _response(book, f'النقل وخطابات القيد {year.name}')


def school_statistics(data):
    """What school_statistics.report gives, one sheet for each table; ages are split by gender here."""
    def line(name, stage, r):
        return [stage, name, r['classes'], r['boys'], r['girls'], r['unknown'], r['total'],
                *('غير متاح' if r[c] is None else r[c] for c in ('new', 'repeating')), r['transferred'], r['withdrawn']]

    book = Workbook(write_only=True)
    grades = [(s, g) for s in data['stages'] for g in s['grades']]
    rows = []
    for s in data['stages']:
        rows += [line(g['name'], s['name'], g) for g in s['grades']]
        rows.append(line('مجموع المرحلة', s['name'], s['total']))
    _sheet(book, 'الطلاب حسب الصف', [
        ('المرحلة', 20), ('الصف', 24), ('الفصول', 9), ('بنون', 9), ('بنات', 9), ('الجنس غير مسجل', 12), ('المجموع', 10),
        ('جدد على المدرسة', 12), ('معيدون', 10), ('محوَّلون لمدرسة أخرى', 14), ('منسحبون', 10),
    ], [*rows, line('المجموع', '', data['total'])])
    _sheet(book, 'الأعمار', [
        ('المرحلة', 20), ('الصف', 24), ('العمر بالسنوات', 14), ('بنون', 9), ('بنات', 9), ('الجنس غير مسجل', 12), ('المجموع', 10),
    ], ([s['name'], g['name'], 'غير مسجل' if a['age'] is None else a['age'], a['boys'], a['girls'], a['unknown'], a['total']]
        for s, g in grades for a in g['ages']))
    rate = data['attendance']['rate']
    _sheet(book, 'بيانات أخرى', [('البيان', 44), ('العدد', 14)], [
        ['العام الدراسي', data['year']['name']], ['تاريخ استخراج الأرقام', data['as_of']],
        ['العمر محسوب في', data['year']['start']],
        *([f"وثيقة الطالب: {p['name']}", p['count']] for p in data['papers']),
        ['بلا رقم وثيقة', data['missing']['id_number']], ['بلا تاريخ ميلاد', data['missing']['birth_date']],
        ['بلا جنس مسجل', data['missing']['gender']], ['بلا فصل في صف مقسم', data['missing']['class']],
        ['نسبة الحضور من الأيام المسجلة (%)', 'لم يُسجَّل حضور' if rate is None else rate],
        *([f"العاملون: {x['title']}", x['count']] for x in data['staff'] or []),
        ['هذه أرقام المدرسة كما سجلتها، وليست استمارة رسمية من الوزارة.', ''],
    ])
    return _response(book, f"إحصاء المدرسة {data['year']['name']}")


def attendance(students, away, period):
    """`students` is (enrollment, counts) pairs; `away` the records of anyone not simply present."""
    statuses, contacts = dict(Attendance.STATUSES), dict(Attendance.CONTACTS)
    book = Workbook(write_only=True)
    _sheet(book, 'ملخص الحضور', [
        ('كود الطالب', 14), ('اسم الطالب', 34), ('الصف', 26), ('أيام مسجلة', 12), ('حاضر', 9), ('متأخر', 9),
        ('غائب', 9), ('غائب بعذر', 11),
    ], ([e.student.student_code, e.student.name, e.class_name, n['recorded'], n['present'], n['late'], n['absent'],
         n['excused']] for e, n in students))
    _sheet(book, 'الغياب والتأخر', [
        ('التاريخ', 13), ('كود الطالب', 14), ('اسم الطالب', 34), ('الصف', 26), ('الحالة', 12), ('ولي الأمر', 26),
        ('هاتف ولي الأمر', 16), ('ولي الأمر الثاني', 26), ('هاتف ولي الأمر الثاني', 18), ('الاتصال بالأسرة', 16), ('السبب أو الملاحظة', 40),
    ], ([r.date, r.enrollment.student.student_code, r.enrollment.student.name, r.enrollment.class_name,
         statuses[r.status], r.enrollment.student.parent_name, r.enrollment.student.parent_phone,
         r.enrollment.student.parent2_name, r.enrollment.student.parent2_phone, contacts.get(r.contact, ''), r.note] for r in away))
    return _response(book, 'الحضور', period)


def import_template(grades):
    """
    The empty file a school fills in to add its students (student_import.py).
    Phones, codes and document numbers are text cells, so Excel keeps their
    first 0; grades and the other fixed words are chosen from a list.
    """
    book = Workbook()
    sheet = book.active
    sheet.title = 'الطلاب'
    sheet.sheet_view.rightToLeft = True
    sheet.freeze_panes = 'A2'
    letters = {}
    for index, (field, heading, width, required, _) in enumerate(student_import.COLUMNS, start=1):
        letters[field] = letter = get_column_letter(index)
        column = sheet.column_dimensions[letter]
        column.width = width
        column.number_format = 'dd/mm/yyyy' if field in ('birth_date', 'joined_on') else '@'
        cell = sheet.cell(1, index, f'{heading} *' if required else heading)
        cell.font, cell.fill = HEADER_FONT, HEADER_FILL
        cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)

    lists = book.create_sheet('القوائم')
    lists.sheet_view.rightToLeft = True
    words = [
        ('grade_level', 'صفوف المدرسة', [g.name for g in grades]),
        ('specialization', 'التخصص', ['علمي', 'أدبي']),
        ('gender', 'الجنس', [name for _, name in Student.GENDERS]),
        ('id_document', 'نوع الوثيقة', [name for _, name in Student.ID_DOCUMENTS]),
    ]
    for index, (field, heading, values) in enumerate(words, start=1):
        letter = get_column_letter(index)
        lists.column_dimensions[letter].width = 24
        lists.cell(1, index, heading).font = HEADER_FONT
        for row, value in enumerate(values, start=2):
            lists.cell(row, index, value).data_type = 's'
        if values:
            choice = DataValidation(type='list', formula1=f"'القوائم'!${letter}$2:${letter}${len(values) + 1}",
                                    allow_blank=True, showErrorMessage=True, errorTitle='قيمة غير معروفة',
                                    error='اختر من القائمة.')
            choice.add(f'{letters[field]}2:{letters[field]}{student_import.MAX_STUDENTS + 1}')
            sheet.add_data_validation(choice)

    notes = book.create_sheet('تعليمات')
    notes.sheet_view.rightToLeft = True
    notes.column_dimensions['A'].width = 110
    for line in (
        'اكتب كل طالب في سطر من ورقة «الطلاب»، ولا تغيّر سطر العناوين.',
        'الأعمدة التي عليها * مطلوبة. الباقي يمكن تركه فارغاً وإكماله لاحقاً.',
        'كود الطالب: إن تركته فارغاً أعطى النظام الطالب رقماً متسلسلاً.',
        'الصف: اختره من القائمة. أسماء الصفوف هي المسجلة في إعدادات المدرسة.',
        'الفصل: مثل أ أو ب، للصفوف المقسّمة إلى فصول فقط. الفصل غير الموجود يُضاف إلى الصف عند الحفظ.',
        'التخصص: للصفوف التي فيها علمي وأدبي فقط.',
        'تاريخ الميلاد: اليوم ثم الشهر ثم السنة، مثل 25/03/2015.',
        'ولي الأمر الثاني: اختياري، مثل الأم أو العم. اكتب اسمه وهاتفه معاً، وصلته بالطالب بين قوسين.',
        'نوع الوثيقة: إن تركته فارغاً فالرقم رقم وطني.',
        f'الحد الأقصى في الملف الواحد {student_import.MAX_STUDENTS} طالب.',
    ):
        notes.append([line])
    return _response(book, 'نموذج إضافة الطلاب')


# --------------------------------------------------------------- finance

def receipts(rows, summary, period):
    """
    Receipts, with a second sheet of totals by method. A voided amount has
    its own column, so adding up «المبلغ» gives the money really received.
    """
    def covered(payment):
        if payment.voided_at:
            return [a['description'] for a in payment.voided_allocations]
        return [a.charge.description for a in payment.allocations.all()]

    def line(r):
        p, void = r.payment, r.payment.voided_at
        return [r.number, p.paid_at, r.created_at, r.student.name, r.student.student_code,
                p.enrollment.grade_level.name, p.enrollment.academic_year.name,
                None if void else r.amount, p.get_method_display(), p.reference, '، '.join(covered(p)),
                _user_name(p.received_by), 'ملغى' if void else 'سارٍ', r.amount if void else None,
                p.void_reason if void else '', _user_name(p.voided_by) if void else '']

    book = Workbook(write_only=True)
    _sheet(book, 'الإيصالات', [
        ('رقم الإيصال', 12), ('تاريخ الدفع', 13), ('تاريخ الإدخال', 13), ('اسم الطالب', 32), ('كود الطالب', 14),
        ('الصف', 20), ('العام الدراسي', 14), ('المبلغ', 14), ('طريقة الدفع', 14), ('رقم العملية', 20),
        ('البنود', 32), ('المستلم', 20), ('الحالة', 10), ('مبلغ ملغى', 14), ('سبب الإلغاء', 28), ('ألغاه', 20),
    ], (line(r) for r in rows))
    totals = [[m['label'], m['count'], m['amount']] for m in summary['methods']]
    totals.append(['المجموع', summary['count'], summary['total']])
    if summary['exam']:
        totals.append(['منه رسوم امتحان الشهادة (ليست من دخل المدرسة)', None, summary['exam']])
    _sheet(book, 'المجاميع', [('طريقة الدفع', 20), ('عدد الإيصالات', 14), ('المبلغ', 16)], totals)
    return _response(book, 'الإيصالات', period)


def arrears(report):
    """The arrears report: a sheet per student and a sheet per family (one call, one total)."""
    book = Workbook(write_only=True)
    _sheet(book, 'حسب الطالب', [
        ('اسم الطالب', 32), ('كود الطالب', 14), ('الصف', 24), ('حالة القيد', 16), ('هاتف ولي الأمر', 16),
        ('المتبقي', 14), ('منه متأخر', 14), ('تحويل بانتظار التأكيد', 20),
    ], ([r['student_name'], r['student_code'], r['class_name'], r['status_display'], r['parent_phone'],
         r['remaining'], r['overdue'], r['waiting'] or None] for r in report['rows']))
    _sheet(book, 'حسب الأسرة', [
        ('هاتف ولي الأمر', 16), ('ولي الأمر الثاني', 26), ('هاتف ولي الأمر الثاني', 18), ('عدد الطلاب', 12), ('الطلاب', 50), ('المتبقي', 14), ('منه متأخر', 14),
        ('تحويل بانتظار التأكيد', 20),
    ], ([f['parent_phone'], f['parent2_name'], f['parent2_phone'], len(f['students']), '، '.join(s['student_name'] for s in f['students']),
         f['remaining'], f['overdue'], f['waiting'] or None] for f in report['families']))
    return _response(book, f"المتأخرات {report['year']}")


def expenses(rows, period):
    def line(x):
        void = x.voided_at
        return [x.spent_on, x.category.name, x.stage.name if x.stage else 'عام للمدرسة', x.description, x.payee,
                None if void else x.amount, x.get_method_display(), x.reference, _user_name(x.created_by),
                'ملغى' if void else 'سارٍ', x.amount if void else None, x.void_reason, _user_name(x.voided_by)]

    book = Workbook(write_only=True)
    _sheet(book, 'المصروفات', [
        ('التاريخ', 13), ('البند', 20), ('المرحلة', 18), ('البيان', 40), ('المستفيد', 24), ('المبلغ', 14),
        ('طريقة الدفع', 14), ('رقم العملية', 20), ('سجّله', 20), ('الحالة', 10), ('مبلغ ملغى', 14),
        ('سبب الإلغاء', 28), ('ألغاه', 20),
    ], (line(x) for x in rows))
    return _response(book, 'المصروفات', period)


def changes(rows, period):
    """The change log, one line for each thing that changed."""
    from .changes import labelled  # it opens this module for the download

    def value(item, side):
        text = item[side]
        if text and item['type'] == 'money':
            return Decimal(text)
        return datetime.date.fromisoformat(text) if text and item['type'] == 'date' else text

    def lines():
        for r in rows.iterator(chunk_size=500):
            at = timezone.localtime(r.created_at).replace(tzinfo=None)
            for i in labelled(r.items):
                yield [r.created_at, f'{at:%H:%M}', _user_name(r.user), r.get_action_display(), r.subject, r.code,
                       i['label'], i['of'], value(i, 'old'), value(i, 'new')]

    book = Workbook(write_only=True)
    _sheet(book, 'سجل التعديلات', [
        ('التاريخ', 13), ('الوقت', 9), ('المستخدم', 20), ('العملية', 24), ('الطالب أو الخطة', 34), ('كود الطالب', 13),
        ('ما تغيّر', 20), ('البند والعام', 32), ('قبل', 26), ('بعد', 26),
    ], lines())
    return _response(book, 'سجل التعديلات', period)


def exam_fees(year, grades, lists, remittances):
    """Exam fees: the figures by grade, every student's fee, and what was handed on to the authority."""
    book = Workbook(write_only=True)
    _sheet(book, 'حسب الصف', [
        ('الصف', 24), ('عدد الطلاب', 12), ('سدّدوا', 12), ('المطلوب', 14), ('المحصّل', 14), ('المورَّد', 14),
        ('الباقي لدى المدرسة', 18),
    ], ([g['name'], g['students'], g['settled'], g['billed'], g['collected'], g['remitted'], g['held']]
        for g in grades))
    _sheet(book, 'الطلاب', [
        ('الصف', 24), ('اسم الطالب', 32), ('كود الطالب', 14), ('هاتف ولي الأمر', 16), ('الرسم', 14), ('المدفوع', 14),
        ('المتبقي', 14), ('الحالة', 16),
    ], ([s['class_name'], s['name'], s['code'], s['parent_phone'], s['fee'], s['paid'], s['remaining'],
         'لم يصدر له رسم' if s['fee'] is None else 'مسدد' if s['remaining'] <= 0 else 'عليه متبقٍ']
        for _, rows in lists for s in rows))
    _sheet(book, 'التوريد', [
        ('التاريخ', 13), ('الصف', 24), ('المبلغ', 14), ('الجهة', 28), ('رقم إيصال الجهة', 18), ('طريقة الدفع', 14),
        ('رقم العملية', 20), ('الملاحظة', 32), ('سجّله', 20), ('الحالة', 10), ('سبب الإلغاء', 28), ('ألغاه', 20),
    ], ([r.paid_on, r.grade_level.name, r.amount, r.paid_to, r.receipt_number, r.get_method_display(), r.reference,
         r.note, _user_name(r.created_by), 'ملغى' if r.voided_at else 'سارٍ', r.void_reason, _user_name(r.voided_by)]
        for r in remittances))
    return _response(book, f'رسوم الامتحان {year.name}')


def cash(counts, moves):
    """Every count of the cash box and what explains it, then the cash moved in and out of it."""
    def state(x):
        return ['ملغى' if x.voided_at else 'سارٍ', x.void_reason, _user_name(x.voided_by)]

    def line(x):
        moved = [Decimal(x.moved.get(key, '0')) if x.moved else None for key in (
            'fees', 'moved_in', 'expenses', 'salaries', 'advances', 'exam_fees', 'moved_out')]
        return [f'{timezone.localtime(x.counted_at):%Y-%m-%d %H:%M}', x.opening, *moved, x.expected, x.counted,
                x.difference, x.note, _user_name(x.counted_by), *state(x)]

    void = [('الحالة', 10), ('سبب الإلغاء', 28), ('ألغاه', 20)]
    book = Workbook(write_only=True)
    _sheet(book, 'عدّ النقد', [
        ('وقت العدّ', 18), ('العدّ السابق', 14), ('رسوم نقدية', 14), ('أُدخل إلى الصندوق', 16), ('مصروفات', 14),
        ('رواتب', 14), ('سلف', 14), ('توريد رسوم امتحان', 16), ('أُخرج من الصندوق', 16), ('المتوقع', 14), ('المعدود', 14), ('الفرق', 14),
        ('السبب أو الملاحظة', 36), ('عدّه', 20), *void,
    ], (line(x) for x in counts))
    _sheet(book, 'حركات الصندوق', [
        ('الوقت', 18), ('الحركة', 18), ('إدخال', 14), ('إخراج', 14), ('الملاحظة', 36), ('سجّلها', 20), *void,
    ], ([f'{timezone.localtime(x.created_at):%Y-%m-%d %H:%M}', x.get_kind_display(),
         *((x.amount, None) if x.kind in x.IN else (None, x.amount)), x.note, _user_name(x.created_by), *state(x)]
        for x in moves))
    return _response(book, 'عدّ النقد')


# ----------------------------------------------------------------- exams

def _mark(cell):
    if cell['applies'] and cell['status'] == Score.PRESENT:
        return Decimal(cell['score']).normalize() + 0
    return dict(Score.STATUSES).get(cell.get('status'), '')


def exam_marks(exam_list, name, scope_of=None, section=None):
    """
    One sheet of marks per exam, after a sheet that lists the exams and how
    far each has got (marks still being entered are not a result).
    `scope_of(exam)` limits a teacher to the subjects and classes they enter,
    without totals or ranks, and `section` ('none', or an id) to one class,
    as on the marks sheet itself.
    """
    book = Workbook(write_only=True)
    _sheet(book, 'الامتحانات', [
        ('الورقة', 8), ('الامتحان', 32), ('الصف', 20), ('العام الدراسي', 14), ('النوع', 20), ('التاريخ', 13),
        ('الحالة', 16),
    ], ([n, e.name, e.grade_level.name, e.academic_year.name, e.get_kind_display(), e.exam_date,
         e.get_status_display()] for n, e in enumerate(exam_list, start=1)))
    tracks = dict(Student.SPECIALIZATIONS)
    for n, exam in enumerate(exam_list, start=1):
        subjects, rows = exams.compute_results(exam)
        if scope_of is not None:
            subjects, rows = exams.within_scope(scope_of(exam), subjects, rows)
        if section:
            rows = [r for r in rows if str(r['section'] or 'none') == section]
        by_section = any(r['section'] for r in rows)
        by_track = exam.grade_level.has_specialization
        columns = [('كود الطالب', 14), ('اسم الطالب', 32)] + ([('الفصل', 10)] if by_section else [])
        columns += [('التخصص', 10)] if by_track else []
        for s in subjects:
            track = f' ({tracks[s.specialization]})' if s.specialization else ''
            columns.append((f'{s.subject.name}{track} من {s.max_score.normalize():f}', 14))
        if scope_of is None:
            columns += [('المجموع', 12), ('من', 10), ('النسبة %', 10), ('النتيجة', 14), ('الترتيب', 10)]
            columns += [('الترتيب في الفصل', 12)] if by_section else []
            columns += [('مواد الرسوب', 30)]

        def line(r):
            marks = {c['exam_subject']: c for c in r['cells']}
            row = [r['student_code'], r['student_name']] + ([r['section_name']] if by_section else [])
            row += [tracks[r['specialization']]] if by_track else []
            row += [_mark(marks[s.pk]) for s in subjects]
            if scope_of is None:
                row += [Decimal(r['total']), Decimal(r['max_total']),
                        Decimal(r['percentage']) if r['percentage'] is not None else None,
                        OUTCOMES[r['outcome']], r['rank']]
                row += [r['section_rank']] if by_section else []
                row += ['، '.join(r['failed_subjects'])]
            return row

        _sheet(book, f'{n} {exam.grade_level.name} {exam.name}', columns, (line(r) for r in rows))
    return _response(book, name)
