"""
Exam operations: creating an exam from the grade's subjects, entering
scores, the review workflow and computing results.
"""

from decimal import Decimal, ROUND_HALF_UP

from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError

from .models import (
    Enrollment, Exam, ExamEvent, ExamSubject, GradeSubject, Score, ScoreChange, TeacherAssignment,
)
from .permissions import ACADEMIC, ADMIN, TEACHER
from .permissions import effective_role as get_role  # a stage manager acts as the owner

EXCLUDED_STATUSES = (Enrollment.STATUS_WITHDRAWN, Enrollment.STATUS_TRANSFERRED)


# ------------------------------------------------------------- creation

@transaction.atomic
def create_exam(academic_year, grade_level, name, kind='final', exam_date=None, user=None):
    if Exam.objects.filter(academic_year=academic_year, grade_level=grade_level, name=name).exists():
        raise ValidationError({'name': 'يوجد امتحان بهذا الاسم لهذا الصف في هذا العام.'})
    grade_subjects = list(GradeSubject.objects.filter(grade_level=grade_level, subject__is_active=True))
    if not grade_subjects:
        raise ValidationError({
            'grade_level': 'لم تُحدَّد مواد لهذا الصف. أضفها من الإعدادات ← المواد أولاً.'
        })
    exam = Exam.objects.create(
        academic_year=academic_year, grade_level=grade_level, name=name, kind=kind,
        exam_date=exam_date, created_by=user,
    )
    for gs in grade_subjects:
        ExamSubject.objects.create(
            exam=exam, subject=gs.subject, specialization=gs.specialization,
            max_score=gs.max_score, pass_score=gs.pass_score,
        )
    ExamEvent.objects.create(exam=exam, action='created', user=user)
    return exam


def exam_enrollments(exam):
    """Students sitting the exam: its year and grade, minus those who left."""
    return Enrollment.objects.filter(
        academic_year=exam.academic_year, grade_level=exam.grade_level,
    ).exclude(status__in=EXCLUDED_STATUSES).select_related('student', 'section').order_by('student__name')


# ---------------------------------------------------------- permissions

def entry_scope(user, exam):
    """
    What this user may enter: {ExamSubject id: None, for every student, or
    the ids of the classes (فصول) they teach it in}.
    """
    role = get_role(user)
    subjects = exam.subjects.all()
    if role in (ADMIN, ACADEMIC):
        return {s.pk: None for s in subjects}
    if role != TEACHER:
        return {}
    taught = {}
    for subject, section in TeacherAssignment.objects.filter(
            user=user, grade_level=exam.grade_level).values_list('subject_id', 'section_id'):
        if section is None or taught.get(subject, ()) is None:
            taught[subject] = None
        else:
            taught.setdefault(subject, set()).add(section)
    return {s.pk: taught[s.subject_id] for s in subjects if s.subject_id in taught}


def may_enter(scope, exam_subject_id, section_id):
    return exam_subject_id in scope and (scope[exam_subject_id] is None or section_id in scope[exam_subject_id])


def within_scope(scope, subjects, rows):
    """A teacher's part of `compute_results`: their subjects and students, without totals or ranks."""
    kept = []
    for r in rows:
        if any(may_enter(scope, pk, r['section']) for pk in scope):
            kept.append({
                **{k: r[k] for k in ('enrollment', 'student', 'student_name', 'student_code', 'specialization',
                                     'section', 'section_name')},
                'cells': [c if may_enter(scope, c['exam_subject'], r['section'])
                          else {'exam_subject': c['exam_subject'], 'applies': False}
                          for c in r['cells'] if c['exam_subject'] in scope],
            })
    return [s for s in subjects if s.pk in scope], kept


def taught_by(user, enrollments):
    """The enrollments in the grades and classes a teacher is assigned to."""
    return enrollments.filter(Exists(TeacherAssignment.objects.filter(
        Q(section__isnull=True) | Q(section=OuterRef('section')), user=user, grade_level=OuterRef('grade_level'))))


# --------------------------------------------------------------- scores

class ScoreConflict(APIException):
    status_code = 409
    default_detail = 'تغيّرت بعض الدرجات بعد أن فتحت الكشف.'


def _matches(score, was):
    """Whether the saved score is still what the device saw (`was`: null or {status, score})."""
    if not isinstance(was, dict):
        return score is None
    if score is None or score.status != was.get('status'):
        return False
    if was.get('score') in (None, ''):
        return score.score is None
    try:
        return score.score == Decimal(str(was['score']))
    except Exception:
        return False


@transaction.atomic
def save_scores(exam, entries, user):
    """
    Save a batch of scores: [{exam_subject, enrollment, status, score}].
    Only while the exam is in draft, only for subjects the user may enter,
    and only for students sitting the exam. Changes to existing scores are
    logged. Returns the number of scores created or changed.

    An entry may carry `was`: the score the device showed before it was
    edited. If the saved score has changed since (a correction made while
    the device was offline), nothing is saved and ScoreConflict names them,
    so a late upload never overwrites a newer correction unseen.
    """
    exam = Exam.objects.select_for_update().get(pk=exam.pk)
    if exam.status != Exam.STATUS_DRAFT:
        raise ValidationError('لا يمكن تعديل الدرجات إلا في مرحلة الرصد. اطلب إعادة فتح الامتحان.')

    allowed = entry_scope(user, exam)
    exam_subjects = {s.pk: s for s in exam.subjects.select_related('subject')}
    enrollments = {e.pk: e for e in exam_enrollments(exam)}
    changed = 0
    errors = []
    conflicts = []

    for i, entry in enumerate(entries):
        if not isinstance(entry, dict):
            errors.append(f'السطر {i + 1}: صيغة غير صالحة.')
            continue
        es = exam_subjects.get(entry.get('exam_subject'))
        enrollment = enrollments.get(entry.get('enrollment'))
        if es is None or enrollment is None:
            errors.append(f'السطر {i + 1}: مادة أو طالب لا يخص هذا الامتحان.')
            continue
        if not may_enter(allowed, es.pk, enrollment.section_id):
            raise PermissionDenied(f'ليست لديك صلاحية رصد مادة {es.subject.name} للطالب {enrollment.student.name}.')
        if not es.applies_to(enrollment):
            errors.append(f'{enrollment.student.name}: مادة {es.subject.name} ليست من مواد تخصصه.')
            continue

        status = entry.get('status') or Score.PRESENT
        if status not in dict(Score.STATUSES):
            errors.append(f'السطر {i + 1}: حالة غير معروفة.')
            continue
        value = entry.get('score')
        existing = Score.objects.filter(exam_subject=es, enrollment=enrollment).first()
        if 'was' in entry and not _matches(existing, entry['was']):
            conflicts.append(f'{enrollment.student.name} — {es.subject.name}')
            continue
        if status == Score.PRESENT:
            if value in (None, ''):
                # An empty cell clears the score (back to "not entered").
                deleted, _ = Score.objects.filter(exam_subject=es, enrollment=enrollment).delete()
                changed += deleted
                continue
            try:
                value = Decimal(str(value))
            except Exception:
                errors.append(f'{enrollment.student.name} — {es.subject.name}: درجة غير صالحة.')
                continue
            if value < 0 or value > es.max_score:
                errors.append(
                    f'{enrollment.student.name} — {es.subject.name}: الدرجة يجب أن تكون بين 0 و{es.max_score:g}.'
                )
                continue
        else:
            value = None

        if existing is None:
            Score.objects.create(
                exam_subject=es, enrollment=enrollment, status=status, score=value, entered_by=user,
            )
            changed += 1
        elif existing.status != status or existing.score != value:
            ScoreChange.objects.create(
                score=existing, old_status=existing.status, old_score=existing.score,
                new_status=status, new_score=value, changed_by=user,
                reason=(entry.get('reason') or '')[:300],
            )
            existing.status = status
            existing.score = value
            existing.entered_by = user
            existing.save()
            changed += 1

    if conflicts:
        raise ScoreConflict({
            'error': 'تغيّرت هذه الدرجات بعد أن فتحت الكشف، فلم يُحفظ شيء: ' + '، '.join(conflicts[:10])
                     + '. افتح الكشف من جديد لترى الدرجات الحالية، ثم أعد إدخال ما يلزم.',
            'conflicts': conflicts,
        })
    if errors:
        # Nothing is saved when any row is invalid.
        raise ValidationError({'scores': errors})
    return changed


# ------------------------------------------------------------- workflow

TRANSITIONS = {
    # action: (from statuses, to status, roles, reason required)
    'submit': ((Exam.STATUS_DRAFT,), Exam.STATUS_SUBMITTED, (ADMIN, ACADEMIC), False),
    'return': ((Exam.STATUS_SUBMITTED,), Exam.STATUS_DRAFT, (ADMIN,), True),
    'approve': ((Exam.STATUS_SUBMITTED,), Exam.STATUS_APPROVED, (ADMIN,), False),
    'publish': ((Exam.STATUS_APPROVED,), Exam.STATUS_PUBLISHED, (ADMIN,), False),
    'reopen': ((Exam.STATUS_APPROVED, Exam.STATUS_PUBLISHED), Exam.STATUS_DRAFT, (ADMIN,), True),
}
EVENT_FOR = {'submit': 'submitted', 'return': 'returned', 'approve': 'approved',
             'publish': 'published', 'reopen': 'reopened'}


@transaction.atomic
def transition(exam, action, user, reason=''):
    exam = Exam.objects.select_for_update().get(pk=exam.pk)
    if action not in TRANSITIONS:
        raise ValidationError({'action': 'إجراء غير معروف.'})
    sources, target, roles, needs_reason = TRANSITIONS[action]
    if get_role(user) not in roles:
        raise PermissionDenied('ليست لديك صلاحية لهذا الإجراء.')
    if exam.status not in sources:
        raise ValidationError({'action': f'لا يمكن تنفيذ هذا الإجراء والامتحان في حالة «{exam.get_status_display()}».'})
    reason = (reason or '').strip()
    if needs_reason and not reason:
        raise ValidationError({'reason': 'اذكر السبب.'})
    if action == 'submit':
        missing = missing_summary(exam)['total_missing']
        if missing:
            raise ValidationError({'action': f'لا يزال {missing} درجة غير مرصودة. أكمل الرصد أو سجّل الغياب/الإعفاء.'})
    exam.status = target
    exam.save(update_fields=['status', 'updated_at'])
    ExamEvent.objects.create(exam=exam, action=EVENT_FOR[action], user=user, reason=reason[:300])
    return exam


# -------------------------------------------------------------- results

def _q(value):
    return Decimal(value).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)


def compute_results(exam, enrollments=None):
    """
    Per student: score cells, total, max, percentage and outcome.

    outcome: 'passed' (every subject present and at or above its pass
    mark), 'failed' (some subject below pass or absent), 'incomplete'
    (some subject not entered yet). Exempt subjects are left out.
    Rank is shared by equal percentages and only given to complete rows.
    """
    subjects = list(exam.subjects.select_related('subject'))
    enrollments = list(enrollments if enrollments is not None else exam_enrollments(exam))
    scores = {
        (s.enrollment_id, s.exam_subject_id): s
        for s in Score.objects.filter(exam_subject__exam=exam, enrollment__in=enrollments)
    }
    rows = []
    for e in enrollments:
        cells, total, maximum = [], Decimal('0'), Decimal('0')
        failed_subjects, missing = [], 0
        for es in subjects:
            if not es.applies_to(e):
                cells.append({'exam_subject': es.pk, 'applies': False})
                continue
            sc = scores.get((e.pk, es.pk))
            cell = {'exam_subject': es.pk, 'applies': True, 'status': None, 'score': None, 'passed': None}
            if sc is None:
                missing += 1
            elif sc.status == Score.EXEMPT:
                cell['status'] = Score.EXEMPT
            elif sc.status == Score.ABSENT:
                cell['status'] = Score.ABSENT
                cell['passed'] = False
                maximum += es.max_score
                failed_subjects.append(es.subject.name)
            else:
                cell.update(status=Score.PRESENT, score=str(sc.score), passed=sc.score >= es.pass_score)
                total += sc.score
                maximum += es.max_score
                if sc.score < es.pass_score:
                    failed_subjects.append(es.subject.name)
            cells.append(cell)
        if missing:
            outcome = 'incomplete'
        elif failed_subjects:
            outcome = 'failed'
        else:
            outcome = 'passed'
        percentage = _q(total * 100 / maximum) if maximum else None
        rows.append({
            'enrollment': e.pk,
            'student': e.student_id,
            'student_name': e.student.name,
            'student_code': e.student.student_code,
            'specialization': e.specialization,
            'section': e.section_id,
            'section_name': e.section.name if e.section_id else '',
            'cells': cells,
            'total': str(_q(total)),
            'max_total': str(_q(maximum)),
            'percentage': str(percentage) if percentage is not None else None,
            'missing': missing,
            'failed_subjects': failed_subjects,
            'outcome': outcome,
            'rank': None,
            'rank_of': None,
            'section_rank': None,
            'section_rank_of': None,
        })

    # Tracks (علمي / أدبي) sit different subjects, so each is ranked on its
    # own: «الثالث من 20 في العلمي», never against the other track.
    by_track = exam.grade_level.has_specialization
    complete = [r for r in rows if r['outcome'] != 'incomplete' and r['percentage'] is not None]
    _rank(complete, 'rank', lambda r: r['specialization'] if by_track else '')
    _rank([r for r in complete if r['section']], 'section_rank',
          lambda r: (r['section'], r['specialization'] if by_track else ''))
    return subjects, rows


def _rank(rows, field, group_of):
    """Set `field` and `field`_of on each row: its place by percentage among the rows of its group."""
    groups = {}
    for r in rows:
        groups.setdefault(group_of(r), []).append(r)
    for ranked in groups.values():
        ranked.sort(key=lambda r: Decimal(r['percentage']), reverse=True)
        previous, rank = None, 0
        for position, row in enumerate(ranked, start=1):
            if row['percentage'] != previous:
                rank, previous = position, row['percentage']
            row[field], row[f'{field}_of'] = rank, len(ranked)


def missing_summary(exam, scope=None):
    """How many scores are still to be entered, per subject (within a teacher's `entry_scope`, when given)."""
    subjects = list(exam.subjects.select_related('subject'))
    enrollments = list(exam_enrollments(exam))
    entered = {}
    for es_id, enr_id in Score.objects.filter(exam_subject__exam=exam).values_list('exam_subject_id', 'enrollment_id'):
        entered.setdefault(es_id, set()).add(enr_id)
    per_subject = []
    total = 0
    for es in subjects:
        if scope is not None and es.pk not in scope:
            continue
        expected = [e for e in enrollments if es.applies_to(e)
                    and (scope is None or may_enter(scope, es.pk, e.section_id))]
        missing = [e for e in expected if e.pk not in entered.get(es.pk, set())]
        total += len(missing)
        per_subject.append({
            'exam_subject': es.pk,
            'subject_name': es.subject.name,
            'expected': len(expected),
            'missing': len(missing),
            'missing_students': [e.student.name for e in missing[:50]],
        })
    return {'total_missing': total, 'subjects': per_subject}
