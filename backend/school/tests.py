import datetime
import io
import tempfile
import uuid
from pathlib import Path
from unittest import mock
from urllib.parse import unquote
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models.deletion import ProtectedError
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import TestCase, TransactionTestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from openpyxl import Workbook, load_workbook
from rest_framework.test import APIClient

from school import arabic, services
from school.tenancy import activate, deactivate, viewing_stages
from school import analytics, subscriptions
from school.models import (
    Section,
    AcademicYear, Announcement, Attendance, ChangeLog, Lesson, LessonCover, PayrollLine, Rider, TeacherAbsence, PendingTransfer, SalaryPayment, CashCount, CashMove, CertificateCandidate, Charge, Enrollment, FeePlan, FeePlanItem, GradeLevel, Payment,
    PaymentAllocation, Receipt, Result, StaffProfile, StudentLetter, Student, SubjectResult,
    Exam, ExamSubject, GradeSubject, Score, ScoreChange, Subject, TeacherAssignment,
    Employee, Expense, ExpenseCategory, PayrollRun, SalaryAdvance, School, ContactMessage, Plan, Subscription, SubscriptionPayment, Visit,
    SchoolPage, PortalAccount, Conversation,
)


def as_operator(client, user):
    """Sign `client` in as the platform operator the way production requires: with two-step sign-in."""
    client.force_authenticate(user, token={'mfa': True})

User = get_user_model()


class Fixture(TestCase):
    """Two years, the three secondary grades, a 5 x 100,000 plan per grade."""

    def setUp(self):
        # The data migrations create the original school with grades and a
        # year; tests run inside that school, starting from a clean slate.
        self.school = School.objects.order_by('id').first()
        self.addCleanup(deactivate, activate(self.school))
        FeePlanItem.objects.all().delete()
        FeePlan.objects.all().delete()
        AcademicYear.objects.all().delete()
        GradeLevel.objects.all().delete()

        self.y1 = AcademicYear.objects.create(
            name='2025-2026', start_date=datetime.date(2025, 7, 1),
            end_date=datetime.date(2026, 6, 30), is_current=True,
        )
        self.y2 = AcademicYear.objects.create(
            name='2026-2027', start_date=datetime.date(2026, 7, 1),
            end_date=datetime.date(2027, 6, 30),
        )
        self.g6 = GradeLevel.objects.create(stage='primary', name='السادس الابتدائي', order=16)
        self.g7 = GradeLevel.objects.create(stage='intermediate', name='الأول المتوسط', order=21)
        self.g8 = GradeLevel.objects.create(stage='secondary', name='الثالث الثانوي', order=33,
                                            has_specialization=True)
        self.inactive = GradeLevel.objects.create(stage='kg', name='الروضة', order=1, is_active=False)
        for year in (self.y1, self.y2):
            for grade in (self.g6, self.g7, self.g8):
                plan = FeePlan.objects.create(academic_year=year, grade_level=grade)
                for n in range(1, 6):
                    FeePlanItem.objects.create(
                        plan=plan, kind='tuition', installment_number=n,
                        description=f'القسط {n}', amount=100000,
                        due_date=datetime.date(2020, 1, n) if n <= 2 else None,
                    )

        # The school's own admin; the platform operator works apart (self.platform).
        self.admin = User.objects.create_user('admin', 'a@example.com', 'pw-for-tests')
        StaffProfile.objects.create(user=self.admin, role=StaffProfile.ROLE_ADMIN, school=self.school)
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.operator_user = User.objects.create_superuser('platform-op', 'op@example.com', 'pw-for-tests')
        self.platform = APIClient()
        as_operator(self.platform, self.operator_user)

    def make_user(self, role, username=None):
        user = User.objects.create_user(username or role, password='pw-for-tests')
        StaffProfile.objects.create(user=user, role=role, school=self.school)
        client = APIClient()
        client.force_authenticate(user)
        return user, client

    def create_student(self, code='S1', grade=None, client=None, **extra):
        data = {
            'student_code': code, 'name': f'Student {code}', 'parent_name': 'Parent',
            'parent_phone': '0912345678', 'grade_level': (grade or self.g6).pk,
        }
        data.update(extra)
        res = (client or self.client).post('/api/students/', data, format='json')
        return res

    def student(self, code='S1', grade=None):
        res = self.create_student(code, grade)
        self.assertEqual(res.status_code, 201, res.data)
        student = Student.objects.get(student_code=code)
        return student, student.enrollments.get()

    def pay(self, enrollment, amount, client=None, **extra):
        data = {'enrollment_id': enrollment.pk, 'amount': amount}
        data.update(extra)
        return (client or self.client).post('/api/payments/', data, format='json')


class EnrollmentMoneyAccessTests(Fixture):
    def test_teacher_cannot_read_enrollment_fee_totals(self):
        _, e = self.student('M1')
        _, teacher = self.make_user(StaffProfile.ROLE_TEACHER)
        self.assertEqual(teacher.get('/api/enrollments/').status_code, 403)
        self.assertEqual(teacher.get(f'/api/enrollments/{e.pk}/').status_code, 403)
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        self.assertEqual(registrar.get(f'/api/enrollments/{e.pk}/').status_code, 200)

    def test_academic_staff_see_the_student_but_not_the_money(self):
        s, e = self.student('M2')
        self.pay(e, 50000)
        _, academic = self.make_user(StaffProfile.ROLE_ACADEMIC)
        self.assertEqual(academic.get(f'/api/enrollments/{e.pk}/').status_code, 403)
        data = academic.get(f'/api/students/{s.pk}/').data
        self.assertEqual(data['student_code'], 'M2')
        self.assertNotIn('receipts', data)
        self.assertNotIn('totals', data['enrollments'][0])
        self.assertNotIn('charges', data['enrollments'][0])
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        data = registrar.get(f'/api/students/{s.pk}/').data
        self.assertEqual(len(data['receipts']), 1)
        self.assertIn('totals', data['enrollments'][0])


class BadInputTests(Fixture):
    """Values a person mistyped get a 400 with an Arabic message, not a server error."""

    def test_bad_query_values_and_nan_are_rejected_not_crashed(self):
        _, e = self.student('B1')
        for url in ('/api/students/?grade=abc', '/api/payments/?student=x1',
                    '/api/expenses/?from=2026-13-40', '/api/reports/arrears/?grade=zz'):
            res = self.client.get(url)
            self.assertEqual(res.status_code, 400, url)
            self.assertIn('error', res.data)
        res = self.client.post(f'/api/enrollments/{e.pk}/discount/', {'percent': 'NaN', 'reason': 'منحة'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_form_encoded_false_turns_a_setting_off(self):
        self.client.patch('/api/portal-settings/', {'portal_show_rank': True}, format='json')
        res = self.client.patch('/api/portal-settings/', {'portal_show_rank': 'false'})  # multipart form
        self.assertEqual(res.status_code, 200)
        self.school.refresh_from_db()
        self.assertFalse(self.school.portal_show_rank)
        self.assertEqual(self.client.patch('/api/portal-settings/', {'portal_show_rank': 'maybe'}).status_code, 400)

    def test_receipt_search_by_a_full_phone_number(self):
        _, e = self.student('B2')
        self.assertEqual(self.pay(e, 1000).status_code, 201)
        res = self.client.get('/api/receipts/?q=249912345678901234')
        self.assertEqual(res.status_code, 200)


class ReceiptListQueryTests(Fixture):
    def test_receipt_list_queries_do_not_grow_per_receipt(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        _, e = self.student('Q1')

        def count():
            with CaptureQueriesContext(connection) as ctx:
                self.assertEqual(self.client.get('/api/receipts/').status_code, 200)
            return len(ctx.captured_queries)

        self.pay(e, 1000)
        one = count()
        for _ in range(5):
            self.pay(e, 1000)
        self.assertEqual(count(), one)


class CoOwnerTakeoverTests(Fixture):
    def test_an_owner_who_runs_other_schools_is_changed_only_by_themself(self):
        from school.models import SchoolOwnership
        other = School.objects.create(name='مدرسة أخرى', slug='other-co')
        co, co_client = self.make_user(StaffProfile.ROLE_ADMIN, 'co-owner')
        SchoolOwnership.objects.create(user=co, school=other)
        url = f'/api/users/{co.pk}/'
        row = next(u for u in self.client.get('/api/users/').data if u['id'] == co.pk)
        self.assertTrue(row['runs_other_schools'])
        for data in ({'password': 'Taken-over-2026!'}, {'email': 'me@example.com'},
                     {'role': 'finance'}, {'is_active': False}):
            self.assertEqual(self.client.patch(url, data, format='json').status_code, 400, data)
        co.refresh_from_db()
        self.assertTrue(co.is_active)
        self.assertTrue(co.check_password('pw-for-tests'))
        # They still change their own account, and a single-school co-owner can still be helped.
        self.assertEqual(co_client.patch(url, {'email': 'co@example.com'}, format='json').status_code, 200)
        solo, _ = self.make_user(StaffProfile.ROLE_ADMIN, 'solo-owner')
        self.assertEqual(self.client.patch(f'/api/users/{solo.pk}/', {'email': 's@example.com'},
                                           format='json').status_code, 200)


class SessionAfterPasswordChangeTests(Fixture):
    def sign_in(self, username):
        client = APIClient()
        res = client.post('/api/auth/login/', {'username': username, 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        return client

    def test_a_new_password_ends_other_sessions_but_not_the_changers(self):
        user, _ = self.make_user(StaffProfile.ROLE_FINANCE, 'cashier')
        stolen = self.sign_in('cashier')
        self.assertEqual(stolen.post('/api/auth/refresh/').status_code, 200)
        # The owner sets a new password for the account: the old session stops at its next refresh.
        self.assertEqual(self.client.patch(f'/api/users/{user.pk}/', {'password': 'New-pass-2026!x'},
                                           format='json').status_code, 200)
        self.assertEqual(stolen.post('/api/auth/refresh/').status_code, 401)

        owner, _ = self.make_user(StaffProfile.ROLE_ADMIN, 'owner2')
        mine = self.sign_in('owner2')
        other_device = self.sign_in('owner2')
        self.assertEqual(mine.patch(f'/api/users/{owner.pk}/', {'password': 'Own-new-2026!x'},
                                    format='json').status_code, 200)
        self.assertEqual(mine.post('/api/auth/refresh/').status_code, 200)  # gets fresh cookies
        self.assertEqual(other_device.post('/api/auth/refresh/').status_code, 401)

    def test_a_password_saved_by_an_older_version_still_signs_in(self):
        # A new Django version hashes with more rounds and renews an older
        # hash at sign-in; the session made by that sign-in must survive it.
        from django.contrib.auth.hashers import PBKDF2PasswordHasher
        user, _ = self.make_user(StaffProfile.ROLE_FINANCE, 'veteran')
        old = PBKDF2PasswordHasher().encode('pw-for-tests', 'x' * 22, iterations=600_000)
        User.objects.filter(pk=user.pk).update(password=old)
        client = self.sign_in('veteran')
        user.refresh_from_db()
        self.assertNotEqual(user.password, old)
        self.assertEqual(client.post('/api/auth/refresh/').status_code, 200)


class NotSentBackendTests(TestCase):
    def test_a_server_without_smtp_logs_who_not_the_link(self):
        from django.core.mail import get_connection, EmailMessage
        connection = get_connection('school.emails.NotSentBackend')
        with self.assertLogs('school.emails', 'WARNING') as logs:
            EmailMessage('إعادة كلمة المرور', 'https://example.test/reset-password?uid=1&token=secret',
                         to=['a@example.com'], connection=connection).send()
        self.assertIn('a@example.com', logs.output[0])
        self.assertNotIn('secret', logs.output[0])


class PaymentAttemptTests(Fixture):
    KEY = '3f2b8c1e-5d7a-4e9b-9c3d-1a2b3c4d5e6f'

    def test_a_retry_after_a_lost_reply_returns_the_same_receipt(self):
        _, e = self.student('R1')
        first = self.pay(e, 5000, attempt=self.KEY)
        again = self.pay(e, 5000, attempt=self.KEY)
        self.assertEqual((first.status_code, again.status_code), (201, 200), again.data)
        self.assertTrue(again.data['already_recorded'])
        self.assertEqual(again.data['receipt']['number'], first.data['receipt']['number'])
        self.assertEqual(Payment.objects.count(), 1)
        # A transfer too: its own number is not reported as someone else's.
        transfer = {'method': 'bankak', 'reference': '9911', 'attempt': self.KEY.replace('3f', '4f')}
        self.assertEqual(self.pay(e, 700, **transfer).status_code, 201)
        self.assertEqual(self.pay(e, 700, **transfer).status_code, 200)
        self.assertEqual(Payment.objects.count(), 2)

    def test_the_last_payment_can_be_retried(self):
        _, e = self.student('R2')
        self.assertEqual(self.pay(e, 500000, attempt=self.KEY).status_code, 201)
        self.assertEqual(self.pay(e, 500000, attempt=self.KEY).status_code, 200)  # nothing is owed any more

    def test_a_changed_or_voided_payment_is_not_silently_swallowed(self):
        _, e = self.student('R3')
        first = self.pay(e, 5000, attempt=self.KEY)
        changed = self.pay(e, 6000, attempt=self.KEY)
        self.assertEqual(changed.status_code, 400)
        self.assertTrue(changed.data['attempt_used'])
        self.client.post(f"/api/payments/{first.data['payment']['id']}/void/", {'reason': 'خطأ'}, format='json')
        self.assertEqual(self.pay(e, 5000, attempt=self.KEY).status_code, 400)
        self.assertEqual(Payment.objects.count(), 1)

    def test_two_equal_payments_and_other_students_are_separate(self):
        _, a = self.student('R4')
        _, b = self.student('R5')
        self.assertEqual(self.pay(a, 5000).status_code, 201)
        self.assertEqual(self.pay(a, 5000).status_code, 201)
        self.assertEqual(self.pay(a, 5000, attempt=self.KEY).status_code, 201)
        self.assertEqual(self.pay(b, 5000, attempt=self.KEY).status_code, 201)
        self.assertEqual(self.pay(b, 5000, attempt='not-a-key').status_code, 400)


class PaymentDateTests(Fixture):
    def test_a_paper_receipt_keeps_its_own_day(self):
        _, e = self.student('D1')
        today = timezone.localdate()
        day = today - datetime.timedelta(days=3)
        res = self.pay(e, 5000, paid_on=day.isoformat())
        self.assertEqual(res.status_code, 201, res.data)
        payment = Payment.objects.get()
        self.assertEqual(timezone.localdate(payment.paid_at), day)
        self.assertEqual(timezone.localdate(payment.created_at), today)  # when it was entered stays on record
        self.assertEqual(self.client.get(f'/api/receipts/summary/?from={day}&to={day}').data['count'], 1)
        self.assertEqual(self.client.get(f'/api/receipts/summary/?from={today}&to={today}').data['count'], 0)

    def test_future_and_mistyped_dates_are_refused(self):
        _, e = self.student('D2')
        today = timezone.localdate()
        for day in (today + datetime.timedelta(days=1), today - datetime.timedelta(days=400), '2026-13-40'):
            self.assertEqual(self.pay(e, 5000, paid_on=str(day)).status_code, 400, day)
        self.assertEqual(self.pay(e, 5000, paid_on=today.isoformat()).status_code, 201)
        self.assertEqual(self.pay(e, 5000, paid_on=None).status_code, 201)


class StudentIdentityTests(Fixture):
    """The identity data certificate exams ask for: optional, cleaned, and listed while missing."""

    FULL = {'id_number': '19912345678', 'birth_date': '2014-03-05', 'gender': 'f'}

    def patch(self, student, client=None, **data):
        return (client or self.client).patch(f'/api/students/{student.pk}/', data, format='json')

    def missing(self, client=None):
        data = (client or self.client).get('/api/students/missing_data/').data
        return {s['student_code']: s['missing'] for g in data['grades'] for s in g['students']}

    def test_a_student_is_enrolled_without_papers_and_listed_as_missing(self):
        student, _ = self.student('A')
        self.assertEqual(self.missing(), {'A': ['id_number', 'birth_date', 'gender']})
        self.assertEqual(self.patch(student, gender='m').status_code, 200)
        self.assertEqual(self.missing(), {'A': ['id_number', 'birth_date']})
        self.assertEqual(self.patch(student, **self.FULL).status_code, 200)
        data = self.client.get('/api/students/missing_data/').data
        self.assertEqual((data['students'], data['grades']), (1, []))

    def test_a_track_is_missing_only_where_the_grade_has_tracks(self):
        top, enrollment = self.student('T', self.g8)
        other, _ = self.student('A')
        self.patch(top, **self.FULL)
        self.patch(other, **{**self.FULL, 'id_number': '2'})
        self.assertEqual(self.missing(), {'T': ['specialization']})
        self.pay(enrollment, 1000)  # a payment fixes the grade, not the track
        self.assertEqual(self.patch(top, specialization='Sci').status_code, 200)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.specialization, 'Sci')
        self.assertEqual(self.missing(), {})

    def test_students_who_left_are_not_listed(self):
        _, enrollment = self.student('A')
        Enrollment.objects.filter(pk=enrollment.pk).update(status=Enrollment.STATUS_WITHDRAWN)
        self.assertEqual(self.missing(), {})

    def test_the_number_is_kept_in_one_spelling(self):
        student, _ = self.student('A')
        self.assertEqual(self.patch(student, id_number=' ١٩٩-1234 5678 ').status_code, 200)
        student.refresh_from_db()
        self.assertEqual(student.id_number, '19912345678')
        self.assertEqual(self.patch(student, id_number='P0123').status_code, 400)
        self.assertEqual(self.patch(student, id_document='passport', id_number='p 0123').status_code, 200)
        student.refresh_from_db()
        self.assertEqual(student.id_number, 'P0123')
        # Back to a national number: the letters no longer fit.
        self.assertEqual(self.patch(student, id_document='national').status_code, 400)

    def test_two_students_cannot_share_a_number_but_two_schools_can(self):
        first, _ = self.student('A')
        second, _ = self.student('B')
        self.patch(first, id_number='123')
        res = self.patch(second, id_number='1-2-3')
        self.assertEqual(res.status_code, 400)
        self.assertIn('Student A', str(res.data['id_number']))
        self.assertEqual(self.patch(first, id_number='123').status_code, 200)  # saving it again
        self.assertEqual(self.patch(second, id_document='passport', id_number='123').status_code, 200)
        other = School.objects.create(name='مدرسة أخرى', slug='other-id')
        Student._base_manager.create(school=other, student_code='X', name='X', parent_name='X',
                                     parent_phone='0912000000', id_number='777')
        self.assertEqual(self.patch(first, id_number='777').status_code, 200)

    def test_an_impossible_birth_date_is_refused(self):
        student, _ = self.student('A')
        year = timezone.localdate().year
        for value in (f'{year + 1}-01-01', f'{year}-01-01', '1900-01-01'):
            self.assertEqual(self.patch(student, birth_date=value).status_code, 400, value)
        self.assertEqual(self.patch(student, birth_date=None).status_code, 200)

    def test_who_sees_the_number(self):
        student, _ = self.student('A')
        self.patch(student, **self.FULL)
        for role, sees, lists in ((StaffProfile.ROLE_REGISTRAR, True, 200), (StaffProfile.ROLE_ACADEMIC, True, 403),
                                  (StaffProfile.ROLE_FINANCE, False, 403), (StaffProfile.ROLE_TEACHER, False, 403)):
            _, client = self.make_user(role)
            self.assertEqual('id_number' in client.get(f'/api/students/{student.pk}/').data, sees, role)
            self.assertEqual(client.get('/api/students/missing_data/').status_code, lists, role)

    def test_a_stage_account_sees_its_stage_and_no_other_names(self):
        self.student('A')
        hidden, _ = self.student('Z', self.g8)
        self.patch(hidden, id_number='555')
        user, manager = self.make_user(StaffProfile.ROLE_STAGE_MANAGER)
        user.staff_profile.stages.set([self.g6.school_stage])
        self.assertEqual(set(self.missing(manager)), {'A'})
        res = self.patch(Student.objects.get(student_code='A'), manager, id_number='555')
        self.assertEqual(res.status_code, 400)
        self.assertNotIn('Student Z', str(res.data))

    def test_another_schools_students_are_not_listed(self):
        other = School.objects.create(name='مدرسة أخرى', slug='other-missing')
        year = AcademicYear._base_manager.create(school=other, name='س', start_date=datetime.date(2025, 7, 1),
                                                 end_date=datetime.date(2026, 6, 30), is_current=True)
        self.student('A')
        user = User.objects.create_user('other-admin', password='pw-for-tests')
        StaffProfile.objects.create(user=user, role=StaffProfile.ROLE_ADMIN, school=other)
        client = APIClient()
        client.force_authenticate(user)
        self.assertEqual(client.get('/api/students/missing_data/').data, {'year': year.name, 'students': 0, 'grades': []})


class PromotionReviewTests(Fixture):
    def setUp(self):
        super().setUp()
        _, self.passed = self.student('OK')
        _, self.failed = self.student('BAD')
        _, self.unmarked = self.student('NONE')
        self.subject = Subject.objects.create(name='مادة الاختبار')
        self.final = self.exam('النهائي', {self.passed: 80, self.failed: 20})

    def exam(self, name, marks, status=Exam.STATUS_APPROVED, kind='final', day=1):
        exam = Exam.objects.create(academic_year=self.y1, grade_level=self.g6, name=name, kind=kind, status=status,
                                   exam_date=datetime.date(2026, 5, day))
        es = ExamSubject.objects.create(exam=exam, subject=self.subject, max_score=100, pass_score=50)
        for enrollment, mark in marks.items():
            Score.objects.create(exam_subject=es, enrollment=enrollment, score=mark)
        return exam

    def review(self):
        return self.client.get(f'/api/academic-years/{self.y1.pk}/promotion_review/').data

    def promote(self, **extra):
        return self.client.post(f'/api/academic-years/{self.y1.pk}/promote_all/',
                                {'to_year': self.y2.pk, **extra}, format='json')

    def next_grade(self, enrollment):
        new = Enrollment.objects.filter(student=enrollment.student, academic_year=self.y2).first()
        return new and new.grade_level

    def test_a_failed_student_waits_for_a_decision(self):
        review = self.review()
        self.assertEqual((review['waiting'], review['without_result']), (3, 1))
        self.assertEqual([(s['student_code'], s['failed_subjects']) for s in review['failed']],
                         [('BAD', ['مادة الاختبار'])])
        res = self.promote()
        self.assertEqual((res.data['promoted'], res.data['held']), (2, 1))
        self.failed.refresh_from_db()
        self.assertEqual(self.failed.status, Enrollment.STATUS_ACTIVE)
        self.assertIsNone(self.next_grade(self.failed))
        res = self.promote(decisions={str(self.failed.pk): 'repeated'})
        self.assertEqual((res.data['repeated'], res.data['held']), (1, 0))
        self.assertEqual(self.next_grade(self.failed), self.g6)

    def test_the_review_counts_students_entering_a_grade_with_tracks(self):
        self.assertEqual(self.review()['without_track'], 0)  # the sixth grade leads to one without
        self.student('UP', self.g7)
        self.assertEqual(self.review()['without_track'], 1)

    def test_the_school_may_still_move_them(self):
        self.assertEqual(self.promote(decisions={str(self.failed.pk): 'promoted'}).data['promoted'], 3)
        self.assertEqual(self.next_grade(self.failed), self.g7)

    def test_the_second_round_replaces_the_first(self):
        self.exam('الدور الثاني', {self.failed: 60}, day=20)
        self.assertEqual(self.review()['failed'], [])

    def test_only_approved_final_exams_count(self):
        self.exam('شهري', {self.passed: 5}, kind='monthly', day=10)
        self.exam('مسودة', {self.passed: 5}, status=Exam.STATUS_DRAFT, day=25)
        self.assertEqual([s['student_code'] for s in self.review()['failed']], ['BAD'])

    def test_bad_decisions_and_roles(self):
        self.assertEqual(self.promote(decisions={str(self.failed.pk): 'graduated'}).status_code, 400)
        self.assertEqual(self.promote(decisions=['x']).status_code, 400)
        _, teacher = self.make_user(StaffProfile.ROLE_TEACHER)
        self.assertEqual(teacher.get(f'/api/academic-years/{self.y1.pk}/promotion_review/').status_code, 403)
        other = School.objects.create(name='مدرسة أخرى', slug='other-pr')
        user = User.objects.create_user('other-owner', password='pw-for-tests')
        StaffProfile.objects.create(user=user, role=StaffProfile.ROLE_ADMIN, school=other)
        client = APIClient()
        client.force_authenticate(user)
        self.assertEqual(client.get(f'/api/academic-years/{self.y1.pk}/promotion_review/').status_code, 404)


class PayrollDateTests(Fixture):
    def test_payroll_year_and_paid_date_are_checked(self):
        from school.models import Employee
        Employee.objects.create(school=self.school, name='موظف', base_salary=100000)
        for year in (26, 99999):
            res = self.client.post('/api/payroll-runs/', {'year': year, 'month': 1}, format='json')
            self.assertEqual(res.status_code, 400, year)
        res = self.client.post('/api/payroll-runs/', {'year': 2026, 'month': 1}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        run = res.data['id']
        self.client.post(f'/api/payroll-runs/{run}/approve/')
        tomorrow = (timezone.localdate() + datetime.timedelta(days=1)).isoformat()
        res = self.client.post(f'/api/payroll-runs/{run}/pay/', {'paid_on': tomorrow}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.post(f'/api/payroll-runs/{run}/pay/', {'paid_on': timezone.localdate().isoformat()}, format='json')
        self.assertEqual(res.status_code, 200, res.data)

    def test_discount_message_says_what_is_allowed(self):
        _, e = self.student('DM1')
        res = self.client.post(f'/api/enrollments/{e.pk}/discount/', {'percent': '0', 'reason': 'منحة'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('أكبر من صفر', str(res.data))


class TrialDaysTests(TestCase):
    def test_the_website_promises_the_trial_the_server_gives(self):
        import re
        from pathlib import Path
        brand = Path(__file__).resolve().parents[2] / 'frontend' / 'src' / 'lib' / 'brand.js'
        match = re.search(r'export const TRIAL_DAYS = (\d+);', brand.read_text())
        self.assertIsNotNone(match, 'TRIAL_DAYS not found in brand.js')
        self.assertEqual(int(match.group(1)), subscriptions.TRIAL_DAYS)


class PaymentTransactionTests(TransactionTestCase):
    """
    Outside a test transaction, as in production: PostgreSQL refuses the row
    locks record_payment takes unless it opens its own transaction, and a
    failure part-way must leave no payment without its receipt.
    """
    serialized_rollback = True  # keep the school the data migrations create
    setUp = Fixture.setUp
    create_student = Fixture.create_student
    student = Fixture.student
    pay = Fixture.pay

    def test_payment_is_recorded_in_one_transaction(self):
        _, e = self.student('T1')
        res = self.pay(e, 60000)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Payment.objects.count(), 1)

    def test_failure_after_the_payment_row_leaves_nothing_behind(self):
        from unittest import mock
        _, e = self.student('T2')
        with mock.patch('school.services._next_receipt_number', side_effect=RuntimeError('boom')):
            with self.assertRaises(RuntimeError):
                self.pay(e, 60000)
        self.assertFalse(Payment.objects.exists())
        self.assertFalse(PaymentAllocation.objects.exists())


class EnrollmentTests(Fixture):
    def test_a_failure_while_making_the_charges_leaves_no_enrollment(self):
        student, _ = self.student('F1')
        with mock.patch('school.services.generate_charges', side_effect=RuntimeError('boom')):
            with self.assertRaises(RuntimeError):
                services.enroll(student, self.y2, self.g7)
        self.assertFalse(Enrollment.objects.filter(student=student, academic_year=self.y2).exists())

    def test_new_student_is_enrolled_in_current_year_with_plan_charges(self):
        student, enrollment = self.student()
        self.assertEqual(enrollment.academic_year, self.y1)
        self.assertEqual(enrollment.grade_level, self.g6)
        self.assertEqual(enrollment.charges.count(), 5)
        self.assertEqual(enrollment.totals()['remaining'], Decimal('500000'))
        self.assertIsNone(enrollment.uniform_delivered_at)

    def test_student_requires_current_year(self):
        AcademicYear.objects.update(is_current=False)
        res = self.create_student()
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Student.objects.exists())

    def test_inactive_grade_and_bad_specialization_rejected(self):
        self.assertEqual(self.create_student('X', self.inactive).status_code, 400)
        self.assertEqual(self.create_student('Y', self.g6, specialization='Sci').status_code, 400)
        self.assertEqual(self.create_student('Z', self.g8, specialization='Sci').status_code, 201)
        self.assertFalse(Student.objects.filter(student_code__in=['X', 'Y']).exists())

    def test_grade_change_rebuilds_charges_only_before_payment(self):
        student, enrollment = self.student()
        res = self.client.patch(f'/api/students/{student.pk}/', {'grade_level': self.g7.pk}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.grade_level, self.g7)
        self.assertEqual(enrollment.charges.count(), 5)

        self.assertEqual(self.pay(enrollment, 1000).status_code, 201)
        res = self.client.patch(f'/api/students/{student.pk}/', {'grade_level': self.g6.pk}, format='json')
        self.assertEqual(res.status_code, 400)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.grade_level, self.g7)

    def test_promotion_keeps_old_year_history(self):
        """Primary 6 -> intermediate 1: new enrollment, old debt and receipts stay put."""
        student, old = self.student()
        self.pay(old, 150000)
        res = self.client.post(f'/api/enrollments/{old.pk}/close/',
                               {'decision': 'promoted', 'next_year': self.y2.pk}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        old.refresh_from_db()
        self.assertEqual(old.status, Enrollment.STATUS_PROMOTED)
        new = Enrollment.objects.get(pk=res.data['new_enrollment']['id'])
        self.assertEqual(new.academic_year, self.y2)
        self.assertEqual(new.grade_level, self.g7)
        self.assertEqual(new.totals()['remaining'], Decimal('500000'))
        self.assertEqual(old.totals()['remaining'], Decimal('350000'))
        self.assertEqual(Receipt.objects.get().payment.enrollment, old)

        # The old debt can still be paid against the old enrollment.
        self.assertEqual(self.pay(old, 350000).status_code, 201)
        self.assertEqual(old.totals()['remaining'], Decimal('0'))
        self.assertEqual(new.totals()['remaining'], Decimal('500000'))

        # A decision is final.
        res = self.client.post(f'/api/enrollments/{old.pk}/close/',
                               {'decision': 'repeated', 'next_year': self.y2.pk}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_repeat_and_withdraw(self):
        _, e1 = self.student('S1')
        _, e2 = self.student('S2')
        res = self.client.post(f'/api/enrollments/{e1.pk}/close/',
                               {'decision': 'repeated', 'next_year': self.y2.pk}, format='json')
        self.assertEqual(res.data['new_enrollment']['grade_level'], self.g6.pk)
        res = self.client.post(f'/api/enrollments/{e2.pk}/close/', {'decision': 'withdrawn'}, format='json')
        self.assertIsNone(res.data['new_enrollment'])
        self.assertEqual(res.data['closed']['status'], 'withdrawn')

    def test_promote_all(self):
        _, a = self.student('A', self.g6)
        _, b = self.student('B', self.g8)
        _, c = self.student('C', self.g6)
        self.client.post(f'/api/enrollments/{c.pk}/close/', {'decision': 'withdrawn'}, format='json')
        res = self.client.post(f'/api/academic-years/{self.y1.pk}/promote_all/',
                               {'to_year': self.y2.pk}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data, {'promoted': 1, 'graduated': 1, 'repeated': 0, 'held': 0, 'skipped': 0})
        self.assertEqual(Enrollment.objects.get(student__student_code='A', academic_year=self.y2).grade_level, self.g7)
        b.refresh_from_db()
        self.assertEqual(b.status, Enrollment.STATUS_GRADUATED)
        self.assertFalse(Enrollment.objects.filter(student__student_code='C', academic_year=self.y2).exists())
        # Running it again changes nothing.
        res = self.client.post(f'/api/academic-years/{self.y1.pk}/promote_all/',
                               {'to_year': self.y2.pk}, format='json')
        self.assertEqual(res.data, {'promoted': 0, 'graduated': 0, 'repeated': 0, 'held': 0, 'skipped': 0})

    def test_promote_backwards_rejected(self):
        res = self.client.post(f'/api/academic-years/{self.y2.pk}/promote_all/',
                               {'to_year': self.y1.pk}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_list_filters_by_year_and_grade(self):
        self.student('A', self.g6)
        self.student('B', self.g7)
        res = self.client.get('/api/students/')
        self.assertEqual(len(res.data), 2)
        res = self.client.get(f'/api/students/?grade={self.g7.pk}')
        self.assertEqual([s['student_code'] for s in res.data], ['B'])
        self.assertEqual(res.data[0]['enrollment']['grade_level_name'], self.g7.name)
        self.assertEqual(res.data[0]['remaining_amount'], '500000.00')
        self.assertEqual(len(self.client.get(f'/api/students/?year={self.y2.pk}').data), 0)
        self.assertEqual(len(self.client.get('/api/students/?year=all').data), 2)

    def test_list_pagination(self):
        for i in range(12):
            self.student(f'P{i:02d}')
        res = self.client.get('/api/students/?page=2&limit=10')
        self.assertEqual(res.data['count'], 12)
        self.assertEqual(len(res.data['results']), 2)

    def test_current_year_is_unique(self):
        res = self.client.post(f'/api/academic-years/{self.y2.pk}/set_current/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(list(AcademicYear.objects.filter(is_current=True)), [self.y2])


class ArabicSearchTests(Fixture):
    """Staff type names and phones as phone keyboards do; search still finds the student."""

    def test_normalize_and_digits(self):
        self.assertEqual(arabic.normalize('أَحمد  عبد الله'), arabic.normalize('احمد عبدالله'))
        self.assertEqual(arabic.normalize('فاطمة'), arabic.normalize('فاطمه'))
        self.assertEqual(arabic.normalize('مصطفى'), arabic.normalize('مصطفي'))
        self.assertEqual(arabic.digits_only('+٢٤٩ ۹۱۲-٣٤٥'), '249912345')
        self.assertEqual(arabic.phone_query('00249912345678'), '912345678')
        self.assertEqual(arabic.phone_query('0912'), '912')

    def test_student_search_ignores_spelling_and_digit_variants(self):
        self.create_student('A1', name='أحمد عبدالله', parent_name='عبدالله الطيب', parent_phone='0912345678')
        self.create_student('A2', name='آمنة فاطمة', parent_name='الفاتح', parent_phone='0999111222')
        def found(q):
            data = self.client.get('/api/students/', {'search': q}).data
            return sorted(r['student_code'] for r in (data['results'] if isinstance(data, dict) else data))
        self.assertEqual(found('احمد'), ['A1'])
        self.assertEqual(found('عبد الله'), ['A1'])
        self.assertEqual(found('امنه'), ['A2'])
        self.assertEqual(found('فاطمه'), ['A2'])
        self.assertEqual(found('٠٩١٢٣٤٥'), ['A1'])
        self.assertEqual(found('+249 912 345 678'), ['A1'])
        self.assertEqual(found('a1'), ['A1'])
        self.assertEqual(found('زيد'), [])

    def test_arabic_digits_are_stored_as_latin(self):
        res = self.create_student('٧٧', parent_phone='٠٩١٢٣٤٥٦٧٨')
        student = Student.objects.get(pk=res.data['id'])
        self.assertEqual((student.student_code, student.parent_phone), ('77', '0912345678'))

    def test_search_key_follows_edits(self):
        res = self.create_student('B1', name='سارة')
        self.client.patch(f"/api/students/{res.data['id']}/", {'name': 'سارة إبراهيم'}, format='json')
        data = self.client.get('/api/students/', {'search': 'ابراهيم'}).data
        codes = [r['student_code'] for r in (data['results'] if isinstance(data, dict) else data)]
        self.assertEqual(codes, ['B1'])


class FamilyTests(Fixture):
    """Brothers and sisters, linked by the parent's phone however it was written."""

    def make(self, code, phone, grade=None):
        res = self.create_student(code, grade, parent_phone=phone)
        self.assertEqual(res.status_code, 201, res.data)
        student = Student.objects.get(student_code=code)
        return student, student.enrollments.get()

    def test_family_panel_lists_siblings_with_what_each_owes(self):
        a, ea = self.make('F1', '0912345678')
        b, eb = self.make('F2', '+249 912 345 678', self.g7)
        self.make('X1', '0999000111')
        self.pay(ea, 100000)
        data = self.client.get(f'/api/students/{a.pk}/family/').data
        self.assertEqual(sorted(m['student_code'] for m in data['members']), ['F1', 'F2'])
        self.assertEqual(data['total_remaining'], Decimal('900000'))
        self.assertTrue(next(m for m in data['members'] if m['student_code'] == 'F1')['is_self'])
        # Another school with the same phone is not this family.
        other = School.objects.create(name='مدرسة أخرى', slug='other-family')
        token = activate(other)
        try:
            Student.objects.create(student_code='O1', name='Other', parent_name='p', parent_phone='0912345678')
        finally:
            deactivate(token)
        self.assertEqual(len(self.client.get(f'/api/students/{a.pk}/family/').data['members']), 2)

    def test_arrears_grouped_by_family(self):
        _, ea = self.make('F1', '0912345678')
        _, eb = self.make('F2', '249912345678', self.g7)
        _, ex = self.make('X1', '0999000111')
        families = self.client.get('/api/reports/arrears/').data['families']
        self.assertEqual(len(families), 2)
        big = next(f for f in families if len(f['students']) == 2)
        self.assertEqual(big['remaining'], Decimal('1000000'))

    def test_percentage_discount_on_tuition(self):
        _, e = self.make('D1', '0912345678')
        self.pay(e, 100000)  # pays the first instalment in full
        url = f'/api/enrollments/{e.pk}/discount/'
        self.assertEqual(self.client.post(url, {'percent': 10}, format='json').status_code, 400)  # reason needed
        self.assertEqual(self.client.post(url, {'percent': 150, 'reason': 'x'}, format='json').status_code, 400)
        res = self.client.post(url, {'percent': '١٠', 'reason': 'منحة أخوة'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data['charges'], res.data['limited']), (5, 1))
        discounts = sorted(Charge.objects.filter(enrollment=e).values_list('discount', flat=True))
        self.assertEqual(discounts, [Decimal('0'), Decimal('10000'), Decimal('10000'), Decimal('10000'), Decimal('10000')])
        self.assertIn('منحة أخوة', Charge.objects.filter(enrollment=e).last().discount_reason)
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(finance.post(url, {'percent': 5, 'reason': 'x'}, format='json').status_code, 403)


class PaymentTests(Fixture):
    def test_partial_payment_keeps_installment_partly_due(self):
        _, e = self.student()
        res = self.pay(e, 60000)
        self.assertEqual(res.status_code, 201, res.data)
        first = e.charges.get(installment_number=1)
        self.assertEqual(services.charge_paid(first), Decimal('60000'))
        self.assertEqual(res.data['receipt']['amount'], '60000.00')
        self.assertEqual(res.data['receipt']['remaining_amount'], '440000.00')
        self.assertFalse(res.data['uniform_unlocked'])

        res = self.pay(e, 40000)
        self.assertTrue(res.data['uniform_unlocked'])
        self.assertEqual(services.charge_paid(first), Decimal('100000'))
        self.assertEqual(res.data['receipt']['total_paid'], '100000.00')

    def test_uniform_and_books_are_handed_out_every_year(self):
        student, e1 = self.student()
        self.pay(e1, 100000)  # the first installment, in full
        e1.refresh_from_db()
        self.assertIsNotNone(e1.uniform_delivered_at)
        self.assertIsNotNone(e1.books_delivered_at)
        # Next year starts with nothing handed out, until its own first installment is paid.
        e2 = services.enroll(student, self.y2, self.g6)
        detail = self.client.get(f'/api/students/{student.pk}/').data
        self.assertTrue(detail['enrollments'][-1]['uniform_delivered_at'])
        self.assertIsNone(e2.uniform_delivered_at)
        res = self.pay(e2, 100000)
        self.assertTrue(res.data['uniform_unlocked'], res.data)
        e2.refresh_from_db()
        self.assertIsNotNone(e2.books_delivered_at)

    def test_an_exempted_first_installment_releases_uniform_and_books(self):
        _, granted = self.student('G1')
        res = self.client.post(f'/api/enrollments/{granted.pk}/discount/', {'percent': 50, 'reason': 'منحة'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        granted.refresh_from_db()
        self.assertIsNone(granted.uniform_delivered_at)  # half is still owed
        self.client.post(f'/api/enrollments/{granted.pk}/discount/', {'percent': 100, 'reason': 'منحة'}, format='json')
        granted.refresh_from_db()
        self.assertIsNotNone(granted.uniform_delivered_at)
        self.assertIsNotNone(granted.books_delivered_at)

        # Part paid, and the rest of that one installment exempted.
        _, helped = self.student('G2')
        self.pay(helped, 40000)
        first, second = (helped.charges.get(installment_number=n) for n in (1, 2))
        self.client.patch(f'/api/charges/{second.pk}/', {'discount': 100000, 'discount_reason': 'منحة'}, format='json')
        helped.refresh_from_db()
        self.assertIsNone(helped.uniform_delivered_at)  # the second installment does not count
        res = self.client.patch(f'/api/charges/{first.pk}/', {'discount': 60000, 'discount_reason': 'منحة'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        helped.refresh_from_db()
        self.assertIsNotNone(helped.uniform_delivered_at)

    def test_old_deliveries_go_to_the_year_they_happened_in(self):
        import importlib
        migration = importlib.import_module('school.migrations.0044_enrollment_uniform_books_per_year')
        student, e1 = self.student()
        e2 = services.enroll(student, self.y2, self.g6)
        e1.academic_year = self.y1
        when = datetime.datetime.combine(self.y1.start_date, datetime.time(10), tzinfo=datetime.timezone.utc)
        self.assertEqual(migration._year_of([e1, e2], when + datetime.timedelta(days=3)), e1)
        later = datetime.datetime.combine(self.y2.end_date, datetime.time(10), tzinfo=datetime.timezone.utc)
        self.assertEqual(migration._year_of([e1, e2], later + datetime.timedelta(days=30)), e2)

    def test_this_years_paid_first_installment_is_released_by_the_migration(self):
        import importlib
        from django.apps import apps
        migration = importlib.import_module('school.migrations.0044_enrollment_uniform_books_per_year')
        _, paid = self.student('MG1')
        _, unpaid = self.student('MG2')
        self.pay(paid, 100000)
        self.pay(unpaid, 50000)
        Enrollment.objects.filter(pk__in=[paid.pk, unpaid.pk]).update(uniform_delivered_at=None, books_delivered_at=None)
        migration.release_this_year(apps, None)
        paid.refresh_from_db()
        unpaid.refresh_from_db()
        self.assertIsNotNone(paid.uniform_delivered_at)
        self.assertIsNotNone(paid.books_delivered_at)
        self.assertIsNone(unpaid.uniform_delivered_at)

    def test_payment_spans_several_charges_oldest_due_first(self):
        _, e = self.student()
        res = self.pay(e, 250000)
        self.assertEqual(res.status_code, 201)
        paid = {c.installment_number: services.charge_paid(c) for c in e.charges.all()}
        self.assertEqual(paid, {1: 100000, 2: 100000, 3: 50000, 4: 0, 5: 0})
        self.assertEqual(len(res.data['receipt']['allocations']), 3)

    def test_chosen_charge_paid_first(self):
        _, e = self.student()
        books = Charge.objects.create(enrollment=e, kind='books', description='كتب', amount=30000)
        res = self.pay(e, 30000, charge_id=books.pk)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(services.charge_paid(books), Decimal('30000'))
        self.assertEqual(self.pay(e, 1, charge_id=books.pk).status_code, 400)

    def test_overpayment_and_invalid_amounts_rejected(self):
        _, e = self.student()
        for amount in (0, -5, 500001):
            self.assertEqual(self.pay(e, amount).status_code, 400, amount)
        self.assertFalse(Payment.objects.exists())
        self.assertEqual(self.pay(e, 500000).status_code, 201)
        self.assertEqual(self.pay(e, 1).status_code, 400)

    def test_non_cash_needs_reference(self):
        _, e = self.student()
        self.assertEqual(self.pay(e, 1000, method='bankak').status_code, 400)
        res = self.pay(e, 1000, method='bankak', reference='TX-778')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data['receipt']['reference'], 'TX-778')
        self.assertEqual(res.data['receipt']['received_by'], 'admin')

    def test_payments_cannot_be_edited_or_deleted(self):
        _, e = self.student()
        self.pay(e, 1000)
        p = Payment.objects.get()
        self.assertEqual(self.client.patch(f'/api/payments/{p.pk}/', {'amount': 1}, format='json').status_code, 405)
        self.assertEqual(self.client.delete(f'/api/payments/{p.pk}/').status_code, 405)
        with self.assertRaises(ProtectedError):
            p.delete()

    def test_two_children_of_one_parent_stay_separate(self):
        _, e1 = self.student('K1', self.g6)
        _, e2 = self.student('K2', self.g8)
        self.pay(e1, 100000)
        self.assertEqual(e1.totals()['remaining'], Decimal('400000'))
        self.assertEqual(e2.totals()['remaining'], Decimal('500000'))

    def test_discount_by_admin_only_and_not_below_paid(self):
        _, e = self.student()
        finance_user, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        c = e.charges.get(installment_number=5)
        res = finance.patch(f'/api/charges/{c.pk}/', {'discount': 50000, 'discount_reason': 'منحة'}, format='json')
        self.assertEqual(res.status_code, 403)
        res = self.client.patch(f'/api/charges/{c.pk}/', {'discount': 50000}, format='json')
        self.assertEqual(res.status_code, 400)  # reason required
        res = self.client.patch(f'/api/charges/{c.pk}/', {'discount': 50000, 'discount_reason': 'منحة أخوة'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(e.totals()['remaining'], Decimal('450000'))

        first = e.charges.get(installment_number=1)
        self.pay(e, 80000)
        res = self.client.patch(f'/api/charges/{first.pk}/', {'discount': 30000, 'discount_reason': 'x'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.client.delete(f'/api/charges/{first.pk}/').status_code, 409)

        # Finance may add an extra charge but not with a discount.
        res = finance.post('/api/charges/', {'enrollment': e.pk, 'kind': 'books', 'description': 'كتب',
                                             'amount': 20000}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = finance.post('/api/charges/', {'enrollment': e.pk, 'kind': 'books', 'description': 'كتب',
                                             'amount': 20000, 'discount': 5, 'discount_reason': 'x'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_arrears_report(self):
        _, e1 = self.student('A')
        _, e2 = self.student('B')
        self.pay(e1, 500000)
        self.pay(e2, 150000)
        res = self.client.get('/api/reports/arrears/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data['rows']), 1)
        row = res.data['rows'][0]
        self.assertEqual(row['student_code'], 'B')
        self.assertEqual(row['remaining'], Decimal('350000'))
        self.assertEqual(row['overdue'], Decimal('50000'))  # installments 1-2 are past due

    def test_arrears_filter_by_grade(self):
        _, e1 = self.student('A', self.g6)
        _, e2 = self.student('B', self.g7)
        res = self.client.get(f'/api/reports/arrears/?grade={self.g7.pk}')
        self.assertEqual([r['student_code'] for r in res.data['rows']], ['B'])
        self.assertEqual(res.data['totals']['students'], 1)
        self.assertEqual(res.data['totals']['remaining'], Decimal('500000'))
        self.assertEqual(res.data['rows'][0]['grade_level_id'], self.g7.pk)

    def test_void_payment_keeps_receipt_and_reopens_charges(self):
        _, e = self.student()
        res = self.pay(e, 150000)
        pid, rid = res.data['payment']['id'], res.data['receipt']['id']
        number = res.data['receipt']['number']

        # Finance records payments but cannot void them; a reason is required.
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(finance.post(f'/api/payments/{pid}/void/', {'reason': 'x'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/payments/{pid}/void/', {}, format='json').status_code, 400)

        res = self.client.post(f'/api/payments/{pid}/void/', {'reason': 'سُجّل على طالب خطأ'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        receipt = res.data['receipt']
        self.assertEqual(receipt['number'], number)
        self.assertEqual(receipt['void_reason'], 'سُجّل على طالب خطأ')
        self.assertEqual(receipt['voided_by'], 'admin')
        self.assertEqual(len(receipt['allocations']), 2)  # what it had covered

        totals = e.totals()
        self.assertEqual(totals['total_paid'], Decimal('0'))
        self.assertEqual(totals['remaining'], Decimal('500000'))
        self.assertEqual(services.charge_paid(e.charges.get(installment_number=1)), Decimal('0'))
        self.assertEqual(self.client.get(f'/api/receipts/{rid}/').data['voided_at'] is not None, True)
        stats = self.client.get('/api/dashboard/stats/').data['finance']
        self.assertEqual(stats['total_collected'], Decimal('0'))
        self.assertEqual(stats['recent_payments'], [])
        self.assertEqual(stats['total_outstanding'], Decimal('500000'))
        self.assertEqual(self.client.get('/api/reports/arrears/').data['rows'][0]['remaining'], Decimal('500000'))

        # Cannot be voided twice; the amount can be paid again.
        self.assertEqual(self.client.post(f'/api/payments/{pid}/void/', {'reason': 'x'}, format='json').status_code, 400)
        self.assertEqual(self.pay(e, 500000).status_code, 201)

    def test_dashboard_finance_figures(self):
        _, e = self.student()
        self.pay(e, 120000)
        res = self.client.get('/api/dashboard/stats/')
        self.assertEqual(res.data['total_students'], 1)
        self.assertEqual(res.data['finance']['total_collected'], Decimal('120000'))
        self.assertEqual(res.data['finance']['total_outstanding'], Decimal('380000'))
        recent = res.data['finance']['recent_payments'][0]
        self.assertEqual(recent['student_name'], 'Student S1')
        receipt = Receipt.objects.get(payment__enrollment=e)
        self.assertEqual(recent['receipt_id'], receipt.pk)
        self.assertEqual(recent['receipt_no'], receipt.number)

    def test_receipt_numbers_count_per_school(self):
        _, e = self.student()
        first = self.pay(e, 100000).data['receipt']
        second = self.pay(e, 50000).data
        self.assertEqual((first['number'], second['receipt']['number']), (1, 2))
        self.assertEqual(second['payment']['receipt_no'], 2)

        # Another school starts at 1 and does not move this school's count.
        other = School.objects.create(name='مدرسة أخرى', slug='other-receipts')
        token = activate(other)
        try:
            year = AcademicYear.objects.create(name='2025-2026', start_date=datetime.date(2025, 7, 1),
                                               end_date=datetime.date(2026, 6, 30), is_current=True)
            grade = GradeLevel.objects.create(stage='primary', name='الأول', order=11)
            student = Student.objects.create(student_code='O1', name='Other', parent_name='p',
                                             parent_phone='0911111111')
            enrollment = Enrollment.objects.create(student=student, academic_year=year, grade_level=grade)
            Charge.objects.create(enrollment=enrollment, description='رسوم', amount=100000)
            _, receipt, _ = services.record_payment(enrollment, 10000)
        finally:
            deactivate(token)
        self.assertEqual((receipt.school, receipt.number), (other, 1))
        self.assertEqual(self.pay(e, 10000).data['receipt']['number'], 3)
        # The other school's receipt is not in this school's list.
        numbers = sorted(r['number'] for r in self.client.get('/api/receipts/').data)
        self.assertEqual(numbers, [1, 2, 3])

    def test_receipts_filter_and_daily_summary(self):
        _, e1 = self.student('D1')
        _, e2 = self.student('D2')
        cash = self.pay(e1, 60000).data
        self.pay(e2, 40000)  # two cash receipts must add up, not replace each other
        bankak = self.pay(e2, 50000, method='bankak', reference='٩٨٧٦').data
        voided = self.pay(e1, 20000).data
        self.client.post(f"/api/payments/{voided['payment']['id']}/void/", {'reason': 'خطأ'}, format='json')
        today = timezone.localdate().isoformat()
        summary = self.client.get('/api/receipts/summary/', {'from': today, 'to': today}).data
        by_method = {m['method']: (m['count'], m['amount']) for m in summary['methods']}
        self.assertEqual(by_method, {'cash': (2, Decimal('100000')), 'bankak': (1, Decimal('50000'))})
        self.assertEqual((summary['count'], summary['total'], summary['voided']), (3, Decimal('150000'), 1))
        # Nothing yesterday; search by receipt number or transfer number.
        yesterday = (timezone.localdate() - datetime.timedelta(days=1)).isoformat()
        self.assertEqual(self.client.get('/api/receipts/summary/', {'from': yesterday, 'to': yesterday}).data['count'], 0)
        number = cash['receipt']['number']
        self.assertEqual([r['number'] for r in self.client.get('/api/receipts/', {'q': str(number)}).data], [number])
        self.assertEqual([r['id'] for r in self.client.get('/api/receipts/', {'q': '9876'}).data], [bankak['receipt']['id']])
        self.assertEqual(self.client.get('/api/receipts/', {'from': 'x'}).status_code, 400)
        receipt = self.client.get(f"/api/receipts/{cash['receipt']['id']}/").data
        self.assertIn('school_contact', receipt)
        self.assertEqual(receipt['parent_phone'], '0912345678')

    def test_reused_bankak_reference_needs_confirmation(self):
        _, e1 = self.student('R1')
        _, e2 = self.student('R2')
        first = self.pay(e1, 100000, method='bankak', reference='١٢٣٤٥')
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(Payment.objects.get(pk=first.data['payment']['id']).reference, '12345')
        # Same transfer number (typed in Latin digits this time): stopped, with the earlier receipt named.
        again = self.pay(e2, 50000, method='bankak', reference='12345')
        self.assertEqual(again.status_code, 400)
        self.assertTrue(again.data['reference_used'])
        self.assertIn('الإيصال رقم 1', str(again.data['reference']))
        # One transfer for two brothers: the cashier confirms.
        confirmed = self.pay(e2, 50000, method='bankak', reference='12345', allow_reused_reference=True)
        self.assertEqual(confirmed.status_code, 201, confirmed.data)
        # Cash never needs a reference; a voided payment frees its reference.
        self.assertEqual(self.pay(e1, 1000, method='cash').status_code, 201)
        self.client.post(f"/api/payments/{first.data['payment']['id']}/void/", {'reason': 'خطأ'}, format='json')
        self.client.post(f"/api/payments/{confirmed.data['payment']['id']}/void/", {'reason': 'خطأ'}, format='json')
        self.assertEqual(self.pay(e1, 1000, method='bankak', reference='12345').status_code, 201)

    def test_cash_payment_drops_a_leftover_transfer_reference(self):
        _, e = self.student('C1')
        res = self.pay(e, 1000, method='cash', reference='20260004', allow_reused_reference=True)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(Payment.objects.get(pk=res.data['payment']['id']).reference, '')

    def test_reference_check_ignores_other_schools(self):
        _, e = self.student('X1')
        other = School.objects.create(name='مدرسة أخرى', slug='other-refs')
        token = activate(other)
        try:
            year = AcademicYear.objects.create(name='2025-2026', start_date=datetime.date(2025, 7, 1),
                                               end_date=datetime.date(2026, 6, 30), is_current=True)
            grade = GradeLevel.objects.create(stage='primary', name='الأول', order=11)
            student = Student.objects.create(student_code='O1', name='Other', parent_name='p', parent_phone='0911111111')
            enrollment = Enrollment.objects.create(student=student, academic_year=year, grade_level=grade)
            Charge.objects.create(enrollment=enrollment, description='رسوم', amount=100000)
            services.record_payment(enrollment, 10000, method='bankak', reference='777')
        finally:
            deactivate(token)
        self.assertEqual(self.pay(e, 10000, method='bankak', reference='777').status_code, 201)

    def test_voided_receipt_keeps_its_number_and_it_is_not_reused(self):
        _, e = self.student()
        res = self.pay(e, 100000).data
        self.client.post(f"/api/payments/{res['payment']['id']}/void/", {'reason': 'خطأ'}, format='json')
        self.assertEqual(Receipt.objects.get(pk=res['receipt']['id']).number, 1)
        self.assertEqual(self.pay(e, 100000).data['receipt']['number'], 2)

    def test_stage_limited_cashier_takes_the_school_wide_next_number(self):
        _, e6 = self.student('A', self.g6)
        _, e7 = self.student('B', self.g7)
        self.pay(e6, 10000)
        with viewing_stages([self.g7.school_stage_id]):
            _, receipt, _ = services.record_payment(e7, 10000)
        self.assertEqual(receipt.number, 2)

    def test_backfill_numbers_receipts_by_payment_date(self):
        import importlib
        from django.apps import apps
        backfill = importlib.import_module('school.migrations.0039_backfill_receipt_numbers')
        _, e = self.student()
        def paid(day):
            receipt = Receipt.objects.get(pk=self.pay(e, 10000).data['receipt']['id'])
            Payment.objects.filter(pk=receipt.payment_id).update(
                paid_at=datetime.datetime(2025, 9, day, 10, tzinfo=datetime.timezone.utc))
            return receipt.pk

        late, early, same_time = paid(5), paid(1), paid(5)
        # Stand-ins for the empty numbers the migration fills.
        for n, pk in enumerate([same_time, late, early], start=100):
            Receipt.objects.filter(pk=pk).update(number=n)
        token = activate(None)
        try:
            backfill.number_receipts(apps, None)
        finally:
            deactivate(token)
        numbers = dict(Receipt.objects.values_list('pk', 'number'))
        self.assertEqual((numbers[early], numbers[late], numbers[same_time]), (1, 2, 3))

    def test_fee_plan_apply_only_fills_enrollments_without_charges(self):
        student, e = self.student()
        e2 = Enrollment.objects.create(student=Student.objects.create(
            student_code='N', name='N', parent_name='p', parent_phone='1'), academic_year=self.y1, grade_level=self.g6)
        plan = FeePlan.objects.get(academic_year=self.y1, grade_level=self.g6)
        res = self.client.post(f'/api/fee-plans/{plan.pk}/apply/')
        self.assertEqual(res.data, {'enrollments_updated': 1})
        self.assertEqual(e.charges.count(), 5)
        self.assertEqual(e2.charges.count(), 5)


class RoleTests(Fixture):
    def test_finance_cannot_manage_students(self):
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(self.create_student('F', client=finance).status_code, 403)
        _, e = self.student()
        self.assertEqual(self.pay(e, 1000, client=finance).status_code, 201)
        self.assertEqual(finance.get('/api/users/').status_code, 403)

    def test_registrar_cannot_take_payments(self):
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        self.assertEqual(self.create_student('R', client=registrar).status_code, 201)
        e = Enrollment.objects.get()
        self.assertEqual(self.pay(e, 1000, client=registrar).status_code, 403)
        self.assertEqual(registrar.get('/api/receipts/').status_code, 403)
        self.assertEqual(registrar.delete(f'/api/students/{e.student_id}/').status_code, 403)
        res = registrar.post(f'/api/enrollments/{e.pk}/close/', {'decision': 'withdrawn'}, format='json')
        self.assertEqual(res.status_code, 200)

    def test_academic_enters_scores_only(self):
        _, academic = self.make_user(StaffProfile.ROLE_ACADEMIC)
        student, e = self.student()
        self.assertEqual(academic.post('/api/subjects/', {'name': 'منطق'}, format='json').status_code, 201)
        self.assertEqual(self.pay(e, 1000, client=academic).status_code, 403)
        self.assertEqual(academic.get('/api/students/').status_code, 200)
        self.assertEqual(academic.post('/api/academic-years/', {}, format='json').status_code, 403)
        res = academic.get('/api/dashboard/stats/')
        self.assertIsNone(res.data['finance'])

    def test_users_without_role_are_refused(self):
        plain = User.objects.create_user('plain', password='pw-for-tests')
        client = APIClient()
        res = client.post('/api/auth/login/', {'username': 'plain', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 403)
        client.force_authenticate(plain)
        self.assertEqual(client.get('/api/students/').status_code, 403)

    def test_login_with_email_or_username(self):
        boss, _ = self.make_user(StaffProfile.ROLE_ADMIN, 'mailer')
        boss.email = 'Mailer@Example.com'
        boss.set_password('pw-for-tests')
        boss.save()
        client = APIClient()
        url = '/api/auth/login/'
        for name in ('mailer', 'mailer@example.com', '  MAILER@example.com '):
            res = client.post(url, {'username': name, 'password': 'pw-for-tests'}, format='json')
            self.assertEqual(res.status_code, 200, name)
        res = client.post(url, {'username': 'mailer@example.com', 'password': 'wrong'}, format='json')
        self.assertEqual(res.status_code, 401)
        self.assertIn('غير صحيحة', res.data['error'])
        # A shared email signs in nobody.
        other = User.objects.create_user('other', email='mailer@example.com', password='pw-for-tests')
        res = client.post(url, {'username': 'mailer@example.com', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 401)
        other.delete()
        self.assertEqual(client.post(url, {'username': '', 'password': 'x'}, format='json').status_code, 400)

    def test_admin_manages_staff_accounts(self):
        res = self.client.post('/api/users/', {'username': 'cashier', 'password': 'Strong-pass-123',
                                               'role': 'finance'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        client = APIClient()
        res = client.post('/api/auth/login/', {'username': 'cashier', 'password': 'Strong-pass-123'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['user']['role'], 'finance')

        uid = User.objects.get(username='cashier').pk
        self.client.patch(f'/api/users/{uid}/', {'is_active': False}, format='json')
        self.assertEqual(client.post('/api/auth/refresh/').status_code, 401)

        self.assertEqual(self.client.post('/api/users/', {'username': 'x', 'password': '123',
                                                          'role': 'finance'}, format='json').status_code, 400)
        # A school admin can't lock themselves out.
        school_admin, client = self.make_user(StaffProfile.ROLE_ADMIN, 'school_admin')
        res = client.patch(f'/api/users/{school_admin.pk}/', {'is_active': False}, format='json')
        self.assertEqual(res.status_code, 400)
        # The platform operator is not one of the school's accounts.
        self.assertEqual(self.client.patch(f'/api/users/{self.operator_user.pk}/', {'is_active': False},
                                           format='json').status_code, 404)


class StudentDeleteTests(Fixture):
    def test_student_without_history_can_be_deleted(self):
        student, _ = self.student()
        Result.objects.create(student=student, total_score=10)
        self.assertEqual(self.client.delete(f'/api/students/{student.pk}/').status_code, 204)
        self.assertFalse(Student.objects.exists())
        self.assertFalse(Charge.objects.exists())

    def test_student_with_payment_or_scores_cannot_be_deleted(self):
        s1, e1 = self.student('A')
        self.pay(e1, 1000)
        self.assertEqual(self.client.delete(f'/api/students/{s1.pk}/').status_code, 409)
        s2, _ = self.student('B')
        result = Result.objects.create(student=s2)
        SubjectResult.objects.create(result=result, subject_name='Math', score=50)
        self.assertEqual(self.client.delete(f'/api/students/{s2.pk}/').status_code, 409)
        self.assertEqual(Student.objects.count(), 2)


class LegacyResultTests(Fixture):
    def test_old_results_are_read_only(self):
        student, _ = self.student()
        result = Result.objects.create(student=student, total_score=50)
        SubjectResult.objects.create(result=result, subject_name='Math', score=50)
        self.assertEqual(self.client.get(f'/api/results/?student={student.pk}').status_code, 200)
        self.assertEqual(self.client.post('/api/results/', {'student': student.pk}, format='json').status_code, 405)
        self.assertIn(self.client.post('/api/results/add_subject/', {}, format='json').status_code, (404, 405))
        res = self.client.get('/api/students/')
        self.assertEqual(res.data[0]['result']['subjects'][0]['subject_name'], 'Math')


class ExamFixture(Fixture):
    """Grade g8 (with tracks): Arabic and Math for all, Physics for science only."""

    def setUp(self):
        super().setUp()
        self.arabic = Subject.objects.create(name='عربي-ت', order=1)
        self.math = Subject.objects.create(name='رياضيات-ت', order=2)
        self.physics = Subject.objects.create(name='فيزياء-ت', order=3)
        GradeSubject.objects.create(grade_level=self.g8, subject=self.arabic, max_score=100, pass_score=50)
        GradeSubject.objects.create(grade_level=self.g8, subject=self.math, max_score=50, pass_score=25)
        GradeSubject.objects.create(grade_level=self.g8, subject=self.physics, specialization='Sci',
                                    max_score=100, pass_score=50)
        self.sci, self.e_sci = self.student('SCI', self.g8)
        self.e_sci.specialization = 'Sci'
        self.e_sci.save()
        self.lit, self.e_lit = self.student('LIT', self.g8)
        self.e_lit.specialization = 'Lit'
        self.e_lit.save()

    def create_exam(self, client=None, **extra):
        data = {'academic_year': self.y1.pk, 'grade_level': self.g8.pk, 'name': 'نهائي', 'kind': 'final'}
        data.update(extra)
        return (client or self.client).post('/api/exams/', data, format='json')

    def exam(self):
        res = self.create_exam()
        self.assertEqual(res.status_code, 201, res.data)
        exam = Exam.objects.get(pk=res.data['id'])
        es = {s.subject_id: s for s in exam.subjects.all()}
        return exam, es[self.arabic.pk], es[self.math.pk], es[self.physics.pk]

    def save(self, exam, rows, client=None):
        scores = [{'exam_subject': es.pk, 'enrollment': e.pk, **v} for es, e, v in rows]
        return (client or self.client).post(f'/api/exams/{exam.pk}/scores/', {'scores': scores}, format='json')

    def fill(self, exam, ar, ma, ph):
        return self.save(exam, [
            (ar, self.e_sci, {'score': 90}), (ma, self.e_sci, {'score': 40}), (ph, self.e_sci, {'score': 70}),
            (ar, self.e_lit, {'score': 60}), (ma, self.e_lit, {'status': 'absent'}),
        ])


class ExamTests(ExamFixture):
    def test_exam_copies_grade_subjects_and_freezes_marks(self):
        exam, ar, ma, ph = self.exam()
        self.assertEqual(exam.subjects.count(), 3)
        self.assertEqual(ma.max_score, 50)
        GradeSubject.objects.filter(subject=self.math).update(max_score=80)
        ma.refresh_from_db()
        self.assertEqual(ma.max_score, 50)
        self.assertEqual(self.create_exam().status_code, 400)  # same name again
        res = self.create_exam(grade_level=self.g6.pk, name='x')
        self.assertEqual(res.status_code, 400)  # grade has no subjects

    def test_score_validation(self):
        exam, ar, ma, ph = self.exam()
        res = self.save(exam, [(ma, self.e_sci, {'score': 51})])
        self.assertEqual(res.status_code, 400)
        res = self.save(exam, [(ph, self.e_lit, {'score': 10})])  # physics is science-only
        self.assertEqual(res.status_code, 400)
        res = self.save(exam, [(ar, self.e_sci, {'score': 80}), (ma, self.e_sci, {'score': -1})])
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Score.objects.exists())  # all or nothing
        other, _ = self.student('OTHER', self.g6)
        res = self.save(exam, [(ar, other.enrollments.get(), {'score': 10})])
        self.assertEqual(res.status_code, 400)

    def test_a_late_offline_save_does_not_overwrite_a_newer_correction(self):
        exam, ar, ma, ph = self.exam()
        # The teacher opened the sheet with no score, typed 40 offline.
        # Meanwhile the office entered 45.
        self.assertEqual(self.save(exam, [(ar, self.e_sci, {'score': 45})]).status_code, 200)
        res = self.save(exam, [(ar, self.e_sci, {'score': 40, 'was': None}),
                               (ma, self.e_sci, {'score': 30, 'was': None})])
        self.assertEqual(res.status_code, 409)
        self.assertEqual(len(res.data['conflicts']), 1)
        self.assertEqual(Score.objects.get(enrollment=self.e_sci, exam_subject=ar).score, 45)
        self.assertFalse(Score.objects.filter(exam_subject=ma).exists())  # nothing saved
        # Saving on top of what is there now works; so do saves without `was` (older apps).
        res = self.save(exam, [(ar, self.e_sci, {'score': 40, 'was': {'status': 'present', 'score': '45.00'}})])
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.save(exam, [(ar, self.e_sci, {'score': 41})]).status_code, 200)

    def test_results_absent_exempt_rank(self):
        exam, ar, ma, ph = self.exam()
        self.assertEqual(self.fill(exam, ar, ma, ph).status_code, 200)
        res = self.client.get(f'/api/exams/{exam.pk}/sheet/')
        rows = {r['student_code']: r for r in res.data['rows']}
        sci, lit = rows['SCI'], rows['LIT']
        self.assertEqual(sci['outcome'], 'passed')
        self.assertEqual(sci['total'], '200.00')
        self.assertEqual(sci['max_total'], '250.00')
        self.assertEqual(sci['percentage'], '80.00')
        self.assertEqual(sci['rank'], 1)
        self.assertEqual(lit['outcome'], 'failed')  # absent in math
        self.assertEqual(lit['failed_subjects'], [self.math.name])
        self.assertEqual(lit['max_total'], '150.00')  # absent counts in the max
        self.assertEqual(res.data['missing']['total_missing'], 0)

        # Exempt is left out of the totals entirely.
        self.save(exam, [(ma, self.e_lit, {'status': 'exempt'})])
        res = self.client.get(f'/api/exams/{exam.pk}/sheet/')
        lit = next(r for r in res.data['rows'] if r['student_code'] == 'LIT')
        self.assertEqual((lit['outcome'], lit['max_total'], lit['percentage']), ('passed', '100.00', '60.00'))
        # Ranked within the أدبي track (it sat other subjects than علمي): first of one.
        self.assertEqual((lit['rank'], lit['rank_of']), (1, 1))

    def test_rank_is_within_each_track(self):
        lit2, e_lit2 = self.student('LIT2', self.g8)
        e_lit2.specialization = 'Lit'
        e_lit2.save()
        exam, ar, ma, ph = self.exam()
        self.fill(exam, ar, ma, ph)
        self.save(exam, [(ma, self.e_lit, {'score': 50}), (ar, e_lit2, {'score': 95}), (ma, e_lit2, {'score': 45})])
        rows = {r['student_code']: r for r in self.client.get(f'/api/exams/{exam.pk}/sheet/').data['rows']}
        self.assertEqual((rows['SCI']['rank'], rows['SCI']['rank_of']), (1, 1))
        # LIT2 (93.33%) above LIT (73.33%), though SCI (80%) sits between them across tracks.
        self.assertEqual((rows['LIT2']['rank'], rows['LIT2']['rank_of']), (1, 2))
        self.assertEqual((rows['LIT']['rank'], rows['LIT']['rank_of']), (2, 2))

    def test_missing_scores_block_submission(self):
        exam, ar, ma, ph = self.exam()
        self.save(exam, [(ar, self.e_sci, {'score': 90})])
        res = self.client.post(f'/api/exams/{exam.pk}/transition/', {'action': 'submit'}, format='json')
        self.assertEqual(res.status_code, 400)
        sheet = self.client.get(f'/api/exams/{exam.pk}/sheet/').data
        self.assertEqual(sheet['missing']['total_missing'], 4)
        self.assertEqual(next(r for r in sheet['rows'] if r['student_code'] == 'SCI')['outcome'], 'incomplete')

    def test_withdrawn_students_are_left_out(self):
        exam, ar, ma, ph = self.exam()
        self.client.post(f'/api/enrollments/{self.e_lit.pk}/close/', {'decision': 'withdrawn'}, format='json')
        sheet = self.client.get(f'/api/exams/{exam.pk}/sheet/').data
        self.assertEqual([r['student_code'] for r in sheet['rows']], ['SCI'])

    def test_workflow_locks_scores_and_logs_reopen(self):
        exam, ar, ma, ph = self.exam()
        self.fill(exam, ar, ma, ph)
        _, academic = self.make_user(StaffProfile.ROLE_ACADEMIC)

        def go(action, client=None, **extra):
            return (client or self.client).post(
                f'/api/exams/{exam.pk}/transition/', {'action': action, **extra}, format='json')

        self.assertEqual(go('approve').status_code, 400)  # not submitted yet
        self.assertEqual(go('submit', academic).status_code, 200)
        self.assertEqual(self.save(exam, [(ar, self.e_sci, {'score': 10})]).status_code, 400)  # locked
        self.assertEqual(go('approve', academic).status_code, 403)  # admin only
        self.assertEqual(go('return').status_code, 400)  # reason required
        self.assertEqual(go('return', reason='راجع الرياضيات').status_code, 200)
        self.assertEqual(go('submit').status_code, 200)
        self.assertEqual(go('approve').status_code, 200)
        self.assertEqual(go('publish').status_code, 200)
        self.assertEqual(self.client.delete(f'/api/exams/{exam.pk}/').status_code, 409)

        # Correcting a published mark: reopen with a reason, change, and it is logged.
        self.assertEqual(go('reopen').status_code, 400)
        self.assertEqual(go('reopen', reason='خطأ في جمع ورقة').status_code, 200)
        res = self.save(exam, [(ar, self.e_sci, {'score': 95, 'reason': 'تصحيح جمع'})])
        self.assertEqual(res.status_code, 200)
        change = ScoreChange.objects.get()
        self.assertEqual((change.old_score, change.new_score, change.reason), (Decimal('90'), Decimal('95'), 'تصحيح جمع'))
        history = self.client.get(f'/api/exams/{exam.pk}/changes/').data
        self.assertEqual((history[0]['old'], history[0]['new']), ('90', '95'))
        actions = list(exam.events.values_list('action', flat=True))
        self.assertEqual(actions[0], 'reopened')
        self.assertIn('returned', actions)

    def test_teacher_enters_only_assigned_subjects(self):
        teacher, client = self.make_user(StaffProfile.ROLE_TEACHER)
        exam, ar, ma, ph = self.exam()
        self.assertEqual(client.get('/api/exams/').data, [])  # no assignment yet
        res = self.client.post('/api/teacher-assignments/', {
            'user': teacher.pk, 'grade_level': self.g8.pk, 'subject': self.math.pk}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(len(client.get('/api/exams/').data), 1)
        self.assertEqual(self.client.get('/api/teacher-assignments/teachers/').data,
                         [{'id': teacher.pk, 'name': 'teacher'}])
        self.assertEqual(client.get('/api/teacher-assignments/teachers/').status_code, 403)

        self.assertEqual(self.save(exam, [(ma, self.e_sci, {'score': 30})], client).status_code, 200)
        self.assertEqual(self.save(exam, [(ar, self.e_sci, {'score': 30})], client).status_code, 403)
        sheet = client.get(f'/api/exams/{exam.pk}/sheet/').data
        self.assertEqual([s['name'] for s in sheet['subjects']], [self.math.name])
        self.assertNotIn('total', sheet['rows'][0])
        self.assertEqual(self.create_exam(client, name='y').status_code, 403)
        self.assertEqual(client.post(f'/api/exams/{exam.pk}/transition/', {'action': 'submit'},
                                     format='json').status_code, 403)
        self.assertEqual(client.get('/api/students/').status_code, 403)

        # Only teacher accounts can be assigned.
        _, academic = self.make_user(StaffProfile.ROLE_ACADEMIC)
        academic_user = User.objects.get(username='academic')
        res = self.client.post('/api/teacher-assignments/', {
            'user': academic_user.pk, 'grade_level': self.g8.pk, 'subject': self.math.pk}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_report_card_shows_published_exams_only(self):
        exam, ar, ma, ph = self.exam()
        self.fill(exam, ar, ma, ph)
        url = f'/api/students/{self.sci.pk}/report-card/?year={self.y1.pk}'
        self.assertEqual(self.client.get(url).data['exams'], [])
        for action in ('submit', 'approve', 'publish'):
            self.client.post(f'/api/exams/{exam.pk}/transition/', {'action': action}, format='json')
        card = self.client.get(url).data
        self.assertEqual(card['grade'], self.g8.name)
        result = card['exams'][0]
        # Out of the ranked students of the same track (one علمي student here).
        self.assertEqual((result['percentage'], result['rank'], result['class_size']), ('80.00', 1, 1))
        self.assertEqual([s['name'] for s in result['subjects']], [self.arabic.name, self.math.name, self.physics.name])
        self.assertEqual(result['subjects'][1]['score'], '40')
        lit_card = self.client.get(f'/api/students/{self.lit.pk}/report-card/?year={self.y1.pk}').data
        self.assertEqual(len(lit_card['exams'][0]['subjects']), 2)  # no physics for literary track
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(finance.get(url).status_code, 403)

    def test_student_with_exam_scores_cannot_be_deleted(self):
        exam, ar, ma, ph = self.exam()
        self.save(exam, [(ar, self.e_sci, {'score': 50})])
        self.assertEqual(self.client.delete(f'/api/students/{self.sci.pk}/').status_code, 409)

    def test_draft_exam_marks_can_be_adjusted(self):
        exam, ar, ma, ph = self.exam()
        self.save(exam, [(ma, self.e_sci, {'score': 45})])
        res = self.client.patch(f'/api/exam-subjects/{ma.pk}/', {'max_score': 40}, format='json')
        self.assertEqual(res.status_code, 400)  # below an entered score
        res = self.client.patch(f'/api/exam-subjects/{ma.pk}/', {'max_score': 60, 'pass_score': 30}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        empty, _ = self.save(exam, [(ma, self.e_sci, {'score': ''})]), None
        self.assertFalse(Score.objects.exists())  # empty cell clears the score


class ExpenseTests(Fixture):
    def setUp(self):
        super().setUp()
        self.rent = ExpenseCategory.objects.get(name='إيجار')

    def spend(self, amount, client=None, **extra):
        data = {'category': self.rent.pk, 'amount': amount, 'description': 'إيجار نوفمبر',
                'spent_on': '2025-11-01'}
        data.update(extra)
        return (client or self.client).post('/api/expenses/', data, format='json')

    def test_expenses_entered_and_voided_not_deleted(self):
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        res = self.spend(300000, finance)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['amount'], '300000.00')
        self.assertEqual(self.spend(1000, finance, method='bankak').status_code, 400)  # needs reference
        self.assertEqual(self.spend(0, finance).status_code, 400)
        self.assertEqual(self.spend(1000, finance, spent_on='2999-01-01').status_code, 400)
        pk = res.data['id']
        self.assertEqual(finance.delete(f'/api/expenses/{pk}/').status_code, 405)
        self.assertEqual(finance.patch(f'/api/expenses/{pk}/', {'amount': 1}, format='json').status_code, 405)
        self.assertEqual(finance.post(f'/api/expenses/{pk}/void/', {'reason': 'x'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/expenses/{pk}/void/', {}, format='json').status_code, 400)
        res = self.client.post(f'/api/expenses/{pk}/void/', {'reason': 'مكرر'}, format='json')
        self.assertTrue(res.data['is_void'])
        self.assertEqual(Expense.objects.count(), 1)

    def test_other_roles_cannot_see_money_out(self):
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        for url in ('/api/expenses/', '/api/employees/', '/api/payroll-runs/', '/api/reports/cash-summary/'):
            self.assertEqual(registrar.get(url).status_code, 403, url)


class PayrollTests(Fixture):
    def setUp(self):
        super().setUp()
        self.ahmed = Employee.objects.create(name='أحمد', base_salary=200000)
        self.huda = Employee.objects.create(name='هدى', base_salary=150000)
        Employee.objects.create(name='سابق', base_salary=1, is_active=False)
        _, self.finance = self.make_user(StaffProfile.ROLE_FINANCE)

    def run_for(self, month, client=None):
        res = (client or self.finance).post('/api/payroll-runs/', {'year': 2025, 'month': month}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['id']

    def lines(self, run_id):
        return {l['employee_name']: l for l in self.client.get(f'/api/payroll-runs/{run_id}/').data['lines']}

    def act(self, run_id, action, client=None, **data):
        return (client or self.client).post(f'/api/payroll-runs/{run_id}/{action}/', data, format='json')

    def test_advance_repaid_through_payroll(self):
        res = self.finance.post('/api/salary-advances/', {
            'employee': self.ahmed.pk, 'amount': 100000, 'monthly_deduction': 60000, 'given_on': '2025-09-15',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)

        run1 = self.run_for(9)
        lines = self.lines(run1)
        self.assertEqual(set(lines), {'أحمد', 'هدى'})  # inactive left out
        self.assertEqual(lines['أحمد']['advance_deduction'], '60000.00')
        self.assertEqual(lines['أحمد']['net'], '140000.00')

        # Too large a deduction, or deductions above the salary, are refused.
        url = f'/api/payroll-runs/{run1}/lines/{lines["أحمد"]["id"]}/'
        self.assertEqual(self.finance.patch(url, {'advance_deduction': 100001}, format='json').status_code, 400)
        self.assertEqual(self.finance.patch(url, {'deductions': 150000}, format='json').status_code, 400)
        res = self.finance.patch(url, {'allowances': 10000}, format='json')
        self.assertEqual(res.data['net'], '150000.00')

        self.assertEqual(self.act(run1, 'approve', self.finance).status_code, 403)
        self.assertEqual(self.act(run1, 'pay', self.finance).status_code, 400)  # not approved yet
        self.assertEqual(self.act(run1, 'approve').status_code, 200)
        self.assertEqual(self.finance.patch(url, {'allowances': 0}, format='json').status_code, 400)  # locked
        res = self.act(run1, 'pay', self.finance, method='bankak', paid_on='2025-09-30')
        self.assertEqual((res.status_code, res.data['status']), (200, 'paid'))
        self.assertEqual(self.act(run1, 'reopen').status_code, 400)  # paid is final
        self.assertEqual(self.client.delete(f'/api/payroll-runs/{run1}/').status_code, 400)

        # Next month only the remaining 40,000 is suggested, then nothing.
        run2 = self.run_for(10)
        self.assertEqual(self.lines(run2)['أحمد']['advance_deduction'], '40000.00')
        self.act(run2, 'approve')
        run3 = self.run_for(11)
        self.assertEqual(self.lines(run3)['أحمد']['advance_deduction'], '0.00')
        self.assertEqual(self.client.get('/api/employees/').data[0]['advance_balance'], '0.00')

        # An advance already deducted cannot be deleted.
        adv = SalaryAdvance.objects.get()
        self.assertEqual(self.client.delete(f'/api/salary-advances/{adv.pk}/').status_code, 400)
        self.assertEqual(self.finance.post(
            '/api/payroll-runs/', {'year': 2025, 'month': 9}, format='json').status_code, 400)  # duplicate month

    def test_draft_lines_can_be_added_and_removed(self):
        run = self.run_for(9)
        late = Employee.objects.create(name='جديد', base_salary=90000)
        res = self.finance.post(f'/api/payroll-runs/{run}/add_employee/', {'employee': late.pk}, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(self.finance.post(f'/api/payroll-runs/{run}/add_employee/', {'employee': late.pk},
                                           format='json').status_code, 400)
        line_id = res.data['id']
        self.assertEqual(self.finance.delete(f'/api/payroll-runs/{run}/lines/{line_id}/').status_code, 204)
        self.assertEqual(PayrollRun.objects.get().lines.count(), 2)

    def test_cash_summary(self):
        student, e = self.student()
        self.pay(e, 250000)
        Payment.objects.update(paid_at=datetime.datetime(2025, 9, 10, 10, tzinfo=datetime.timezone.utc))
        rent = ExpenseCategory.objects.get(name='إيجار')
        Expense.objects.create(category=rent, amount=80000, spent_on='2025-09-05', description='x')
        Expense.objects.create(category=rent, amount=999, spent_on='2025-09-06', description='void',
                               voided_at='2025-09-07T00:00:00Z')
        SalaryAdvance.objects.create(employee=self.huda, amount=30000, monthly_deduction=30000, given_on='2025-09-20')
        run = self.run_for(9)
        self.act(run, 'approve')
        self.act(run, 'pay', paid_on='2025-09-30')
        res = self.finance.get(f'/api/reports/cash-summary/?year={self.y1.pk}')
        self.assertEqual(res.status_code, 200, res.data)
        sep = next(m for m in res.data['months'] if m['month'] == '2025-09')
        # Salaries 200,000 + (150,000 - 30,000 advance deduction) = 320,000 net.
        self.assertEqual((sep['income'], sep['expenses'], sep['advances'], sep['salaries']),
                         ('250000.00', '80000.00', '30000.00', '320000.00'))
        self.assertEqual(sep['net'], '-180000.00')
        self.assertEqual(res.data['by_category'], [{'name': 'إيجار', 'total': '80000.00'}])


class MultiSchoolTests(ExamFixture):
    """School B must see and touch nothing of school A (the fixture's school)."""

    def setUp(self):
        super().setUp()
        # School A data: a paid student with exam scores, finance records, a message.
        self.exam_a, ar, ma, ph = self.exam()
        self.fill(self.exam_a, ar, ma, ph)
        self.pay(self.e_sci, 50000)
        self.payment_a = Payment.objects.get()
        self.category_a = ExpenseCategory.objects.first()
        self.expense_a = Expense.objects.create(category=self.category_a, amount=1000, description='A')
        self.employee_a = Employee.objects.create(name='موظف أ', base_salary=1000)
        self.run_a = PayrollRun.objects.create(year=2025, month=1)
        self.teacher_a, _ = self.make_user(StaffProfile.ROLE_TEACHER, 'teacher_a')
        ContactMessage.objects.create(name='x', email='x@example.com', subject='s', message='m')

        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.school_b = School.objects.get(slug='nile')
        self.admin_b = User.objects.get(username='nile_admin')
        self.b = APIClient()
        self.b.force_authenticate(self.admin_b)

    def test_new_school_is_seeded_and_empty(self):
        me = self.b.get('/api/auth/me/').data
        self.assertEqual((me['school']['name'], me['role'], me['is_platform_admin']), ('مدرسة النيل', 'admin', False))
        grades = self.b.get('/api/grade-levels/?active=true').data
        self.assertEqual({g['stage'] for g in grades}, {'primary'})
        self.assertEqual(len(self.b.get('/api/grade-levels/').data), 14)
        self.assertEqual(len(self.b.get('/api/academic-years/').data), 1)
        self.assertEqual(len(self.b.get('/api/subjects/').data), 13)
        self.assertEqual(self.b.get('/api/dashboard/stats/').data['total_students'], 0)

    def test_lists_show_nothing_of_another_school(self):
        endpoints = [
            '/api/students/?year=all', '/api/enrollments/', '/api/charges/', '/api/payments/', '/api/receipts/',
            '/api/results/', '/api/fee-plans/', '/api/exams/', '/api/teacher-assignments/', '/api/users/',
            '/api/expenses/', '/api/employees/', '/api/salary-advances/', '/api/payroll-runs/',
            '/api/contact-messages/', '/api/grade-subjects/', '/api/teacher-assignments/teachers/',
        ]
        users = [u['username'] for u in self.b.get('/api/users/').data]
        self.assertEqual(users, ['nile_admin'])  # its own admin only
        endpoints.remove('/api/users/')
        for url in endpoints:
            res = self.b.get(url)
            self.assertEqual(res.status_code, 200, url)
            data = res.data['results'] if isinstance(res.data, dict) and 'results' in res.data else res.data
            self.assertEqual(len(data), 0, f'{url} leaked {data}')
        names = {g['name'] for g in self.b.get('/api/grade-levels/').data}
        self.assertNotIn(self.g8.name, names)  # fixture grades belong to A only
        self.assertEqual(self.b.get('/api/reports/arrears/').data['rows'], [])
        self.assertEqual(self.b.get('/api/reports/cash-summary/').data['totals']['income'], '0.00')
        stats = self.b.get('/api/dashboard/stats/').data
        self.assertEqual((stats['total_students'], stats['finance']['total_collected']), (0, Decimal('0')))

    def test_objects_of_another_school_are_not_found(self):
        receipt = Receipt.objects.get()
        for url in [
            f'/api/students/{self.sci.pk}/', f'/api/enrollments/{self.e_sci.pk}/',
            f'/api/payments/{self.payment_a.pk}/', f'/api/receipts/{receipt.pk}/',
            f'/api/exams/{self.exam_a.pk}/', f'/api/exams/{self.exam_a.pk}/sheet/',
            f'/api/academic-years/{self.y1.pk}/', f'/api/grade-levels/{self.g8.pk}/',
            f'/api/expenses/{self.expense_a.pk}/', f'/api/employees/{self.employee_a.pk}/',
            f'/api/payroll-runs/{self.run_a.pk}/', f'/api/users/{self.teacher_a.pk}/',
            f'/api/students/{self.sci.pk}/report-card/',
        ]:
            self.assertEqual(self.b.get(url).status_code, 404, url)
        # Writes aimed at A's records fail too.
        self.assertEqual(self.b.delete(f'/api/students/{self.sci.pk}/').status_code, 404)
        self.assertEqual(self.b.post(f'/api/expenses/{self.expense_a.pk}/void/', {'reason': 'x'},
                                     format='json').status_code, 404)
        self.assertEqual(self.b.post(f'/api/exams/{self.exam_a.pk}/transition/', {'action': 'submit'},
                                     format='json').status_code, 404)
        self.assertEqual(self.b.patch(f'/api/users/{self.teacher_a.pk}/', {'is_active': False},
                                      format='json').status_code, 404)
        self.assertTrue(User.objects.get(pk=self.teacher_a.pk).is_active)

    def test_cannot_reference_another_schools_records(self):
        b_grade = self.b.get('/api/grade-levels/?active=true').data[0]['id']
        b_year = self.b.get('/api/academic-years/').data[0]['id']
        checks = [
            ('/api/students/', {'student_code': 'X', 'name': 'x', 'parent_name': 'p', 'parent_phone': '0912345678',
                                'grade_level': self.g8.pk}),
            ('/api/payments/', {'enrollment_id': self.e_sci.pk, 'amount': 10}),
            ('/api/exams/', {'academic_year': self.y1.pk, 'grade_level': b_grade, 'name': 'x'}),
            ('/api/exams/', {'academic_year': b_year, 'grade_level': self.g8.pk, 'name': 'x'}),
            ('/api/fee-plans/', {'academic_year': self.y1.pk, 'grade_level': b_grade, 'items': []}),
            ('/api/expenses/', {'category': self.category_a.pk, 'amount': 5, 'description': 'x'}),
            ('/api/salary-advances/', {'employee': self.employee_a.pk, 'amount': 5, 'monthly_deduction': 5}),
            ('/api/grade-subjects/', {'grade_level': self.g8.pk, 'subject': self.arabic.pk}),
            ('/api/enrollments/', {'student': self.sci.pk, 'academic_year': b_year, 'grade_level': b_grade}),
        ]
        for url, data in checks:
            res = self.b.post(url, data, format='json')
            self.assertEqual(res.status_code, 400, f'{url} {data} -> {res.status_code} {res.data}')
        res = self.b.post(f'/api/academic-years/{b_year}/promote_all/', {'to_year': self.y1.pk}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.b.get(f'/api/students/?year={self.y1.pk}').status_code, 400)

        # A teacher of school A can't be assigned in school B.
        subject_b = self.b.get('/api/subjects/').data[0]['id']
        res = self.b.post('/api/teacher-assignments/', {
            'user': self.teacher_a.pk, 'grade_level': b_grade, 'subject': subject_b}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_same_codes_and_names_allowed_in_each_school(self):
        b_grade = self.b.get('/api/grade-levels/?active=true').data[0]['id']
        res = self.create_student(self.sci.student_code, client=self.b, grade_level=b_grade)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.create_student(self.sci.student_code, client=self.b, grade_level=b_grade).status_code, 400)
        self.assertEqual(self.b.post('/api/subjects/', {'name': self.arabic.name}, format='json').status_code, 201)
        self.assertEqual(self.b.post('/api/subjects/', {'name': self.arabic.name}, format='json').status_code, 400)
        self.assertEqual(Student._base_manager.filter(student_code=self.sci.student_code).count(), 2)

    def test_school_staff_cannot_manage_schools_and_operator_cannot_open_schools(self):
        self.assertEqual(self.b.get('/api/schools/').status_code, 403)
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        self.assertEqual(registrar.get('/api/schools/').status_code, 403)

        schools = self.platform.get('/api/schools/').data
        self.assertEqual([s['slug'] for s in schools], [self.school.slug, 'nile'])
        me = self.platform.get('/api/auth/me/').data
        self.assertTrue(me['is_platform_admin'])
        self.assertEqual((me['school'], me['schools'], me['subscription']), (None, [], None))
        # The operator sees the platform's figures, never a school's own data.
        for school in (self.school, self.school_b):
            for url in ('/api/students/?year=all', '/api/dashboard/stats/', '/api/payments/', '/api/family-messages/'):
                res = self.platform.get(url, HTTP_X_SCHOOL=str(school.pk))
                self.assertEqual(res.status_code, 403, url)
                self.assertIn('لا يفتح بيانات المدارس', str(res.data))
        # Staff can't switch with the header.
        res = self.b.get('/api/students/?year=all', HTTP_X_SCHOOL=str(self.school.pk))
        self.assertEqual(len(res.data), 0)

    def test_deactivated_school_locks_its_staff_out(self):
        self.platform.patch(f'/api/schools/{self.school_b.pk}/', {'is_active': False}, format='json')
        self.assertEqual(self.b.get('/api/students/').status_code, 403)
        self.admin_b.set_password('Nile-pass-2026')
        self.admin_b.save()
        res = APIClient().post('/api/auth/login/', {'username': 'nile_admin', 'password': 'Nile-pass-2026'},
                               format='json')
        self.assertEqual(res.status_code, 403)

    def test_new_staff_account_joins_the_admins_school(self):
        res = self.b.post('/api/users/', {'username': 'nile_cashier', 'password': 'Strong-pass-123',
                                          'role': 'finance'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(User.objects.get(username='nile_cashier').staff_profile.school, self.school_b)
        self.assertEqual([u['username'] for u in self.b.get('/api/users/').data], ['nile_admin', 'nile_cashier'])


class SubscriptionTests(Fixture):
    """Plans, trials, payments, read-only mode and limits."""

    def setUp(self):
        super().setUp()
        self.basic = Plan.objects.get(name='الأساسية')
        self.basic.monthly_price = 50000
        self.basic.save()
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة الرواد', 'slug': 'rowad', 'stages': ['primary'],
            'admin_username': 'rowad_admin', 'admin_email': 'rowad@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.school_b = School.objects.get(slug='rowad')
        self.sub = self.school_b.subscription
        self.b = APIClient()
        self.b.force_authenticate(User.objects.get(username='rowad_admin'))
        self.today = subscriptions.today()

    def set_end(self, days_from_today, is_trial=False):
        self.sub.period_end = self.today + datetime.timedelta(days=days_from_today)
        self.sub.is_trial = is_trial
        self.sub.save()

    def grade_b(self):
        return self.b.get('/api/grade-levels/?active=true').data[0]['id']

    def add_student(self, code):
        return self.b.post('/api/students/', {
            'student_code': code, 'name': code, 'parent_name': 'p', 'parent_phone': '0912345678',
            'grade_level': self.grade_b()}, format='json')

    def test_new_school_starts_a_trial(self):
        info = self.b.get('/api/auth/me/').data['subscription']
        self.assertEqual((info['status'], info['plan']['name'], info['days_left']), ('trial', 'الأساسية', 30))
        self.assertFalse(info['read_only'])
        # The original school is complimentary and never expires.
        me = self.client.get('/api/auth/me/').data['subscription']
        self.assertEqual((me['status'], me['days_left']), ('complimentary', None))

    def test_expired_school_is_read_only_until_paid(self):
        self.set_end(-30)
        self.assertEqual(self.b.get('/api/auth/me/').data['subscription']['status'], 'expired')
        self.assertEqual(self.b.get('/api/students/').status_code, 200)
        self.assertEqual(self.b.get('/api/dashboard/stats/').status_code, 200)
        res = self.add_student('R1')
        self.assertEqual(res.status_code, 403)
        self.assertIn('القراءة فقط', str(res.data))
        # The platform operator does not work inside schools; payment unlocks it.
        res = self.platform.post('/api/students/', {'student_code': 'R0', 'name': 'x', 'parent_name': 'p',
                                                    'parent_phone': '0912345678', 'grade_level': self.grade_b()},
                                 format='json', HTTP_X_SCHOOL=str(self.school_b.pk))
        self.assertEqual(res.status_code, 403)

        res = self.platform.post(f'/api/schools/{self.school_b.pk}/payments/',
                               {'months': 1, 'amount': '50000', 'reference': 'TRX-1'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['period_start'], self.today.isoformat())
        self.assertEqual(self.add_student('R1').status_code, 201)
        self.assertEqual(self.b.get('/api/auth/me/').data['subscription']['status'], 'active')

    def test_grace_period_still_allows_work(self):
        self.set_end(-3)
        info = self.b.get('/api/auth/me/').data['subscription']
        self.assertEqual((info['status'], info['read_only']), ('grace', False))
        self.assertEqual(self.add_student('G1').status_code, 201)

    def test_payment_extends_from_end_of_paid_period_and_void_restores(self):
        self.set_end(10)
        end_before = self.sub.period_end
        url = f'/api/schools/{self.school_b.pk}/payments/'
        first = self.platform.post(url, {'months': 2, 'amount': '100000'}, format='json').data
        self.assertEqual(first['period_start'], (end_before + datetime.timedelta(days=1)).isoformat())
        self.assertEqual(first['period_end'],
                         (subscriptions.add_months(end_before + datetime.timedelta(days=1), 2)
                          - datetime.timedelta(days=1)).isoformat())
        second = self.platform.post(url, {'months': 1, 'amount': '50000'}, format='json').data

        # Only the latest payment can be voided; voiding restores the previous end.
        res = self.platform.post(f'{url}{first["id"]}/void/', {'reason': 'خطأ'}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.platform.post(f'{url}{second["id"]}/void/', {'reason': ''}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.platform.post(f'{url}{second["id"]}/void/', {'reason': 'تحويل مرتجع'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.period_end.isoformat(), first['period_end'])
        detail = self.platform.get(f'/api/schools/{self.school_b.pk}/subscription/').data
        self.assertEqual(len(detail['payments']), 2)
        self.assertIn('payment_voided', [e['action'] for e in detail['events']])

    def test_void_puts_the_plan_back_and_keeps_later_extensions(self):
        self.set_end(10)
        end_before = self.sub.period_end
        plan_before = self.sub.plan_id
        bigger = Plan.objects.get(name='المتقدمة')
        self.assertNotEqual(bigger.pk, plan_before)
        url = f'/api/schools/{self.school_b.pk}/payments/'
        paid = self.platform.post(url, {'months': 1, 'amount': '80000', 'plan': bigger.pk}, format='json').data
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.plan_id, bigger.pk)
        self.platform.post(f'/api/schools/{self.school_b.pk}/extend/', {'days': 7, 'reason': 'ظرف'}, format='json')
        res = self.platform.post(f'{url}{paid["id"]}/void/', {'reason': 'تحويل مرتجع'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.sub.refresh_from_db()
        self.assertEqual(self.sub.plan_id, plan_before)
        self.assertEqual(self.sub.period_end, end_before + datetime.timedelta(days=7))

    def test_paying_during_trial_starts_today(self):
        self.set_end(20, is_trial=True)
        res = self.platform.post(f'/api/schools/{self.school_b.pk}/payments/',
                               {'months': 1, 'amount': '50000'}, format='json')
        self.assertEqual(res.data['period_start'], self.today.isoformat())
        self.sub.refresh_from_db()
        self.assertFalse(self.sub.is_trial)

    def test_plan_limits(self):
        self.basic.max_students = 1
        self.basic.max_staff = 2
        self.basic.save()
        self.assertEqual(self.add_student('L1').status_code, 201)
        res = self.add_student('L2')
        self.assertEqual(res.status_code, 400)
        self.assertIn('الحد الأقصى', str(res.data))
        self.assertEqual(self.b.post('/api/users/', {'username': 'r_cashier', 'password': 'Strong-pass-123',
                                                    'role': 'finance'}, format='json').status_code, 201)
        res = self.b.post('/api/users/', {'username': 'r_cashier2', 'password': 'Strong-pass-123',
                                          'role': 'finance'}, format='json')
        self.assertEqual(res.status_code, 400)
        # Upgrading lifts the limit.
        big = Plan.objects.get(name='المؤسسات (Enterprise)')
        self.platform.patch(f'/api/schools/{self.school_b.pk}/subscription/', {'plan': big.pk}, format='json')
        self.assertEqual(self.add_student('L2').status_code, 201)

    def test_extend_and_complimentary(self):
        self.set_end(-30)
        res = self.platform.post(f'/api/schools/{self.school_b.pk}/extend/', {'days': 7, 'reason': 'ظرف'},
                               format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['days_left'], 7)
        self.set_end(-30)
        self.platform.patch(f'/api/schools/{self.school_b.pk}/subscription/', {'complimentary': True}, format='json')
        self.assertEqual(self.add_student('C1').status_code, 201)

    def test_console_is_for_platform_admin_only(self):
        for url in ['/api/platform/overview/', '/api/plans/', f'/api/schools/{self.school_b.pk}/subscription/']:
            self.assertEqual(self.b.get(url).status_code, 403, url)
        self.assertEqual(self.b.post(f'/api/schools/{self.school_b.pk}/payments/',
                                     {'months': 12, 'amount': '1'}, format='json').status_code, 403)

    def test_overview_figures(self):
        self.platform.post(f'/api/schools/{self.school_b.pk}/payments/', {'months': 1, 'amount': '50000'},
                         format='json')
        self.add_student('O1')
        data = self.platform.get('/api/platform/overview/').data
        self.assertEqual(data['totals']['mrr'], '50000.00')
        self.assertEqual(data['totals']['revenue_this_month'], '50000.00')
        self.assertEqual(data['by_status']['active'], 1)
        self.assertEqual(data['by_status']['complimentary'], 1)
        row = next(r for r in data['schools'] if r['slug'] == 'rowad')
        self.assertEqual((row['usage']['students'], row['usage']['staff']), (1, 1))
        self.assertEqual(data['events'][0]['action'], 'payment_recorded')

        self.set_end(-30)
        data = self.platform.get('/api/platform/overview/').data
        self.assertEqual([r['slug'] for r in data['attention']], ['rowad'])
        self.assertEqual(data['totals']['mrr'], '0.00')

    def test_plans_are_managed_and_retired(self):
        res = self.platform.post('/api/plans/', {'name': 'خاصة', 'monthly_price': '20000', 'max_students': 100},
                               format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.platform.delete(f'/api/plans/{res.data["id"]}/').status_code, 405)
        self.platform.patch(f'/api/plans/{res.data["id"]}/', {'is_active': False}, format='json')
        res = self.platform.patch(f'/api/schools/{self.school_b.pk}/subscription/', {'plan': res.data['id']},
                                format='json')
        self.assertEqual(res.status_code, 400)


IPHONE = ('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 '
          '(KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1')
ANDROID = ('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) '
           'Chrome/124.0.0.0 Mobile Safari/537.36')
ANDROID_OLD = ('Mozilla/5.0 (Linux; Android 11; TECNO KF6i Build/RP1A.200720.011) AppleWebKit/537.36 '
               '(KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')
WINDOWS = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '
           'Chrome/124.0.0.0 Safari/537.36')


class AnalyticsTests(TestCase):
    VISITOR = '1b4e28ba-2fa1-11d2-883f-0016d3cca427'

    def track(self, ua=WINDOWS, visitor=None, path='/', **extra):
        headers = extra.pop('headers', {})
        data = {'visitor': visitor or self.VISITOR, 'session': 'aaaaaaaa-0000-4000-8000-000000000001',
                'path': path, 'tz': 'Africa/Khartoum', **extra}
        return APIClient().post('/api/analytics/track/', data, format='json', HTTP_USER_AGENT=ua, **headers)

    def test_device_parsing(self):
        self.assertEqual(analytics.parse_device(IPHONE)['device'], 'mobile')
        self.assertEqual(analytics.parse_device(IPHONE)['brand'], 'Apple')
        info = analytics.parse_device(ANDROID, 'SM-A515F', True)
        self.assertEqual((info['device'], info['os'], info['brand'], info['model']),
                         ('mobile', 'Android', 'Samsung', 'SM-A515F'))
        info = analytics.parse_device(ANDROID_OLD)
        self.assertEqual((info['brand'], info['model']), ('Tecno', 'TECNO KF6i'))
        self.assertEqual(analytics.parse_device(ANDROID)['brand'], 'غير معروف')  # reduced UA, no hint
        info = analytics.parse_device(WINDOWS)
        self.assertEqual((info['device'], info['os'], info['browser']), ('desktop', 'Windows', 'Chrome'))

    def test_track_stores_no_ip_and_resolves_country(self):
        self.assertEqual(self.track(path='/dashboard/students/15?x=1').status_code, 204)
        visit = Visit.objects.get()
        self.assertEqual((visit.country, visit.section, visit.path), ('SD', 'dashboard', '/dashboard/students/:id'))
        self.assertNotIn('127.0.0.1', str(visit.__dict__))
        # A trusted proxy header wins over the time zone.
        self.track(headers={'HTTP_CF_IPCOUNTRY': 'sa'})
        self.assertEqual(Visit.objects.first().country, 'SA')

    def test_bots_and_bad_input_are_ignored(self):
        self.track(ua='Googlebot/2.1 (+http://www.google.com/bot.html)')
        self.track(visitor='not a uuid; drop table')
        self.track(path='/api/students/')
        self.track(path='https://evil.example/')
        self.assertEqual(Visit.objects.count(), 0)

    def test_stats_for_platform_admin_only(self):
        self.track(ua=IPHONE)
        self.track(ua=IPHONE, path='/about')
        self.track(ua=ANDROID, visitor='2b4e28ba-2fa1-11d2-883f-0016d3cca427', model='SM-A515F', mobile=True,
                   tz='Asia/Riyadh', referrer='https://www.google.com/search?q=x')
        self.track(visitor='3b4e28ba-2fa1-11d2-883f-0016d3cca427', tz='UTC', path='/dashboard')

        self.assertEqual(APIClient().get('/api/platform/analytics/').status_code, 401)
        admin = User.objects.create_superuser('platform', 'p@example.com', 'x')
        client = APIClient()
        as_operator(client, admin)
        data = client.get('/api/platform/analytics/?days=7').data
        self.assertEqual(data['totals'], {'visitors': 3, 'sessions': 1, 'views': 4})
        self.assertEqual(data['today']['visitors'], 3)
        self.assertEqual(data['live'], 3)
        self.assertEqual(len(data['daily']), 7)
        self.assertEqual(data['daily'][-1]['visitors'], 3)
        self.assertEqual({c['key']: c['visitors'] for c in data['countries']}, {'SD': 1, 'SA': 1})
        self.assertEqual(data['unknown_country_visitors'], 1)
        self.assertEqual({d['key']: d['visitors'] for d in data['devices']}, {'mobile': 2, 'desktop': 1})
        self.assertEqual({b['key'] for b in data['brands']}, {'Apple', 'Samsung'})
        self.assertEqual(data['models'][0]['key'], 'SM-A515F')
        self.assertEqual(data['referrers'][0]['key'], 'google.com')
        public = client.get('/api/platform/analytics/?section=public').data
        self.assertEqual(public['totals']['visitors'], 2)

        # School staff can't see platform statistics.
        school = School.objects.order_by('id').first()
        staff = User.objects.create_user('clerk', password='x')
        StaffProfile.objects.create(user=staff, role=StaffProfile.ROLE_ADMIN, school=school)
        other = APIClient()
        other.force_authenticate(staff)
        self.assertEqual(other.get('/api/platform/analytics/').status_code, 403)

    def test_prune(self):
        self.track()
        Visit.objects.update(created_at=timezone.now() - datetime.timedelta(days=500))
        self.track()
        self.assertEqual(analytics.prune(400), 1)
        self.assertEqual(Visit.objects.count(), 1)


@override_settings(SITE_URL='https://school.example')
class PasswordResetTests(Fixture):
    def setUp(self):
        super().setUp()
        from django.core.cache import cache
        cache.clear()  # rate-limit counters live in the cache
        self.user, _ = self.make_user(StaffProfile.ROLE_FINANCE, 'cashier')
        self.user.email = 'cashier@example.com'
        self.user.first_name = 'أمين'
        self.user.set_password('Old-pass-2026')
        self.user.save()
        self.anon = APIClient()

    def request_reset(self, identifier):
        return self.anon.post('/api/auth/password-reset/', {'identifier': identifier}, format='json')

    def link_parts(self):
        import re
        found = re.search(r'/reset-password\?uid=([^&\s]+)&token=(\S+)', mail.outbox[-1].body)
        return found.group(1), found.group(2)

    def test_reset_by_email_or_username(self):
        res = self.request_reset('CASHIER@example.com')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, ['cashier@example.com'])
        self.assertIn('https://school.example/reset-password?uid=', message.body)
        self.assertIn(self.school.name, message.body)
        self.request_reset('cashier')
        self.assertEqual(len(mail.outbox), 2)

    def test_same_answer_and_no_email_for_unknown_or_unusable_accounts(self):
        known = self.request_reset('cashier@example.com').data
        mail.outbox.clear()
        self.assertEqual(self.request_reset('nobody@example.com').data, known)
        # No email address, inactive, or no dashboard role: nothing is sent.
        no_email, _ = self.make_user(StaffProfile.ROLE_REGISTRAR, 'noemail')
        self.request_reset('noemail')
        inactive, _ = self.make_user(StaffProfile.ROLE_REGISTRAR, 'gone')
        inactive.email, inactive.is_active = 'gone@example.com', False
        inactive.save()
        self.request_reset('gone@example.com')
        User.objects.create_user('website_user', email='plain@example.com', password='x')
        self.request_reset('plain@example.com')
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.request_reset('').status_code, 400)

    def test_confirm_sets_password_once(self):
        self.request_reset('cashier')
        uid, token = self.link_parts()
        url = '/api/auth/password-reset/confirm/'
        check = self.anon.post(url, {'uid': uid, 'token': token}, format='json')
        self.assertEqual((check.status_code, check.data['username']), (200, 'cashier'))
        weak = self.anon.post(url, {'uid': uid, 'token': token, 'password': '123'}, format='json')
        self.assertEqual(weak.status_code, 400)
        self.assertIn('password', weak.data)
        res = self.anon.post(url, {'uid': uid, 'token': token, 'password': 'New-pass-2026!'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn('تم تغيير كلمة المرور', mail.outbox[-1].subject)
        login = self.anon.post('/api/auth/login/', {'username': 'cashier', 'password': 'New-pass-2026!'}, format='json')
        self.assertEqual(login.status_code, 200)
        # The link can't be used again.
        again = self.anon.post(url, {'uid': uid, 'token': token, 'password': 'Other-pass-2026!'}, format='json')
        self.assertEqual(again.status_code, 400)

    def test_bad_or_expired_links(self):
        url = '/api/auth/password-reset/confirm/'
        self.assertEqual(self.anon.post(url, {'uid': 'xx', 'token': 'yy'}, format='json').status_code, 400)
        self.request_reset('cashier')
        uid, token = self.link_parts()
        with override_settings(PASSWORD_RESET_TIMEOUT=-1):
            self.assertEqual(self.anon.post(url, {'uid': uid, 'token': token}, format='json').status_code, 400)
        # Deactivating the account kills its links.
        self.user.is_active = False
        self.user.save()
        self.assertEqual(self.anon.post(url, {'uid': uid, 'token': token}, format='json').status_code, 400)

    def test_new_school_admin_email(self):
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة الأمل', 'slug': 'amal', 'admin_username': 'amal_admin',
            'admin_email': 'head@amal.example',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        admin = User.objects.get(username='amal_admin')
        self.assertEqual(admin.email, 'head@amal.example')
        self.assertFalse(admin.has_usable_password())
        self.assertNotIn('reset-password', str(res.data))  # the operator never gets the link

    def test_new_school_needs_the_admins_email_and_ignores_a_password(self):
        body = {'name': 'مدرسة الأمل', 'slug': 'amal', 'admin_username': 'amal_admin'}
        res = self.platform.post('/api/schools/', body, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(School.objects.filter(slug='amal').exists())
        res = self.platform.post('/api/schools/', {**body, 'admin_email': 'head@amal.example',
                                                   'admin_password': 'Known-to-operator-1'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertFalse(User.objects.get(username='amal_admin').check_password('Known-to-operator-1'))
        self.request_reset('amal_admin')  # an expired link is not a dead end
        uid, token = self.link_parts()
        res = self.anon.post('/api/auth/password-reset/confirm/',
                             {'uid': uid, 'token': token, 'password': 'Chosen-by-owner-1'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(User.objects.get(username='amal_admin').check_password('Chosen-by-owner-1'))

    @override_settings(EMAIL_BACKEND='school.emails.NotSentBackend')
    def test_no_school_is_left_behind_when_the_email_cannot_go_out(self):
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة الأمل', 'slug': 'amal', 'admin_username': 'amal_admin',
            'admin_email': 'head@amal.example'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(School.objects.filter(slug='amal').exists())
        self.assertFalse(User.objects.filter(username='amal_admin').exists())


class AuthAndPublicTests(TestCase):
    def test_api_requires_authentication(self):
        client = APIClient()
        self.assertEqual(client.get('/api/students/').status_code, 401)
        self.assertEqual(client.post('/api/payments/', {}, format='json').status_code, 401)

    def test_no_anonymous_contact_inbox(self):
        # Visitors write from a school's own page, which names the school; the old
        # endpoint dropped messages into whichever school came first.
        res = APIClient().post('/api/contact-messages/', {
            'name': 'A', 'email': 'a@example.com', 'subject': 's', 'message': 'm'}, format='json')
        self.assertIn(res.status_code, (401, 403))
        self.assertFalse(ContactMessage.objects.exists())

    def test_login_cookie_and_refresh(self):
        User.objects.create_superuser('boss', 'b@example.com', 'pw-for-tests')
        client = APIClient()
        res = client.post('/api/auth/login/', {'username': 'boss', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['user']['role'], 'admin')
        self.assertEqual(res.cookies['access_token']['samesite'], 'Lax')
        self.assertEqual(client.post('/api/auth/refresh/').status_code, 200)


class PlatformRequestTests(TestCase):
    """The public website's requests: booking, tracking, follow-up and conversion to a school."""

    def setUp(self):
        from django.core.cache import cache
        cache.clear()
        self.public = APIClient()
        self.admin = User.objects.create_superuser('owner', 'owner@example.com', 'pw-for-tests')
        self.console = APIClient()
        as_operator(self.console, self.admin)

    def book(self, **extra):
        data = {'kind': 'trial', 'contact_name': 'أحمد', 'phone': '0912 345 678', 'email': 'ahmed@example.com',
                'school_name': 'مدرسة النيلين', 'city': 'الخرطوم', 'students_estimate': 250, **extra}
        return self.public.post('/api/public/requests/', data, format='json')

    def test_public_plans_list_active_plans_only(self):
        from school.models import Plan
        Plan.objects.create(name='قديمة', monthly_price=1, is_active=False)
        res = self.public.get('/api/public/plans/')
        self.assertEqual(res.status_code, 200)
        names = [p['name'] for p in res.data['plans']]
        self.assertIn('الأساسية', names)
        self.assertNotIn('قديمة', names)
        self.assertIn('الخرطوم', res.data['states'])

    def test_booking_gives_a_code_and_notifies(self):
        res = self.book()
        self.assertEqual(res.status_code, 201, res.data)
        code = res.data['code']
        self.assertRegex(code, r'^SM-[A-Z2-9]{6}$')
        recipients = sorted(tuple(m.to) for m in mail.outbox)
        self.assertEqual(recipients, [('ahmed@example.com',), ('owner@example.com',)])
        self.assertTrue(any(code in m.body for m in mail.outbox))

    def test_validation(self):
        self.assertEqual(self.book(school_name='').status_code, 400)
        self.assertEqual(self.book(phone='12').status_code, 400)
        res = self.public.post('/api/public/requests/', {'kind': 'question', 'contact_name': 'سارة',
                                                         'phone': '0912345678'}, format='json')
        self.assertIn('message', res.data)

    def test_quote_is_an_enquiry_and_upgrades_are_not_public(self):
        from school.models import PlatformRequest
        res = self.book(kind='question', message='طلب تسعيرة لباقة: المتقدمة')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(PlatformRequest.objects.get().kind, 'question')
        self.assertEqual(self.book(kind='upgrade').status_code, 400)

    def test_honeypot_stores_nothing(self):
        from school.models import PlatformRequest
        res = self.book(website='http://spam.example')
        self.assertEqual(res.status_code, 201)
        self.assertFalse(PlatformRequest.objects.exists())

    def test_tracking_needs_the_matching_phone(self):
        code = self.book().data['code']
        track = lambda phone, c=code: self.public.post('/api/public/requests/track/',
                                                       {'code': c.lower(), 'phone': phone}, format='json')
        self.assertEqual(track('0999999999').status_code, 404)
        self.assertEqual(track('0912345678', 'SM-XXXXXX').status_code, 404)
        res = track('+249 912 345 678')  # same number, international form
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['status'], 'new')
        self.assertEqual(len(res.data['updates']), 1)
        self.assertNotIn('internal_notes', res.data)
        self.assertNotIn('phone', res.data)

    def test_console_is_for_platform_admins_only(self):
        self.book()
        self.assertEqual(self.public.get('/api/platform-requests/').status_code, 401)
        res = self.console.get('/api/platform-requests/?status=open')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data['results']), 1)
        self.assertEqual(res.data['counts']['new'], 1)
        self.assertEqual(self.console.get('/api/platform/overview/').data['requests_new'], 1)

    def test_progress_shows_public_notes_and_hides_internal_ones(self):
        code = self.book().data['code']
        lead_id = self.console.get('/api/platform-requests/').data['results'][0]['id']
        mail.outbox.clear()
        res = self.console.post(f'/api/platform-requests/{lead_id}/progress/', {
            'status': 'scheduled', 'note': 'موعد العرض الأحد 10 صباحاً', 'internal_notes': 'مهتم بالباقة المتقدمة',
        }, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['internal_notes'], 'مهتم بالباقة المتقدمة')
        self.assertEqual(len(mail.outbox), 1)
        tracked = self.public.post('/api/public/requests/track/', {'code': code, 'phone': '0912345678'},
                                   format='json').data
        self.assertEqual(tracked['status_display'], 'تم تحديد موعد')
        self.assertEqual(tracked['updates'][-1]['note'], 'موعد العرض الأحد 10 صباحاً')
        self.assertNotIn('مهتم', str(tracked))
        bad = self.console.post(f'/api/platform-requests/{lead_id}/progress/', {'status': 'nope'}, format='json')
        self.assertEqual(bad.status_code, 400)

    def test_convert_creates_the_school_with_a_trial(self):
        self.book()
        lead_id = self.console.get('/api/platform-requests/').data['results'][0]['id']
        res = self.console.post(f'/api/platform-requests/{lead_id}/convert/', {
            'slug': 'nilain', 'admin_username': 'nilain_admin',
            'stages': ['primary'], 'trial_days': 14,
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['status'], 'trial')
        school = School.objects.get(slug='nilain')
        self.assertEqual(school.name, 'مدرسة النيلين')
        self.assertEqual(res.data['school'], school.id)
        self.assertTrue(school.subscription.is_trial)
        admin = User.objects.get(username='nilain_admin')
        self.assertEqual(admin.email, 'ahmed@example.com')
        self.assertEqual(admin.staff_profile.school, school)
        # The operator never sets the password: the admin chooses it from the emailed link.
        self.assertFalse(admin.has_usable_password())
        link = next(m for m in mail.outbox if m.to == ['ahmed@example.com'] and 'reset-password' in m.body)
        self.assertIn('nilain_admin', link.body)
        again = self.console.post(f'/api/platform-requests/{lead_id}/convert/', {'slug': 'other'}, format='json')
        self.assertEqual(again.status_code, 400)


class AppShellTests(TestCase):
    """The app page and its offline worker."""

    def test_app_page_is_never_cached_and_worker_is_served(self):
        page = self.client.get('/dashboard/students')
        self.assertEqual(page.status_code, 200)
        self.assertIn('no-cache', page['Cache-Control'])
        worker = self.client.get('/app-sw.js')
        self.assertEqual(worker.status_code, 200)
        self.assertIn('javascript', worker['Content-Type'])
        # It keeps the app only: data and the portal always go to the network.
        body = worker.content.decode()
        self.assertIn("path.startsWith('/api/')", body)
        self.assertIn("path.startsWith('/portal')", body)

    def test_a_file_of_an_older_release_is_not_found(self):
        # Answered with the page, a script would be refused and the page kept in its place.
        self.assertEqual(self.client.get('/static/assets/StaffArea-gone1234.js').status_code, 404)

    def test_only_built_files_are_kept_for_good(self):
        import re
        kept = re.compile(settings.WHITENOISE_IMMUTABLE_FILE_TEST).search
        for name in ('assets/index-DLF99TEF.js', 'assets/NotFound-CT_L-YBi.js', 'favicon.0123456789ab.svg'):
            self.assertTrue(kept(f'/static/{name}'), name)
        for name in ('favicon.svg', 'icons/portal-badge-96.png', 'icons/portal-192.png', 'staticfiles.json'):
            self.assertFalse(kept(f'/static/{name}'), name)


class SchoolPageTests(TestCase):
    """Each school's public page: activation by plan or add-on, publishing, editing and messages."""

    def setUp(self):
        import shutil
        import tempfile
        from django.core.cache import cache
        cache.clear()
        media = tempfile.mkdtemp()  # uploads go to a throwaway folder
        self.addCleanup(shutil.rmtree, media, ignore_errors=True)
        override = override_settings(MEDIA_ROOT=media)
        override.enable()
        self.addCleanup(override.disable)
        self.owner = User.objects.create_superuser('owner', 'owner@example.com', 'pw-for-tests')
        self.console = APIClient()
        as_operator(self.console, self.owner)
        self.basic = Plan.objects.get(name='الأساسية')
        res = self.console.post('/api/schools/', {
            'name': 'مدرسة الرواد', 'slug': 'rowad', 'stages': ['primary', 'secondary'], 'plan': self.basic.id,
            'admin_username': 'rowad_admin', 'admin_email': 'rowad@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.school = School.objects.get(slug='rowad')
        self.admin = APIClient()
        self.admin.force_authenticate(User.objects.get(username='rowad_admin'))
        self.public = APIClient()

    def publish(self, **extra):
        return self.admin.patch('/api/school-page/', {
            'is_published': True, 'tagline': 'تعليم بجودة عالية', 'about': 'مدرسة خاصة في أم درمان',
            'highlights': [{'title': 'معامل حديثة', 'text': 'علوم وحاسوب'}], **extra,
        }, format='json')

    def test_school_picks_its_page_layout(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.assertEqual(self.publish().data['layout'], 'classic')
        self.assertEqual(self.public.get('/api/public/schools/rowad/').data['layout'], 'classic')
        res = self.admin.patch('/api/school-page/', {'layout': 'formal'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.public.get('/api/public/schools/rowad/').data['layout'], 'formal')
        res = self.admin.patch('/api/school-page/', {'layout': 'neon'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.public.get('/api/public/schools/rowad/').data['layout'], 'formal')

    def test_page_lists_stages_with_their_grades(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.publish()
        stages = self.public.get('/api/public/schools/rowad/').data['stages']
        self.assertEqual([s['value'] for s in stages], ['primary', 'secondary'])
        from school.models import GradeLevel
        names = list(GradeLevel._base_manager.filter(school=self.school, school_stage__kind='primary', is_active=True)
                     .order_by('order').values_list('name', flat=True))
        self.assertTrue(names)
        self.assertEqual(stages[0]['grades'], names)
        # A grade the school switches off leaves the page too.
        GradeLevel._base_manager.filter(school=self.school, name=names[0]).update(is_active=False)
        stages = self.public.get('/api/public/schools/rowad/').data['stages']
        self.assertNotIn(names[0], stages[0]['grades'])
        # Another school's grades never appear.
        other = School.objects.create(name='مدرسة أخرى', slug='other')
        GradeLevel._base_manager.create(school=other, stage='primary', name='صف مدرسة أخرى', order=1)
        grades = [g for s in self.public.get('/api/public/schools/rowad/').data['stages'] for g in s['grades']]
        self.assertNotIn('صف مدرسة أخرى', grades)
        self.admin.patch('/api/school-page/', {'show_stages': False}, format='json')
        self.assertEqual(self.public.get('/api/public/schools/rowad/').data['stages'], [])

    def test_group_links_only_the_same_owners_live_pages(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.publish(layout='campus')
        # Several schools under one owner is the Enterprise plan.
        self.console.patch(f'/api/schools/{self.school.id}/subscription/',
                           {'plan': subscriptions.enterprise_plan().id}, format='json')
        owner = User.objects.get(username='rowad_admin')
        branch = self.console.post('/api/schools/', {'name': 'الرواد فرع بحري', 'slug': 'rowad-bahri',
                                                     'owner': owner.id, 'plan': self.basic.id}, format='json')
        self.assertEqual(branch.status_code, 201, branch.data)
        stranger = self.console.post('/api/schools/', {'name': 'مدرسة غريبة', 'slug': 'stranger', 'plan': self.basic.id,
                                                       'admin_username': 'stranger_admin',
                                                       'admin_email': 'stranger@example.com'}, format='json')
        self.assertEqual(stranger.status_code, 201, stranger.data)
        for school_id, username in [(branch.data['id'], None), (stranger.data['id'], 'stranger_admin')]:
            self.console.patch(f'/api/schools/{school_id}/subscription/', {'page_addon': True}, format='json')
            page = SchoolPage.objects.get_or_create(school_id=school_id)[0]
            page.is_published = True
            page.save()

        # Off by default: the page does not reveal the owner's other schools.
        self.assertEqual(self.public.get('/api/public/schools/rowad/').data['group'], [])
        self.admin.patch('/api/school-page/', {'show_group': True}, format='json')
        group = self.public.get('/api/public/schools/rowad/').data['group']
        self.assertEqual([g['slug'] for g in group], ['rowad-bahri'])
        # The branch's page lists the first school back, through the same owner.
        branch_page = SchoolPage.objects.get(school_id=branch.data['id'])
        branch_page.show_group = True
        branch_page.save()
        self.assertEqual([g['slug'] for g in self.public.get('/api/public/schools/rowad-bahri/').data['group']], ['rowad'])
        # An unpublished branch drops out.
        branch_page.is_published = False
        branch_page.save()
        self.assertEqual(self.public.get('/api/public/schools/rowad/').data['group'], [])

    def test_plans_seeded_with_the_page_feature(self):
        self.assertFalse(self.basic.includes_page)
        self.assertTrue(Plan.objects.get(name='المتقدمة').includes_page)

    def test_basic_plan_page_stays_hidden_until_the_addon(self):
        res = self.publish()
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['access']['enabled'])
        self.assertFalse(res.data['live'])
        self.assertEqual(self.public.get('/api/public/schools/rowad/').status_code, 404)

        res = self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['page']['source'], 'addon')
        page = self.public.get('/api/public/schools/rowad/')
        self.assertEqual(page.status_code, 200)
        self.assertEqual(page.data['name'], 'مدرسة الرواد')
        self.assertEqual([s['value'] for s in page.data['stages']], ['primary', 'secondary'])
        self.assertIsNone(page.data['students'])
        self.assertEqual([s['slug'] for s in self.public.get('/api/public/schools/').data], ['rowad'])
        # Visitors see the school's plan on its page and its directory card.
        self.assertEqual(page.data['plan'], 'الأساسية')
        self.assertEqual(self.public.get('/api/public/schools/').data[0]['plan'], 'الأساسية')

    def test_plan_that_includes_it_and_unpublishing(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/',
                           {'plan': Plan.objects.get(name='المتقدمة').id}, format='json')
        self.publish()
        self.assertEqual(self.public.get('/api/public/schools/rowad/').status_code, 200)
        self.admin.patch('/api/school-page/', {'is_published': False}, format='json')
        self.assertEqual(self.public.get('/api/public/schools/rowad/').status_code, 404)
        self.assertEqual(self.public.get('/api/public/schools/').data, [])

    def test_expired_or_suspended_school_hides_the_page(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.publish()
        sub = self.school.subscription
        sub.period_end = subscriptions.today() - datetime.timedelta(days=60)
        sub.save()
        self.assertEqual(self.public.get('/api/public/schools/rowad/').status_code, 404)
        sub.period_end = subscriptions.today() + datetime.timedelta(days=10)
        sub.save()
        self.school.is_active = False
        self.school.save()
        self.assertEqual(self.public.get('/api/public/schools/rowad/').status_code, 404)

    def test_only_the_school_admin_edits_and_validation(self):
        teacher = User.objects.create_user('t1', password='x')
        from school.models import StaffProfile
        StaffProfile.objects.create(user=teacher, role=StaffProfile.ROLE_TEACHER, school=self.school)
        client = APIClient()
        client.force_authenticate(teacher)
        self.assertEqual(client.get('/api/school-page/').status_code, 403)
        self.assertEqual(self.public.get('/api/school-page/').status_code, 401)
        too_many = [{'title': f'ميزة {i}'} for i in range(7)]
        self.assertEqual(self.publish(highlights=too_many).status_code, 400)
        self.assertEqual(self.publish(map_url='javascript:alert(1)').status_code, 400)

    def test_messages_reach_the_school_inbox(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.publish()
        url = '/api/public/schools/rowad/messages/'
        self.assertEqual(self.public.post(url, {'name': 'ولي أمر', 'message': 'رسوم الصف الأول؟'}, format='json').status_code, 400)
        res = self.public.post(url, {'name': 'ولي أمر', 'phone': '0912345678', 'message': 'رسوم الصف الأول؟'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        inbox = self.admin.get('/api/contact-messages/').data
        inbox = inbox.get('results', inbox) if isinstance(inbox, dict) else inbox
        self.assertEqual(len(inbox), 1)
        self.assertEqual(inbox[0]['phone'], '0912345678')
        self.admin.patch('/api/school-page/', {'accept_messages': False}, format='json')
        self.assertEqual(self.public.post(url, {'name': 'x', 'phone': '0912345678', 'message': 'y'}, format='json').status_code, 404)

    def test_page_shows_fees_from_the_dashboard_only_when_chosen(self):
        self.console.patch(f'/api/schools/{self.school.id}/subscription/', {'page_addon': True}, format='json')
        self.publish()
        token = activate(self.school)
        try:
            year = AcademicYear.objects.get(is_current=True)  # made with the school
            grade = GradeLevel.objects.filter(is_active=True).first()
            plan = FeePlan.objects.create(academic_year=year, grade_level=grade)
            for n in (1, 2):
                FeePlanItem.objects.create(plan=plan, kind='tuition', installment_number=n, description=f'القسط {n}', amount=200000)
            FeePlanItem.objects.create(plan=plan, kind='books', description='كتب', amount=50000)
        finally:
            deactivate(token)
        # Another school's current plans never show here.
        other = School.objects.create(name='أخرى', slug='other-fees')
        token = activate(other)
        try:
            oy = AcademicYear.objects.create(name='2026-2027', start_date=datetime.date(2026, 7, 1),
                                             end_date=datetime.date(2027, 6, 30), is_current=True)
            og = GradeLevel.objects.create(stage='primary', name=grade.name, order=99)
            op = FeePlan.objects.create(academic_year=oy, grade_level=og)
            FeePlanItem.objects.create(plan=op, kind='tuition', installment_number=1, description='x', amount=1)
        finally:
            deactivate(token)
        self.assertIsNone(self.public.get('/api/public/schools/rowad/').data['fees'])  # off by default
        self.admin.patch('/api/school-page/', {'show_fees': True}, format='json')
        fees = self.public.get('/api/public/schools/rowad/').data['fees']
        self.assertEqual(fees['year'], year.name)
        self.assertEqual(fees['grades'][grade.name]['annual'], '450000.00')
        self.assertEqual(fees['grades'][grade.name]['installments'], 2)
        self.assertEqual(fees['grades'][grade.name]['extras'], [{'label': 'كتب', 'amount': '50000.00'}])

    def test_uploads_are_shrunk_to_webp(self):
        import io
        from PIL import Image
        from django.core.files.uploadedfile import SimpleUploadedFile
        buf = io.BytesIO()
        Image.new('RGB', (4000, 2000), (20, 120, 60)).save(buf, 'JPEG')
        cover = SimpleUploadedFile('cover.jpg', buf.getvalue(), content_type='image/jpeg')
        res = self.admin.post('/api/school-page/image/', {'kind': 'cover', 'file': cover}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['cover'].endswith('.webp'))
        page = SchoolPage.objects.get(school=self.school)
        with Image.open(page.cover.path) as img:
            self.assertEqual((img.format, img.size), ('WEBP', (1600, 800)))

    def test_logo_upload_checks_the_file(self):
        import io
        from PIL import Image
        from django.core.files.uploadedfile import SimpleUploadedFile
        buf = io.BytesIO()
        Image.new('RGB', (40, 40), (20, 120, 60)).save(buf, 'PNG')
        good = SimpleUploadedFile('logo.png', buf.getvalue(), content_type='image/png')
        res = self.admin.post('/api/school-page/image/', {'kind': 'logo', 'file': good}, format='multipart')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['logo'].startswith('/media/schools/'))
        fake = SimpleUploadedFile('x.png', b'<svg onload=alert(1)>', content_type='image/png')
        self.assertEqual(self.admin.post('/api/school-page/image/', {'kind': 'logo', 'file': fake}, format='multipart').status_code, 400)
        res = self.admin.delete('/api/school-page/image/?kind=logo')
        self.assertEqual(res.data['logo'], '')


class PortalFixture(Fixture):
    """A school with the portal add-on, two siblings (P1, P2) and another family (P3)."""

    def setUp(self):
        super().setUp()
        from django.core.cache import cache
        cache.clear()  # rate-limit counters live in the cache
        self.sub = subscriptions.get_subscription(self.school) or subscriptions.start_trial(self.school)
        self.sub.plan = Plan.objects.get(name='الأساسية')
        self.sub.complimentary = False
        self.sub.portal_addon = True
        self.sub.period_end = datetime.date.today() + datetime.timedelta(days=30)
        self.sub.save()
        self.s1, self.e1 = self.student('P1', parent_phone='0912345678')
        self.s2, self.e2 = self.student('P2', grade=self.g7, parent_phone='+249 912 345 678')  # sibling
        self.s3, self.e3 = self.student('P3', parent_phone='0999999999')  # another family
        self.pay(self.e1, 150000)
        self.pay(self.e3, 100000)

    def student(self, code='S1', grade=None, **extra):
        res = self.create_student(code, grade, **extra)
        self.assertEqual(res.status_code, 201, res.data)
        student = Student.objects.get(student_code=code)
        return student, student.enrollments.get()

    def issue(self, student, kind='guardian', client=None):
        res = (client or self.client).post(f'/api/students/{student.pk}/portal/',
                                           {'kind': kind, 'action': 'code'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['code']

    def activate_portal(self, code, kind='guardian', identifier='0912345678', password='Nile-river-2026'):
        client = APIClient()
        res = client.post('/api/portal/activate/', {
            'school': self.school.slug, 'kind': kind, 'identifier': identifier, 'code': code,
            'password': password}, format='json')
        return client, res


class PortalTests(PortalFixture):
    """Parent and student portal: codes, activation, sign-in, isolation and fees."""

    def test_arabic_digits_in_phone_and_code(self):
        """A parent typing ٠٩١٢… and the code in Arabic digits still activates and signs in."""
        code = self.issue(self.s1)
        arabic_code = code.translate(str.maketrans('0123456789', '٠١٢٣٤٥٦٧٨٩'))
        client, res = self.activate_portal(arabic_code, identifier='٠٩١٢٣٤٥٦٧٨')
        self.assertEqual(res.status_code, 200, res.data)
        login = APIClient().post('/api/portal/login/', {'school': self.school.slug, 'kind': 'guardian',
                                                         'identifier': '٠٩١٢٣٤٥٦٧٨', 'password': 'Nile-river-2026'},
                                 format='json')
        self.assertEqual(login.status_code, 200, login.data)

    def test_code_needs_portal_in_plan_and_office_role(self):
        self.sub.portal_addon = False
        self.sub.save()
        res = self.client.post(f'/api/students/{self.s1.pk}/portal/', {'kind': 'guardian', 'action': 'code'},
                               format='json')
        self.assertEqual(res.status_code, 400)
        self.sub.portal_addon = True
        self.sub.save()
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(finance.post(f'/api/students/{self.s1.pk}/portal/', {'kind': 'guardian', 'action': 'code'},
                                      format='json').status_code, 403)
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        code = self.issue(self.s1, client=registrar)
        self.assertRegex(code, r'^\d{6}$')
        from school.models import PortalAccount
        self.assertNotIn(code, PortalAccount.objects.get().code_hash)  # only a hash is stored

    def test_guardian_activates_and_sees_only_own_children(self):
        code = self.issue(self.s1)
        _, bad = self.activate_portal('000000' if code != '000000' else '111111')
        self.assertEqual(bad.status_code, 400)
        client, res = self.activate_portal(code)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.cookies['portal_access']['path'], '/api/portal/')
        self.assertNotIn('access_token', res.cookies)
        self.assertEqual(sorted(s['student_code'] for s in res.data['students']), ['P1', 'P2'])
        first = next(s for s in res.data['students'] if s['student_code'] == 'P1')
        self.assertEqual(first['enrollment']['remaining'], '350000.00')
        self.assertEqual(first['enrollment']['overdue'], '50000.00')  # installment 2 is past due, half paid

        # The code works once.
        _, again = self.activate_portal(code)
        self.assertEqual(again.status_code, 400)

        fees = client.get(f'/api/portal/students/{self.s1.pk}/fees/')
        self.assertEqual(fees.status_code, 200)
        self.assertEqual(fees.data['enrollment']['totals']['total_paid'], '150000.00')
        self.assertEqual(len(fees.data['enrollment']['charges']), 5)
        receipt_id = fees.data['enrollment']['receipts'][0]['id']
        self.assertEqual(first['enrollment']['latest_receipt_id'], receipt_id)
        sibling = next(s for s in res.data['students'] if s['student_code'] == 'P2')
        self.assertIsNone(sibling['enrollment']['latest_receipt_id'])
        self.assertEqual(fees.data['enrollment']['receipts'][0]['number'], 1)
        receipt = client.get(f'/api/portal/receipts/{receipt_id}/')
        self.assertEqual(receipt.status_code, 200)
        self.assertEqual(receipt.data['number'], 1)
        self.assertNotIn('receipt_number', receipt.data)
        self.assertNotIn('received_by', receipt.data)

        # Another family's student and receipt are out of reach.
        self.assertEqual(client.get(f'/api/portal/students/{self.s3.pk}/fees/').status_code, 400)
        other_receipt = Receipt.objects.get(student=self.s3)
        self.assertEqual(client.get(f'/api/portal/receipts/{other_receipt.pk}/').status_code, 404)

    def test_next_instalment_shown_to_the_parent(self):
        client, _ = self.activate_portal(self.issue(self.s1))
        me = client.get('/api/portal/me/').data
        first = next(s for s in me['students'] if s['id'] == self.s1.pk)
        nxt = first['enrollment']['next_due']
        self.assertIsNotNone(nxt)
        self.assertGreater(Decimal(nxt['amount']), 0)

    def test_latest_receipt_ignores_voided_payments(self):
        guardian, _ = self.activate_portal(self.issue(self.s1))
        original = Receipt.objects.get(student=self.s1)
        latest = self.pay(self.e1, 50000).data

        def receipt_id():
            students = guardian.get('/api/portal/me/').data['students']
            first = next(s for s in students if s['id'] == self.s1.pk)
            return first['enrollment']['latest_receipt_id']

        self.assertEqual(receipt_id(), latest['receipt']['id'])
        self.client.post(f"/api/payments/{latest['payment']['id']}/void/", {'reason': 'خطأ'}, format='json')
        self.assertEqual(receipt_id(), original.pk)

    def test_portal_session_never_opens_the_dashboard(self):
        client, _ = self.activate_portal(self.issue(self.s1))
        self.assertEqual(client.get('/api/students/').status_code, 401)
        self.assertEqual(client.get('/api/auth/me/').status_code, 401)
        # Even a portal token placed in the staff cookie is refused.
        client.cookies['access_token'] = client.cookies['portal_access'].value
        self.assertEqual(client.get('/api/students/').status_code, 401)
        # And a staff session does not open the portal.
        self.assertIn(self.client.get('/api/portal/me/').status_code, (401, 403))
        staff = APIClient()
        staff.post('/api/auth/login/', {'username': 'admin', 'password': 'pw-for-tests'}, format='json')
        staff.cookies['portal_access'] = staff.cookies['access_token'].value
        self.assertIn(staff.get('/api/portal/me/').status_code, (401, 403))

    def test_login_lockout_and_sign_out_everywhere(self):
        self.activate_portal(self.issue(self.s1))
        login = {'school': self.school.slug, 'kind': 'guardian', 'identifier': '249912345678',
                 'password': 'wrong-password'}
        for _ in range(5):
            self.assertEqual(APIClient().post('/api/portal/login/', login, format='json').status_code, 401)
        login['password'] = 'Nile-river-2026'
        self.assertEqual(APIClient().post('/api/portal/login/', login, format='json').status_code, 401)  # locked
        from school.models import PortalAccount
        PortalAccount.objects.update(locked_until=None)
        client = APIClient()
        self.assertEqual(client.post('/api/portal/login/', login, format='json').status_code, 200)
        other = APIClient()
        other.post('/api/portal/login/', login, format='json')
        self.assertEqual(other.get('/api/portal/me/').status_code, 200)
        self.assertEqual(client.post('/api/portal/logout-all/').status_code, 200)
        self.assertEqual(other.get('/api/portal/me/').status_code, 401)
        # Unknown phones get the same answer as wrong passwords.
        login['identifier'] = '0911111111'
        res = APIClient().post('/api/portal/login/', login, format='json')
        self.assertEqual(res.status_code, 401)

    def test_student_account_sees_only_itself_and_school_can_disable(self):
        client, res = self.activate_portal(self.issue(self.s2, kind='student'), kind='student', identifier='p2')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual([s['student_code'] for s in res.data['students']], ['P2'])
        self.assertEqual(client.get(f'/api/portal/students/{self.s1.pk}/fees/').status_code, 400)
        res = self.client.post(f'/api/students/{self.s2.pk}/portal/', {'kind': 'student', 'action': 'disable'},
                               format='json')
        self.assertFalse(res.data['student']['is_active'])
        self.assertEqual(client.get('/api/portal/me/').status_code, 401)
        # A new code does not switch a stopped account back on; «إعادة تفعيل» does.
        res = self.client.post(f'/api/students/{self.s2.pk}/portal/', {'kind': 'student', 'action': 'code'}, format='json')
        self.assertEqual(res.status_code, 400)
        from school.models import PortalAccount
        self.assertFalse(PortalAccount.objects.get(student=self.s2).is_active)

    def test_other_school_with_same_phone_stays_apart(self):
        other = School.objects.create(name='أخرى', slug='other')
        Student.objects.create(school=other, student_code='X1', name='Other child', parent_name='p',
                               parent_phone='0912345678')
        client, res = self.activate_portal(self.issue(self.s1))
        self.assertEqual(sorted(s['student_code'] for s in res.data['students']), ['P1', 'P2'])

    def test_portal_stays_readable_after_expiry_and_closes_without_plan(self):
        client, _ = self.activate_portal(self.issue(self.s1))
        self.sub.period_end = datetime.date.today() - datetime.timedelta(days=60)
        self.sub.save()
        res = client.get('/api/portal/me/')
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['read_only'])
        self.sub.portal_addon = False
        self.sub.save()
        self.assertEqual(client.get('/api/portal/me/').status_code, 403)
        self.assertFalse(APIClient().get(f'/api/portal/schools/{self.school.slug}/').data['enabled'])


class SchoolSetupTests(TestCase):
    """The new owner's guide, in a school as the operator creates it."""

    def setUp(self):
        self.school = self.new_school('setup-a')
        self.owner = self.sign_in('setup-owner', self.school)

    def new_school(self, slug):
        from school.seed import seed_school
        school = School.objects.create(name=f'مدرسة {slug}', slug=slug)
        seed_school(school, ['primary'])
        subscriptions.start_trial(school)
        return school

    def sign_in(self, username, school, role=StaffProfile.ROLE_ADMIN):
        user = User.objects.create_user(username, password='x')
        StaffProfile.objects.create(user=user, role=role, school=school)
        client = APIClient()
        client.force_authenticate(user)
        return client

    def guide(self, client=None):
        res = (client or self.owner).get('/api/setup/')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def done(self, client=None):
        return [s['key'] for s in self.guide(client)['steps'] if s['done']]

    def mark(self, **data):
        return self.owner.post('/api/setup/', data, format='json')

    def plan(self, grade, year):
        res = self.owner.post('/api/fee-plans/', {'academic_year': year, 'grade_level': grade, 'items': [
            {'kind': 'tuition', 'description': 'القسط الأول', 'installment_number': 1, 'amount': 100000}]}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['id']

    def add_student(self, code, grade):
        res = self.owner.post('/api/students/', {'student_code': code, 'name': f'طالب {code}', 'parent_name': 'ولي أمر',
                                                 'parent_phone': '0912345678', 'grade_level': grade}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['id']

    def test_a_new_school_starts_with_nothing_done_and_ticks_what_its_data_shows(self):
        guide = self.guide()
        self.assertEqual([s['key'] for s in guide['steps']], ['year', 'grades', 'fees', 'students', 'staff', 'payment'])
        self.assertEqual((self.done(), guide['hidden'], guide['grades'], len(guide['without_plan'])), ([], False, 6, 6))

        year = self.owner.get('/api/academic-years/').data[0]
        res = self.owner.patch(f"/api/academic-years/{year['id']}/", {
            'start_date': f"{year['start_date'][:4]}-10-18"}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.done(), ['year'])

        grades = [g['id'] for g in self.owner.get('/api/grade-levels/?active=1').data if g['is_active']]
        for grade in grades[:-1]:
            self.plan(grade, year['id'])
        self.assertEqual((self.done(), len(self.guide()['without_plan'])), (['year'], 1))
        self.plan(grades[-1], year['id'])
        self.assertEqual(self.done(), ['year', 'fees'])

        self.add_student('N1', grades[0])
        self.sign_in('setup-cashier', self.school, StaffProfile.ROLE_FINANCE)
        self.assertEqual(self.done(), ['year', 'fees', 'students', 'staff'])
        enrollment = Enrollment._base_manager.get(student__school=self.school)
        res = self.owner.post('/api/payments/', {'enrollment_id': enrollment.pk, 'amount': 50000}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.done(), ['year', 'fees', 'students', 'staff', 'payment'])

    def test_marks_are_kept_and_can_be_taken_back(self):
        self.assertEqual(self.mark(step='grades').status_code, 200)
        self.mark(step='staff')
        self.assertEqual(self.done(), ['grades', 'staff'])
        self.assertTrue(all(s['marked'] for s in self.guide()['steps'] if s['done']))
        self.mark(step='staff', done=False)
        self.assertEqual(self.done(), ['grades'])
        self.assertTrue(self.mark(hidden=True).data['hidden'])
        self.assertEqual(self.done(), ['grades'])  # hiding keeps the marks
        self.assertFalse(self.mark(hidden=False).data['hidden'])
        for wrong in ({}, {'step': 'other'}, {'step': 'staff', 'done': 'maybe'}):
            self.assertEqual(self.mark(**wrong).status_code, 400, wrong)

    def test_students_enrolled_before_their_plan_are_counted(self):
        year = self.owner.get('/api/academic-years/').data[0]['id']
        grade = next(g['id'] for g in self.owner.get('/api/grade-levels/').data if g['is_active'])
        self.add_student('N1', grade)
        self.assertEqual(self.guide()['unbilled'], 0)  # its grade has no plan yet: the step itself says so
        for g in self.owner.get('/api/grade-levels/').data:
            if g['is_active'] and g['id'] != grade:
                self.plan(g['id'], year)
        plan = self.plan(grade, year)
        self.assertEqual(self.guide()['unbilled'], 1)
        self.assertNotIn('fees', self.done())  # every grade has a plan, but this student owes nothing yet
        self.owner.post(f'/api/fee-plans/{plan}/apply/')
        self.assertEqual(self.guide()['unbilled'], 0)
        self.assertIn('fees', self.done())

    def test_each_school_has_its_own_and_only_its_owner_sees_it(self):
        other = self.sign_in('setup-other', self.new_school('setup-b'))
        self.mark(step='grades')
        grade = next(g['id'] for g in self.owner.get('/api/grade-levels/').data if g['is_active'])
        self.add_student('N1', grade)
        self.assertEqual((self.done(other), self.guide(other)['students']), ([], 0))
        for role in (StaffProfile.ROLE_REGISTRAR, StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_TEACHER,
                     StaffProfile.ROLE_STAGE_MANAGER):
            client = self.sign_in(f'setup-{role}', self.school, role)
            self.assertEqual(client.get('/api/setup/').status_code, 403, role)
            self.assertEqual(client.post('/api/setup/', {'hidden': True}, format='json').status_code, 403, role)


class SecondGuardianTests(PortalFixture):
    """A second person to call for a student, who may have a portal account of their own."""

    MOTHER = {'parent2_name': 'فاطمة علي (الأم)', 'parent2_phone': '٠٩٢٣ ٤٥٦ ٧٨٩'}
    PHONE = '0923456789'

    def edit(self, student, client=None, **data):
        return (client or self.client).patch(f'/api/students/{student.pk}/', data, format='json')

    def add_mother(self, student=None):
        res = self.edit(student or self.s1, **self.MOTHER)
        self.assertEqual(res.status_code, 200, res.data)

    def mother(self, student=None):
        """The mother signed in to the portal with a code issued from this student's page."""
        client, res = self.activate_portal(self.issue(student or self.s1, 'second'), identifier=self.PHONE)
        self.assertEqual(res.status_code, 200, res.data)
        return client, res.data

    def test_saved_found_by_phone_or_name_and_logged(self):
        self.add_mother()
        detail = self.client.get(f'/api/students/{self.s1.pk}/').data
        self.assertEqual((detail['parent2_name'], detail['parent2_phone']), (self.MOTHER['parent2_name'], '0923 456 789'))
        for words in (self.PHONE, 'فاطمه'):
            rows = self.client.get('/api/students/', {'search': words}).data
            rows = rows['results'] if isinstance(rows, dict) else rows
            self.assertEqual([r['student_code'] for r in rows], ['P1'], words)
        fields = {i['field'] for i in ChangeLog.objects.filter(student=self.s1, action='edit').get().items}
        self.assertEqual(fields, {'parent2_name', 'parent2_phone'})
        # Taking them off again is one edit.
        self.assertEqual(self.edit(self.s1, parent2_name='', parent2_phone='').status_code, 200)

    def test_name_and_phone_go_together_and_the_number_is_another_one(self):
        for data, field in (({'parent2_name': 'فاطمة'}, 'parent2_phone'),
                            ({'parent2_phone': self.PHONE}, 'parent2_name'),
                            ({'parent2_name': 'فاطمة', 'parent2_phone': '0923'}, 'parent2_phone'),
                            ({'parent2_name': 'فاطمة', 'parent2_phone': '+249912345678'}, 'parent2_phone')):
            res = self.edit(self.s1, **data)
            self.assertEqual(res.status_code, 400, data)
            self.assertIn(field, res.data)
        self.add_mother()
        # Changing only the first number to the second's is refused too.
        self.assertEqual(self.edit(self.s1, parent_phone=self.PHONE).status_code, 400)

    def test_own_account_sees_only_the_children_it_is_written_for(self):
        self.add_mother()
        father, _ = self.activate_portal(self.issue(self.s1))
        mother, me = self.mother()
        self.assertEqual(me['name'], self.MOTHER['parent2_name'])
        self.assertEqual([s['student_code'] for s in me['students']], ['P1'])  # P2 has the same father, not her number
        self.assertEqual(mother.get(f'/api/portal/students/{self.s1.pk}/fees/').status_code, 200)
        self.assertEqual(mother.get(f'/api/portal/students/{self.s2.pk}/fees/').status_code, 400)
        self.assertEqual([s['student_code'] for s in father.get('/api/portal/me/').data['students']], ['P1', 'P2'])
        # Stopping hers leaves his alone.
        res = self.client.post(f'/api/students/{self.s1.pk}/portal/', {'kind': 'second', 'action': 'disable'}, format='json')
        self.assertEqual((res.data['second']['is_active'], res.data['guardian']['is_active']), (False, True))
        self.assertEqual(res.data['events'][0]['kind'], 'second')
        self.assertIn(mother.get('/api/portal/me/').status_code, (401, 403))
        self.assertEqual(father.get('/api/portal/me/').status_code, 200)

    def test_taking_the_number_off_ends_what_the_account_sees(self):
        self.add_mother()
        mother, _ = self.mother()
        self.edit(self.s1, parent2_name='', parent2_phone='')
        self.assertEqual(mother.get('/api/portal/me/').data['students'], [])
        self.assertEqual(mother.get(f'/api/portal/students/{self.s1.pk}/fees/').status_code, 400)

    def test_no_code_without_a_second_number(self):
        res = self.client.post(f'/api/students/{self.s1.pk}/portal/', {'kind': 'second', 'action': 'code'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIsNone(self.client.get(f'/api/students/{self.s1.pk}/portal/').data['second'])

    def test_one_account_when_first_for_one_child_and_second_for_another(self):
        self.add_mother()
        self.edit(self.s3, parent_name='فاطمة علي', parent_phone=self.PHONE)
        _, me = self.mother()
        self.assertEqual([s['student_code'] for s in me['students']], ['P1', 'P3'])
        status = self.client.get(f'/api/students/{self.s3.pk}/portal/').data
        self.assertTrue(status['guardian']['activated'])

    def test_stays_within_the_school(self):
        """The same number in another school opens nothing there, nor here."""
        self.add_mother()
        mother, _ = self.mother()
        other = School.objects.create(name='مدرسة أخرى', slug='other-second')
        stranger = Student._base_manager.create(
            school=other, student_code='X1', name='طالب آخر', parent_name='أب', parent_phone='0900000001', **self.MOTHER)
        self.assertEqual([s['student_code'] for s in mother.get('/api/portal/me/').data['students']], ['P1'])
        self.assertEqual(mother.get(f'/api/portal/students/{stranger.pk}/fees/').status_code, 400)
        self.assertEqual(self.client.get(f'/api/students/{stranger.pk}/portal/').status_code, 404)

    def test_staff_of_one_stage_can_issue_a_code(self):
        """The account is found by her number inside a stage as well, so a second code does not make a second account."""
        self.add_mother()
        user, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        user.staff_profile.stages.set([self.g6.school_stage])
        for _ in range(2):
            self.issue(self.s1, 'second', client=registrar)
        self.assertEqual(PortalAccount.objects.filter(kind='guardian').count(), 1)

    def test_staff_see_who_wrote(self):
        self.add_mother()
        mother, _ = self.mother()
        res = mother.post('/api/portal/conversations/', {
            'student': self.s1.pk, 'topic': 'general', 'subject': 'سؤال', 'body': 'متى الاجتماع؟'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        pk = Conversation.objects.get().pk
        card = self.client.get(f'/api/family-messages/{pk}/').data['student_card']
        self.assertEqual((card['parent_name'], card['parent_phone']), (self.MOTHER['parent2_name'], '0923 456 789'))
        father, _ = self.activate_portal(self.issue(self.s1))
        self.assertEqual(father.get('/api/portal/conversations/').data['conversations'], [])

    def test_announcement_reaches_a_family_through_either(self):
        self.add_mother()
        reach = lambda: self.client.post('/api/announcements/reach/', {'whole_school': True}, format='json').data
        self.assertEqual((reach()['families'], reach()['with_portal']), (2, 0))
        self.mother()
        self.assertEqual((reach()['families'], reach()['with_portal']), (2, 1))
        self.activate_portal(self.issue(self.s1))
        self.assertEqual(reach()['with_portal'], 1)  # still one family

    def test_in_the_arrears_once_per_family(self):
        self.add_mother(self.s2)
        families = self.client.get('/api/reports/arrears/').data['families']
        family = next(f for f in families if len(f['students']) == 2)
        self.assertEqual((family['parent2_name'], family['parent2_phone']), (self.MOTHER['parent2_name'], '0923 456 789'))
        other = next(f for f in families if len(f['students']) == 1)
        self.assertEqual(other['parent2_phone'], '')


class PortalResultsTests(ExamFixture):
    """Portal phase 2: published results, the rank choice and hiding fees from students."""

    def setUp(self):
        super().setUp()
        from django.core.cache import cache
        cache.clear()
        sub = subscriptions.get_subscription(self.school) or subscriptions.start_trial(self.school)
        sub.plan = Plan.objects.get(name='المتقدمة')
        sub.complimentary = False
        sub.period_end = datetime.date.today() + datetime.timedelta(days=30)
        sub.save()
        Student.objects.filter(pk=self.sci.pk).update(parent_phone='0912345678')
        Student.objects.filter(pk=self.lit.pk).update(parent_phone='0999999999')

    def sign_in(self, kind='guardian', identifier='0912345678', student=None):
        res = self.client.post(f'/api/students/{(student or self.sci).pk}/portal/',
                               {'kind': kind, 'action': 'code'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        client = APIClient()
        res = client.post('/api/portal/activate/', {
            'school': self.school.slug, 'kind': kind, 'identifier': identifier,
            'code': res.data['code'], 'password': 'Nile-river-2026'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        return client

    def test_results_show_published_exams_only_and_rank_is_optional(self):
        exam, ar, ma, ph = self.exam()
        self.fill(exam, ar, ma, ph)
        parent = self.sign_in()
        url = f'/api/portal/students/{self.sci.pk}/results/?year={self.y1.pk}'
        res = parent.get(url)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['exams'], [])  # entered but not published
        for action in ('submit', 'approve', 'publish'):
            self.client.post(f'/api/exams/{exam.pk}/transition/', {'action': action}, format='json')
        result = parent.get(url).data['exams'][0]
        self.assertEqual(result['percentage'], '80.00')
        self.assertNotIn('rank', result)  # hidden unless the school chooses to show it
        self.assertNotIn('section_rank', result)
        self.assertEqual(self.client.patch('/api/portal-settings/', {'portal_show_rank': True},
                                           format='json').status_code, 200)
        self.assertEqual(parent.get(url).data['exams'][0]['rank'], 1)
        # Another family's child is refused.
        self.assertEqual(parent.get(f'/api/portal/students/{self.lit.pk}/results/').status_code, 400)

    def test_school_can_hide_fees_from_student_accounts(self):
        student = self.sign_in('student', 'SCI')
        parent = self.sign_in()
        self.assertTrue(student.get('/api/portal/me/').data['can_see_fees'])
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        self.assertEqual(registrar.patch('/api/portal-settings/', {'portal_student_fees': False},
                                         format='json').status_code, 403)  # admin only
        self.assertEqual(registrar.get('/api/portal-settings/').status_code, 200)
        self.client.patch('/api/portal-settings/', {'portal_student_fees': False}, format='json')
        me = student.get('/api/portal/me/').data
        self.assertFalse(me['can_see_fees'])
        self.assertNotIn('remaining', me['students'][0]['enrollment'])
        self.assertNotIn('latest_receipt_id', me['students'][0]['enrollment'])
        self.assertEqual(student.get(f'/api/portal/students/{self.sci.pk}/fees/').status_code, 403)
        self.assertEqual(student.get(f'/api/portal/students/{self.sci.pk}/results/').status_code, 200)
        self.assertEqual(parent.get(f'/api/portal/students/{self.sci.pk}/fees/').status_code, 200)


@override_settings(PRIVATE_MEDIA_ROOT=Path(tempfile.mkdtemp(prefix='msg-test-')))
class FamilyMessageTests(PortalFixture):
    """Portal phase 3: conversations routed by topic, attachments, limits."""

    def start(self, client, student=None, topic='fees', **extra):
        data = {'student': (student or self.s1).pk, 'topic': topic, 'subject': 'استفسار', 'body': 'السلام عليكم', **extra}
        return client.post('/api/portal/conversations/', data, format='multipart' if 'attachment' in extra else 'json')

    def test_a_family_that_loses_a_student_loses_its_conversations(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        conv = self.start(parent, student=self.s2).data['id']
        self.client.post(f'/api/family-messages/{conv}/reply/', {'body': 'رد'}, format='json')
        self.assertEqual(len(parent.get('/api/portal/conversations/').data['conversations']), 1)
        # The school moves P2 to another guardian's phone.
        Student.objects.filter(pk=self.s2.pk).update(parent_phone='0988888888')
        self.assertEqual(parent.get('/api/portal/conversations/').data['conversations'], [])
        self.assertEqual(parent.get('/api/portal/conversations/').data['unread'], 0)
        self.assertEqual(parent.get(f'/api/portal/conversations/{conv}/').status_code, 404)
        self.assertEqual(parent.post(f'/api/portal/conversations/{conv}/reply/', {'body': 'x'},
                                     format='json').status_code, 404)
        # The school still has it.
        self.assertEqual(self.client.get(f'/api/family-messages/{conv}/').status_code, 200)

    def test_topic_routes_to_the_right_office_and_reply_reaches_the_family(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        res = self.start(parent)
        self.assertEqual(res.status_code, 201, res.data)
        conv = res.data['id']
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        _, academic = self.make_user(StaffProfile.ROLE_ACADEMIC)
        self.assertEqual(finance.get('/api/family-messages/summary/').data['unread'], 1)
        self.assertEqual(academic.get('/api/family-messages/').data['conversations'], [])
        self.assertEqual(academic.get(f'/api/family-messages/{conv}/').status_code, 404)
        self.assertEqual(len(self.client.get('/api/family-messages/').data['conversations']), 1)  # admin sees all

        res = finance.post(f'/api/family-messages/{conv}/reply/', {'body': 'تم استلام دفعتكم'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(parent.get('/api/portal/me/').data['unread_messages'], 1)
        detail = parent.get(f'/api/portal/conversations/{conv}/').data
        self.assertEqual(detail['status'], 'answered')
        self.assertEqual(detail['messages'][1]['sender'], 'المحاسبة')
        self.assertNotIn('staff_name', detail['messages'][1])  # staff names stay inside the school
        self.assertEqual(parent.get('/api/portal/me/').data['unread_messages'], 0)

        # Reassigning moves it to the academic office.
        finance.post(f'/api/family-messages/{conv}/reassign/', {'topic': 'results'}, format='json')
        self.assertEqual(finance.get(f'/api/family-messages/{conv}/').status_code, 404)
        self.assertEqual(academic.get(f'/api/family-messages/{conv}/').status_code, 200)
        # Closed: the family can no longer reply there.
        self.client.post(f'/api/family-messages/{conv}/close/')
        self.assertEqual(parent.post(f'/api/portal/conversations/{conv}/reply/', {'body': 'شكراً'},
                                     format='json').status_code, 400)

    def test_family_sees_only_own_conversations_and_children(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        other, _ = self.activate_portal(self.issue(self.s3), identifier='0999999999')
        conv = self.start(parent).data['id']
        self.assertEqual(self.start(parent, student=self.s3).status_code, 400)  # not their child
        self.assertEqual(other.get(f'/api/portal/conversations/{conv}/').status_code, 404)
        self.assertEqual(other.get('/api/portal/conversations/').data['conversations'], [])
        # Staff sessions cannot read the portal side, nor portal sessions the staff side.
        self.assertEqual(parent.get('/api/family-messages/').status_code, 401)

    def test_attachments_are_checked_and_private(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        fake = SimpleUploadedFile('receipt.pdf', b'not a pdf', content_type='application/pdf')
        self.assertEqual(self.start(parent, attachment=fake).status_code, 400)
        pdf = SimpleUploadedFile('receipt.pdf', b'%PDF-1.4 test', content_type='application/pdf')
        conv = self.start(parent, attachment=pdf).data['id']
        msg = parent.get(f'/api/portal/conversations/{conv}/').data['messages'][0]
        self.assertTrue(msg['attachment']['url'].startswith('/api/portal/attachments/'))
        res = parent.get(msg['attachment']['url'])
        self.assertEqual(res.status_code, 200)
        self.assertEqual(b''.join(res.streaming_content), b'%PDF-1.4 test')
        other, _ = self.activate_portal(self.issue(self.s3), identifier='0999999999')
        self.assertEqual(other.get(msg['attachment']['url']).status_code, 404)
        staff_msg = self.client.get(f'/api/family-messages/{conv}/').data['messages'][0]
        self.assertEqual(self.client.get(staff_msg['attachment']['url']).status_code, 200)
        _, academic = self.make_user(StaffProfile.ROLE_ACADEMIC)
        self.assertEqual(academic.get(staff_msg['attachment']['url']).status_code, 404)

    def test_daily_limit_pause_and_read_only(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        for _ in range(5):
            self.assertEqual(self.start(parent).status_code, 201)
        self.assertEqual(self.start(parent).status_code, 400)
        self.client.patch('/api/portal-settings/', {'portal_messages': False,
                                                    'portal_messages_notice': 'الرسائل متوقفة في العطلة'}, format='json')
        res = self.start(parent)
        self.assertEqual(res.status_code, 403)
        self.assertIn('العطلة', str(res.data))
        self.assertEqual(parent.get('/api/portal/conversations/').data['notice'], 'الرسائل متوقفة في العطلة')

    def test_new_conversation_emails_the_office_when_chosen(self):
        from django.core import mail
        head, _ = self.make_user(StaffProfile.ROLE_ADMIN, 'head')
        User.objects.filter(pk=head.pk).update(email='head@example.com')
        parent, _ = self.activate_portal(self.issue(self.s1))
        with self.captureOnCommitCallbacks(execute=True):
            self.start(parent)
        self.assertEqual(len(mail.outbox), 0)
        self.client.patch('/api/portal-settings/', {'portal_notify_email': True}, format='json')
        with self.captureOnCommitCallbacks(execute=True):
            self.start(parent)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(sorted(mail.outbox[0].to), ['a@example.com', 'head@example.com'])  # every admin

    def test_canned_replies_written_by_admin(self):
        res = self.client.post('/api/canned-replies/', {'title': 'استلام', 'body': 'تم استلام دفعتكم'}, format='json')
        self.assertEqual(res.status_code, 201)
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(len(finance.get('/api/canned-replies/').data), 1)
        self.assertEqual(finance.post('/api/canned-replies/', {'title': 'x', 'body': 'y'}, format='json').status_code, 403)


class PortalPushTests(PortalFixture):
    """Phase 4: notifications when the school answers, and the installable portal."""

    SUB = {'endpoint': 'https://fcm.googleapis.com/fcm/send/abc123',
           'keys': {'p256dh': 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
                    'auth': 'tBHItJI5svbpez7KI4CCXg'}}

    def test_subscribe_only_to_real_push_services(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        key = parent.get('/api/portal/push/').data['key']
        self.assertEqual(len(key), 87)  # an uncompressed P-256 point
        bad = {**self.SUB, 'endpoint': 'https://169.254.169.254/latest'}
        self.assertEqual(parent.post('/api/portal/push/', bad, format='json').status_code, 400)
        self.assertEqual(parent.post('/api/portal/push/', self.SUB, format='json').status_code, 201)
        self.assertTrue(parent.get('/api/portal/push/', {'endpoint': self.SUB['endpoint']}).data['subscribed'])
        # Signing out everywhere drops the device's notifications too.
        parent.post('/api/portal/logout-all/')
        from school.models import PushSubscription
        self.assertEqual(PushSubscription.objects.count(), 0)

    def test_school_reply_sends_a_notification(self):
        from unittest import mock
        parent, _ = self.activate_portal(self.issue(self.s1))
        parent.post('/api/portal/push/', self.SUB, format='json')
        conv = parent.post('/api/portal/conversations/', {'student': self.s1.pk, 'topic': 'fees',
                                                          'subject': 'استفسار', 'body': 'نص'}, format='json').data['id']
        with mock.patch('pywebpush.webpush') as send, self.captureOnCommitCallbacks(execute=True):
            self.client.post(f'/api/family-messages/{conv}/reply/', {'body': 'تم'}, format='json')
        self.assertEqual(send.call_count, 1)
        payload = send.call_args.args[1]
        self.assertIn(f'/portal/{self.school.slug}/messages/{conv}', payload)
        self.assertIn('إدارة المدرسة', payload)

    def test_gone_subscriptions_are_forgotten(self):
        from unittest import mock
        from pywebpush import WebPushException
        from school import push
        from school.models import PortalAccount, PushSubscription
        parent, _ = self.activate_portal(self.issue(self.s1))
        parent.post('/api/portal/push/', self.SUB, format='json')
        gone = WebPushException('gone', response=mock.Mock(status_code=410))
        with mock.patch('pywebpush.webpush', side_effect=gone):
            push.notify(PortalAccount.objects.get(), 'x', 'y', '/portal')
        self.assertEqual(PushSubscription.objects.count(), 0)

    def test_manifest_and_service_worker(self):
        res = APIClient().get(f'/api/portal/schools/{self.school.slug}/manifest.webmanifest')
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data['start_url'], f'/portal/{self.school.slug}/home')
        self.assertEqual(data['display'], 'standalone')
        sw = APIClient().get('/portal-sw.js')
        self.assertEqual(sw['Content-Type'], 'application/javascript; charset=utf-8')
        self.assertIn(b"addEventListener('push'", sw.content)


class OperatorTrustTests(Fixture):
    """Failed sign-in limits, and the operator's two-step sign-in."""

    def setUp(self):
        super().setUp()
        from school import login_guard
        self.guard = login_guard

    def code_at(self, two_factor, offset_steps=0):
        import time
        return self.guard._code(two_factor.secret, int(time.time() // 30) + offset_steps)

    def test_failed_sign_ins_are_limited(self):
        url = '/api/auth/login/'
        client = APIClient()
        for _ in range(5):
            self.assertEqual(client.post(url, {'username': 'admin', 'password': 'wrong'}, format='json').status_code, 401)
        res = client.post(url, {'username': 'admin', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 429)
        self.assertIn('انتظر', res.data['error'])
        # Another address is not blocked for this account.
        other = APIClient(REMOTE_ADDR='10.0.0.9')
        self.assertEqual(other.post(url, {'username': 'admin', 'password': 'pw-for-tests'}, format='json').status_code, 200)

    def test_operator_needs_two_step_sign_in(self):
        from school.models import TwoFactor
        res = APIClient().post('/api/auth/login/', {'username': 'platform-op', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['user']['security'], {'two_factor': False, 'mfa': False})
        client = APIClient()
        client.cookies = res.cookies
        self.assertEqual(client.get('/api/platform/analytics/').status_code, 403)
        self.assertEqual(client.get('/api/schools/').status_code, 403)

        setup = client.post('/api/auth/two-factor/setup/').data
        self.assertTrue(setup['uri'].startswith('otpauth://totp/'))
        two_factor = TwoFactor.objects.get(user=self.operator_user)
        self.assertEqual(client.post('/api/auth/two-factor/enable/', {'code': '000000'}, format='json').status_code, 400)
        res = client.post('/api/auth/two-factor/enable/', {'code': self.code_at(two_factor)}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['user']['security'], {'two_factor': True, 'mfa': True})
        client.cookies = res.cookies
        self.assertEqual(client.get('/api/platform/analytics/').status_code, 200)
        self.assertEqual(client.post('/api/auth/refresh/').status_code, 200)  # the claim survives a refresh
        self.assertEqual(client.get('/api/schools/').status_code, 200)
        self.assertEqual(client.get('/api/students/').status_code, 403)  # still never a school's data
        self.assertEqual(client.post('/api/auth/two-factor/setup/').status_code, 400)

        # Signing in now takes the app code too, each code once.
        fresh = APIClient()
        first = fresh.post('/api/auth/login/', {'username': 'platform-op', 'password': 'pw-for-tests'}, format='json').data
        self.assertTrue(first['otp_required'])
        self.assertNotIn('access_token', fresh.cookies)
        # The step used to enable, not "now": the clock may have moved to the next 30 s step meanwhile.
        two_factor.refresh_from_db()
        used = self.guard._code(two_factor.secret, two_factor.last_step)
        bad = fresh.post('/api/auth/login/otp/', {'ticket': first['ticket'], 'code': used}, format='json')
        self.assertEqual(bad.status_code, 401)  # already used
        following = self.guard._code(two_factor.secret, two_factor.last_step + 1)
        res = fresh.post('/api/auth/login/otp/', {'ticket': first['ticket'], 'code': following}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['user']['security']['mfa'])
        self.assertEqual(fresh.post('/api/auth/login/otp/', {'ticket': 'forged', 'code': '123456'}, format='json').status_code, 401)

    def test_school_staff_never_need_two_step(self):
        res = APIClient().post('/api/auth/login/', {'username': 'admin', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertIsNone(res.data['user']['security'])


class AdminResetLinkTests(Fixture):
    """The platform helps a locked-out school admin without seeing the school's data."""

    def test_reset_link_only_by_email_and_the_school_is_told(self):
        from django.core import mail
        url = f'/api/schools/{self.school.pk}/admins/'
        admins = self.platform.get(url).data
        self.assertEqual([a['username'] for a in admins], ['admin'])
        self.assertTrue(admins[0]['has_email'])
        self.assertEqual(self.client.get(url).status_code, 403)  # not for school staff

        # With an email: the link goes there; the operator never sees it.
        res = self.platform.post(f'{url}{self.admin.pk}/reset-link/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['sent_by_email'])
        self.assertNotIn('link', res.data)
        self.assertEqual(mail.outbox[-1].to, ['a@example.com'])
        self.assertIn('/reset-password?uid=', mail.outbox[-1].body)

        # Without one: refused. The link is never handed to the operator,
        # who could otherwise set the owner's password and enter the school.
        User.objects.filter(pk=self.admin.pk).update(email='')
        sent = len(mail.outbox)
        res = self.platform.post(f'{url}{self.admin.pk}/reset-link/')
        self.assertEqual(res.status_code, 400)
        self.assertNotIn('link', res.data)
        self.assertEqual(len(mail.outbox), sent)

        # The school's admins see that it happened; other staff don't.
        me = self.client.get('/api/auth/me/').data
        self.assertEqual([n['account'] for n in me['platform_notices']], ['admin'])
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(finance.get('/api/auth/me/').data['platform_notices'], [])

        # Only the school's own active admins.
        teacher, _ = self.make_user(StaffProfile.ROLE_TEACHER, 'teach')
        self.assertEqual(self.platform.post(f'{url}{teacher.pk}/reset-link/').status_code, 404)
        self.assertEqual(self.platform.post(f'{url}{self.operator_user.pk}/reset-link/').status_code, 404)

    def test_first_admin_for_a_school_without_one(self):
        from django.core import mail
        res = self.platform.post('/api/schools/', {'name': 'مدرسة بلا مدير', 'slug': 'no-head', 'stages': ['primary']},
                                 format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.school_b = School.objects.get(slug='no-head')
        url = f'/api/schools/{self.school_b.pk}/admins/'
        self.assertEqual(self.platform.get(url).data, [])
        # The first admin needs an email: the link goes there, never to the operator.
        self.assertEqual(self.platform.post(url, {'username': 'b-head'}, format='json').status_code, 400)
        self.assertFalse(User.objects.filter(username='b-head').exists())
        res = self.platform.post(url, {'username': 'b-head', 'email': 'head-b@example.com'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertTrue(res.data['sent_by_email'])
        self.assertNotIn('link', res.data)
        self.assertEqual(mail.outbox[-1].to, ['head-b@example.com'])
        html, kind = mail.outbox[-1].alternatives[0]
        self.assertEqual(kind, 'text/html')
        self.assertIn('dir="rtl"', html)
        self.assertIn('/reset-password?uid=', html)
        self.assertIn('/reset-password?uid=', mail.outbox[-1].body)  # plain-text copy too
        head = User.objects.get(username='b-head')
        self.assertFalse(head.has_usable_password())  # the operator never knows it
        self.assertEqual(head.staff_profile.school, self.school_b)
        self.assertEqual(head.staff_profile.role, StaffProfile.ROLE_ADMIN)
        # Resending before the admin chose a password sends the welcome again.
        self.platform.post(f'{url}{head.pk}/reset-link/')
        self.assertIn('مرحباً بك مديراً للمدرسة', mail.outbox[-1].subject)
        # One is enough: the school's admin adds the rest from inside the school.
        self.assertEqual(self.platform.post(url, {'username': 'b-head2'}, format='json').status_code, 400)
        # A school with an admin already refuses too; and names must be free.
        self.assertEqual(self.platform.post(f'/api/schools/{self.school.pk}/admins/', {'username': 'x2'},
                                            format='json').status_code, 400)
        self.assertEqual(self.client.post(url, {'username': 'x3'}, format='json').status_code, 403)


class EmailLayoutTests(TestCase):
    def test_html_is_escaped_and_empty_facts_dropped(self):
        from django.core import mail
        from school import emails
        self.assertTrue(emails.send(['x@example.com'], 'Hi', title='<b>t</b>', facts=[('A', ''), ('B', '<i>v</i>')]))
        html = mail.outbox[-1].alternatives[0][0]
        self.assertIn('&lt;b&gt;t&lt;/b&gt;', html)
        self.assertIn('&lt;i&gt;v&lt;/i&gt;', html)
        self.assertNotIn('>A<', html)
        self.assertFalse(emails.send([''], 'Hi', title='t'))


class StageTests(Fixture):
    """Each school names its own stages; grades sit inside them."""

    def test_owner_manages_stages_and_grades_follow(self):
        from school.models import Stage
        stages = self.client.get('/api/stages/').data
        names = {s['name'] for s in stages}
        self.assertTrue({'الابتدائي', 'المتوسط', 'الثانوي'} <= names)  # made from the existing grades

        # A school with one stage of its own naming.
        res = self.client.post('/api/stages/', {'name': 'الأساس', 'order': 5}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        basic = res.data['id']
        self.assertEqual(self.client.post('/api/stages/', {'name': 'الأساس'}, format='json').status_code, 400)
        res = self.client.post('/api/grade-levels/', {'school_stage': basic, 'name': 'الصف الأول أساس', 'order': 101},
                               format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['stage_display'], 'الأساس')
        self.assertEqual(self.client.post('/api/grade-levels/', {'name': 'بلا مرحلة', 'order': 102},
                                          format='json').status_code, 400)

        # Renaming; turning a stage off turns its grades off; a stage with grades isn't deleted.
        self.assertEqual(self.client.patch(f'/api/stages/{basic}/', {'name': 'مرحلة الأساس'}, format='json').status_code, 200)
        self.client.patch(f'/api/stages/{basic}/', {'is_active': False}, format='json')
        self.assertFalse(GradeLevel.objects.get(name='الصف الأول أساس').is_active)
        self.assertEqual(self.client.delete(f'/api/stages/{basic}/').status_code, 400)
        empty = self.client.post('/api/stages/', {'name': 'مؤقتة'}, format='json').data['id']
        self.assertEqual(self.client.delete(f'/api/stages/{empty}/').status_code, 204)

        # Staff read stages; only the owner changes them. Another school's stage is out of reach.
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        self.assertEqual(finance.get('/api/stages/').status_code, 200)
        self.assertEqual(finance.post('/api/stages/', {'name': 'x'}, format='json').status_code, 403)
        other = School.objects.create(name='أخرى', slug='other-stage')
        foreign = Stage._base_manager.create(school=other, name='غريبة')
        self.assertEqual(self.client.post('/api/grade-levels/', {'school_stage': foreign.pk, 'name': 'x', 'order': 103},
                                          format='json').status_code, 400)

    def test_new_school_gets_its_stages(self):
        from school.models import Stage
        res = self.platform.post('/api/schools/', {'name': 'مدرسة متوسطة', 'slug': 'mid', 'stages': ['intermediate']},
                                 format='json')
        self.assertEqual(res.status_code, 201, res.data)
        school = School.objects.get(slug='mid')
        active = list(Stage._base_manager.filter(school=school, is_active=True).values_list('name', flat=True))
        self.assertEqual(active, ['المتوسط'])
        self.assertFalse(GradeLevel._base_manager.filter(school=school, school_stage__isnull=True).exists())


class StageScopeTests(Fixture):
    """Stage managers and stage-limited staff see only their stages; the owner sees all."""

    def setUp(self):
        super().setUp()
        self.primary, self.secondary = self.g6.school_stage, self.g8.school_stage
        self.p_student, self.p_enr = self.student('P1', self.g6)
        self.s_student, self.s_enr = self.student('S9', self.g8)
        self.pay(self.p_enr, 1000)
        self.pay(self.s_enr, 2000)
        self.manager, self.mgr = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        self.manager.staff_profile.stages.set([self.primary])

    def codes(self, client, url='/api/students/'):
        data = client.get(url).data
        data = data.get('results', data) if isinstance(data, dict) else data
        return {row.get('student_code') for row in data}

    def test_family_shows_only_siblings_in_the_accounts_stages(self):
        # P1 and S9 share the parent phone: one family, in two stages.
        owner_view = self.client.get(f'/api/students/{self.p_student.pk}/family/').data['members']
        self.assertEqual(sorted(m['student_code'] for m in owner_view), ['P1', 'S9'])
        limited = self.mgr.get(f'/api/students/{self.p_student.pk}/family/').data['members']
        self.assertEqual([m['student_code'] for m in limited], ['P1'])

    def test_stage_manager_sees_and_works_in_their_stage_only(self):
        self.assertEqual(self.codes(self.client), {'P1', 'S9'})  # the owner: everything
        self.assertEqual(self.codes(self.mgr), {'P1'})
        self.assertEqual(self.mgr.get(f'/api/students/{self.s_student.pk}/').status_code, 404)
        self.assertEqual(self.mgr.get(f'/api/students/{self.p_student.pk}/').status_code, 200)
        grades = {g['name'] for g in self.mgr.get('/api/grade-levels/').data}
        self.assertEqual(grades, {'السادس الابتدائي'})
        stats = self.mgr.get('/api/dashboard/stats/').data
        self.assertEqual(stats['total_students'], 1)
        self.assertEqual(Decimal(stats['finance']['total_collected']), Decimal('1000'))
        self.assertEqual(Decimal(stats['finance']['month_expenses']), 0)  # their stage's expenses
        self.assertIsNone(stats['unread_messages'])

        # Works like the owner inside the stage: enrol, take payments.
        self.assertEqual(self.create_student('P2', self.g6, client=self.mgr).status_code, 201)
        self.assertEqual(self.create_student('S2', self.g8, client=self.mgr).status_code, 400)
        res = self.create_student('S9', self.g6, client=self.mgr)  # codes are unique school-wide
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.pay(self.p_enr, 10, client=self.mgr).status_code, 201)
        self.assertEqual(self.pay(self.s_enr, 10, client=self.mgr).status_code, 400)

        # Not the owner's settings, and nothing school-wide.
        for method, url, body in [
            ('post', '/api/stages/', {'name': 'x'}),
            ('post', '/api/academic-years/', {'name': 'x', 'start_date': '2030-07-01', 'end_date': '2031-06-30'}),
            ('post', '/api/grade-levels/', {'school_stage': self.primary.pk, 'name': 'x', 'order': 99}),
            ('get', '/api/employees/', None), ('post', '/api/expense-categories/', {'name': 'x'}),
            ('get', '/api/contact-messages/', None), ('get', '/api/school-page/', None),
        ]:
            res = getattr(self.mgr, method)(url, body, format='json') if body else getattr(self.mgr, method)(url)
            self.assertEqual(res.status_code, 403, (url, res.status_code))

        # Promotion follows the whole ladder, even across stages.
        from school.tenancy import activate_stages, _current_stages
        token = activate_stages({self.primary.pk})
        try:
            self.assertEqual(self.g6.next_level(), self.g7)
        finally:
            _current_stages.reset(token)

    def test_stage_limited_finance_and_school_wide_finance(self):
        acct, acct_client = self.make_user(StaffProfile.ROLE_FINANCE, 'acct-secondary')
        acct.staff_profile.stages.set([self.secondary])
        payments = acct_client.get('/api/payments/').data
        payments = payments.get('results', payments) if isinstance(payments, dict) else payments
        self.assertEqual({Decimal(p['amount']) for p in payments}, {Decimal('2000')})
        self.assertEqual(acct_client.get('/api/expenses/').status_code, 200)  # their stage's
        self.assertEqual(acct_client.get('/api/payroll-runs/').status_code, 403)
        _, all_client = self.make_user(StaffProfile.ROLE_FINANCE, 'acct-all')  # no stages: whole school
        self.assertEqual(all_client.get('/api/expenses/').status_code, 200)
        payments = all_client.get('/api/payments/').data
        payments = payments.get('results', payments) if isinstance(payments, dict) else payments
        self.assertEqual(len(payments), 2)

    def test_a_stage_manager_with_no_stage_sees_nothing(self):
        self.manager.staff_profile.stages.clear()
        self.assertEqual(self.codes(self.mgr), set())

    def test_accounts_owner_assigns_stages_manager_makes_teachers(self):
        # The owner: a stage manager needs a stage; stages are saved and shown.
        res = self.client.post('/api/users/', {'username': 'mid-head', 'password': 'Strong-pass-2026!',
                                               'role': 'stage_manager'}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.post('/api/users/', {'username': 'mid-head', 'password': 'Strong-pass-2026!',
                                               'role': 'stage_manager', 'stages': [self.g7.school_stage.pk]},
                               format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual([s['name'] for s in res.data['stages']], ['المتوسط'])
        me = self.mgr.get('/api/auth/me/').data
        self.assertEqual([s['name'] for s in me['stages']], ['الابتدائي'])
        self.assertIsNone(self.client.get('/api/auth/me/').data['stages'])

        # A stage manager creates teachers only, and changes only their own.
        res = self.mgr.post('/api/users/', {'username': 't-new', 'password': 'Strong-pass-2026!', 'role': 'finance'},
                            format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['role'], 'teacher')  # forced
        mine = res.data['id']
        owners_teacher, _ = self.make_user(StaffProfile.ROLE_TEACHER, 't-owner')
        listed = {u['username'] for u in self.mgr.get('/api/users/').data}
        self.assertEqual(listed, {'t-new', 't-owner'})
        self.assertEqual(self.mgr.patch(f'/api/users/{mine}/', {'first_name': 'أ. علي'}, format='json').status_code, 200)
        self.assertEqual(self.mgr.patch(f'/api/users/{owners_teacher.pk}/', {'is_active': False},
                                        format='json').status_code, 404)
        self.assertEqual(self.mgr.patch(f'/api/users/{mine}/', {'role': 'finance'}, format='json').status_code, 400)


class StageReportTests(StageScopeTests.__mro__[1]):
    """Money out tagged to a stage or the whole school; the report per stage."""

    def setUp(self):
        super().setUp()
        self.primary, self.secondary = self.g6.school_stage, self.g8.school_stage
        _, self.p_enr = self.student('P1', self.g6)
        _, self.s_enr = self.student('S9', self.g8)
        self.pay(self.p_enr, 1000)
        self.pay(self.s_enr, 2000)
        rent = ExpenseCategory.objects.get(name='إيجار')
        Expense.objects.create(category=rent, amount=300, spent_on='2025-09-05', description='p', stage=self.primary)
        Expense.objects.create(category=rent, amount=500, spent_on='2025-09-05', description='s', stage=self.secondary)
        Expense.objects.create(category=rent, amount=7000, spent_on='2025-09-05', description='rent')  # school-wide

    def test_owner_report_and_stage_filter(self):
        data = self.client.get('/api/reports/stages/').data
        rows = {r['name']: r for r in data['stages']}
        self.assertEqual(Decimal(rows[self.primary.name]['collected']), 1000)
        self.assertEqual(Decimal(rows[self.primary.name]['expenses']), 300)
        self.assertEqual(Decimal(rows[self.secondary.name]['expenses']), 500)
        self.assertEqual(Decimal(data['general']['expenses']), 7000)
        self.assertEqual(Decimal(data['totals']['expenses']), 7800)
        self.assertEqual(Decimal(data['totals']['collected']), 3000)
        self.assertEqual(data['totals']['students'], 2)

        # One stage chosen (X-Stage): every list shows that stage, no school-wide items.
        res = self.client.get('/api/expenses/', HTTP_X_STAGE=str(self.primary.pk)).data
        res = res.get('results', res) if isinstance(res, dict) else res
        self.assertEqual({Decimal(x['amount']) for x in res}, {Decimal('300')})
        data = self.client.get('/api/reports/stages/', HTTP_X_STAGE=str(self.primary.pk)).data
        self.assertEqual([r['name'] for r in data['stages']], [self.primary.name])
        self.assertIsNone(data['general'])
        codes = self.client.get('/api/students/', HTTP_X_STAGE=str(self.secondary.pk)).data
        codes = codes.get('results', codes) if isinstance(codes, dict) else codes
        self.assertEqual({c['student_code'] for c in codes}, {'S9'})

    def test_stage_finance_records_for_their_stage(self):
        acct, client = self.make_user(StaffProfile.ROLE_FINANCE, 'acct-primary')
        acct.staff_profile.stages.set([self.primary])
        res = client.get('/api/expenses/').data
        res = res.get('results', res) if isinstance(res, dict) else res
        self.assertEqual({Decimal(x['amount']) for x in res}, {Decimal('300')})
        # X-Stage cannot widen their view.
        res = client.get('/api/expenses/', HTTP_X_STAGE=str(self.secondary.pk)).data
        res = res.get('results', res) if isinstance(res, dict) else res
        self.assertEqual({Decimal(x['amount']) for x in res}, {Decimal('300')})
        cat = ExpenseCategory.objects.get(name='إيجار').pk
        body = {'category': cat, 'amount': '50', 'spent_on': '2025-10-01', 'description': 'chalk'}
        self.assertEqual(client.post('/api/expenses/', body, format='json').status_code, 400)  # stage needed
        self.assertEqual(client.post('/api/expenses/', {**body, 'stage': self.secondary.pk},
                                     format='json').status_code, 400)
        self.assertEqual(client.post('/api/expenses/', {**body, 'stage': self.primary.pk},
                                     format='json').status_code, 201)
        data = client.get('/api/reports/stages/').data
        self.assertEqual([r['name'] for r in data['stages']], [self.primary.name])
        self.assertIsNone(data['general'])
        self.assertEqual(Decimal(data['totals']['expenses']), 350)


class TeacherClassesTests(StageScopeTests.__mro__[1]):
    """A teacher sees the classes and subjects they are given, and nothing else."""

    def setUp(self):
        super().setUp()
        self.p_student, self.p_enr = self.student('P1', self.g6)
        self.s_student, self.s_enr = self.student('S9', self.g8)
        self.math = Subject.objects.create(name='رياضيات تجريبية', order=901)
        self.art = Subject.objects.create(name='فنون تجريبية', order=902)
        GradeSubject.objects.create(grade_level=self.g6, subject=self.math, max_score=100, pass_score=50)
        self.teacher, self.t = self.make_user(StaffProfile.ROLE_TEACHER, 'math-teacher')

    def test_assignment_and_what_the_teacher_sees(self):
        body = {'user': self.teacher.pk, 'grade_level': self.g6.pk, 'subject': self.art.pk}
        res = self.client.post('/api/teacher-assignments/', body, format='json')
        self.assertEqual(res.status_code, 400)  # not a subject of the grade
        res = self.client.post('/api/teacher-assignments/', {**body, 'subject': self.math.pk}, format='json')
        self.assertEqual(res.status_code, 201)

        exam = self.client.post('/api/exams/', {'academic_year': self.p_enr.academic_year_id,
            'grade_level': self.g6.pk, 'name': 'رصد شهري', 'kind': 'monthly'}, format='json')
        self.assertEqual(exam.status_code, 201, exam.data)
        mine = self.t.get('/api/teacher-assignments/mine/').data
        self.assertEqual(len(mine['classes']), 1)
        cls = mine['classes'][0]
        self.assertEqual(cls['grade_name'], self.g6.name)
        self.assertEqual(cls['open_exams'], [{'id': exam.data['id'], 'name': 'رصد شهري'}])
        self.assertEqual(cls['subjects'], ['رياضيات تجريبية'])
        self.assertEqual([s['code'] for s in cls['students']], ['P1'])
        stats = self.t.get('/api/dashboard/stats/').data
        self.assertEqual(stats['total_students'], 1)
        self.assertIsNone(stats['finance'])
        self.assertIsNone(stats['total_uniforms_delivered'])
        for url in ('/api/students/', '/api/payments/', f'/api/students/{self.s_student.pk}/'):
            self.assertEqual(self.t.get(url).status_code, 403, url)
        self.assertEqual(self.client.get('/api/teacher-assignments/mine/').status_code, 403)

    def test_stage_manager_assigns_in_their_stage(self):
        manager, mgr = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        GradeSubject.objects.create(grade_level=self.g8, subject=self.math, max_score=100, pass_score=50)
        teachers = {t['id'] for t in mgr.get('/api/teacher-assignments/teachers/').data}
        self.assertIn(self.teacher.pk, teachers)  # teachers serve every stage
        body = {'user': self.teacher.pk, 'subject': self.math.pk}
        self.assertEqual(mgr.post('/api/teacher-assignments/', {**body, 'grade_level': self.g6.pk},
                                  format='json').status_code, 201)
        self.assertEqual(mgr.post('/api/teacher-assignments/', {**body, 'grade_level': self.g8.pk},
                                  format='json').status_code, 400)
        other = self.client.post('/api/teacher-assignments/', {**body, 'grade_level': self.g8.pk}, format='json')
        self.assertEqual(other.status_code, 201)
        self.assertEqual(len(mgr.get('/api/teacher-assignments/').data), 1)  # their stage's only
        self.assertEqual(mgr.delete(f"/api/teacher-assignments/{other.data['id']}/").status_code, 404)
        self.assertEqual(len(self.t.get('/api/teacher-assignments/mine/').data['classes']), 2)


class MultiSchoolOwnerTests(StageScopeTests.__mro__[1]):
    """One owner account runs several schools; the platform links them."""

    def setUp(self):
        super().setUp()
        from school import subscriptions
        self.other = School.objects.create(name='مدرسة الفرع', slug='branch')
        subscriptions.start_trial(self.other)
        Student.objects.create(school=self.other, student_code='B1', name='طالب الفرع', parent_name='p',
                               parent_phone='0911111111')
        self.student('A1')

    def codes(self, client, **headers):
        data = client.get('/api/students/', **headers).data
        data = data.get('results', data) if isinstance(data, dict) else data
        return {row['student_code'] for row in data}

    def test_owner_gets_a_school_only_when_it_is_created(self):
        # Not theirs: asking for the other school changes nothing, and there is no later "link".
        self.assertEqual(self.codes(self.client, HTTP_X_SCHOOL=str(self.other.pk)), {'A1'})
        self.assertEqual(self.client.get('/api/auth/me/').data['schools'], [])
        self.assertIn(self.platform.post(f'/api/platform/owners/{self.admin.pk}/schools/',
                                            {'school': self.other.pk}, format='json').status_code, (404, 405))

        # Several schools are the Enterprise plan's: on a regular plan the owner asks to upgrade first.
        from school import subscriptions
        from school.models import PlatformRequest, Subscription
        sub = Subscription.objects.get(school=self.school)
        sub.complimentary = False
        sub.plan = Plan.objects.filter(includes_multi_school=False, is_active=True).first()
        sub.save()
        enterprise = subscriptions.enterprise_plan()
        self.assertIsNotNone(enterprise)
        self.assertFalse(self.client.get('/api/auth/me/').data['multi_school'])
        _, clerk = self.make_user(StaffProfile.ROLE_REGISTRAR, 'clerk')
        body = {'school_name': 'مدرسة الفرع الثاني', 'phone': '0912345678', 'city': 'بحري'}
        res = self.client.post('/api/my-schools/', body, format='json')
        self.assertEqual(res.status_code, 403)
        self.assertTrue(res.data['upgrade'])
        res = self.platform.post('/api/schools/', {'name': 'مدرسة ثالثة', 'slug': 'third', 'stages': ['primary'],
                                                    'owner': self.admin.pk}, format='json')
        self.assertEqual(res.status_code, 400)  # not Enterprise yet
        self.assertEqual(clerk.post('/api/my-schools/upgrade/', {'phone': '0912345678'}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/my-schools/upgrade/', {'phone': '0912345678'}, format='json').status_code, 201)
        self.assertEqual(self.client.post('/api/my-schools/upgrade/', {'phone': '0912345678'}, format='json').status_code, 400)
        up = PlatformRequest.objects.get(kind='upgrade')
        self.assertEqual((up.owner, up.school, up.plan), (self.admin, self.school, enterprise))
        # The platform moves the school to Enterprise (its subscription page).
        subscriptions.change_plan(self.school, self.operator_user, enterprise)
        self.assertTrue(self.client.get('/api/auth/me/').data['multi_school'])

        # The owner asks for another school from their dashboard...
        self.assertEqual(clerk.post('/api/my-schools/', body, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/my-schools/', body, format='json').status_code, 201)
        self.assertEqual(self.client.post('/api/my-schools/', body, format='json').status_code, 400)  # one open
        lead = next(r for r in self.platform.get('/api/platform-requests/').data['results'] if r['kind'] == 'trial')
        self.assertEqual(lead['owner_account']['username'], 'admin')
        self.assertTrue(lead['owner_account']['multi_school'])
        # ...and when the platform creates it, it joins their account (no new admin account).
        users_before = User.objects.count()
        res = self.platform.post(f"/api/platform-requests/{lead['id']}/convert/",
                                 {'slug': 'branch-two', 'stages': ['primary'], 'admin_username': 'ignored',
                                  'admin_email': 'strong@example.com'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(User.objects.count(), users_before)
        new = School.objects.get(slug='branch-two')
        me = self.client.get('/api/auth/me/').data
        self.assertEqual({s['id'] for s in me['schools']}, {self.school.pk, new.pk})

        # Or the operator picks the existing owner when creating a school.
        res = self.platform.post('/api/schools/', {'name': 'مدرسة ثالثة', 'slug': 'third', 'stages': ['primary'],
                                                    'owner': self.admin.pk}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        res = self.platform.post('/api/schools/', {'name': 'مدرسة رابعة', 'slug': 'fourth', 'stages': ['primary'],
                                                    'owner': self.admin.pk, 'admin_username': 'x',
                                                    'admin_email': 'strong@example.com'}, format='json')
        self.assertEqual(res.status_code, 400)
        third = School.objects.get(slug='third')

        me = self.client.get('/api/auth/me/').data
        self.assertEqual(len(me['schools']), 3)
        self.assertEqual(me['school']['id'], self.school.pk)
        self.assertEqual(self.codes(self.client), {'A1'})
        me = self.client.get('/api/auth/me/', HTTP_X_SCHOOL=str(third.pk)).data
        self.assertEqual(me['school']['id'], third.pk)
        from school.models import Stage
        stages = {st['name'] for st in self.client.get('/api/stages/', HTTP_X_SCHOOL=str(third.pk)).data}
        self.assertEqual(stages, {st.name for st in Stage._base_manager.filter(school=third)})
        self.assertEqual(self.codes(self.client, HTTP_X_SCHOOL=str(self.other.pk)), {'A1'})  # still not theirs
        overview = {r['name']: r for r in self.client.get('/api/my-schools/').data}
        self.assertEqual(set(overview), {self.school.name, new.name, third.name})
        self.assertEqual(overview[self.school.name]['students'], 1)
        owners = self.platform.get('/api/platform/owners/').data
        row = next(r for r in owners if r['username'] == 'admin')
        self.assertEqual(row['email'], 'a***@example.com')  # masked for the operator
        self.assertEqual(len(row['schools']), 3)

        # Staff never switch, even when the header names a school.
        self.assertEqual(self.codes(clerk, HTTP_X_SCHOOL=str(third.pk)), {'A1'})
        self.assertEqual(clerk.get('/api/my-schools/').status_code, 403)
        admins = self.platform.get(f'/api/schools/{third.pk}/admins/').data
        self.assertEqual([a['username'] for a in admins], ['admin'])


class CrossSchoolAuditTests(PortalFixture):
    """
    Views that run without a staff school (portal, public, operator) must
    still stay inside one school. School B has a family with the same phone
    number as a family of school A.
    """

    def setUp(self):
        super().setUp()
        from school.models import Conversation, PortalAccount
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.school_b = School.objects.get(slug='nile')
        token = activate(self.school_b)
        try:
            self.student_b = Student.objects.create(
                school=self.school_b, student_code='B1', name='طالب النيل', parent_name='ولي النيل',
                parent_phone='0912345678')  # same phone as P1's guardian in school A
            account_b = PortalAccount.objects.create(
                school=self.school_b, kind='guardian', phone='912345678',
                user=User.objects.create_user('portal-b'))
            self.conversation_b = Conversation.objects.create(
                school=self.school_b, student=self.student_b, account=account_b, topic='general', subject='B')
        finally:
            deactivate(token)
        self.guardian_a, res = self.activate_portal(self.issue(self.s1))
        self.assertEqual(res.status_code, 200, res.data)

    def test_guardian_sees_only_own_school_children(self):
        codes = sorted(s['student_code'] for s in self.guardian_a.get('/api/portal/me/').data['students'])
        self.assertEqual(codes, ['P1', 'P2'])

    def test_guardian_cannot_reach_another_school(self):
        g = self.guardian_a
        self.assertEqual(g.get(f'/api/portal/students/{self.student_b.pk}/fees/').status_code, 400)
        self.assertEqual(g.get(f'/api/portal/students/{self.student_b.pk}/results/').status_code, 400)
        self.assertEqual(g.get(f'/api/portal/conversations/{self.conversation_b.pk}/').status_code, 404)
        self.assertEqual(g.post(f'/api/portal/conversations/{self.conversation_b.pk}/reply/',
                                {'body': 'x'}).status_code, 404)
        self.assertEqual(g.post('/api/portal/conversations/', {
            'student': self.student_b.pk, 'topic': 'general', 'subject': 's', 'body': 'b'}).status_code, 400)
        self.assertEqual([c['subject'] for c in g.get('/api/portal/conversations/').data['conversations']], [])

    def test_public_figures_count_one_school(self):
        token = activate(None)  # public views run with no school
        try:
            self.assertEqual(subscriptions.usage(self.school_b)['students'], 0)
        finally:
            deactivate(token)

    def test_no_django_admin(self):
        # The operator is a superuser: the admin would show it every school's records.
        from django.urls import resolve
        self.assertNotEqual(resolve('/admin/').app_name, 'admin')

    def test_operator_has_no_owner_pages(self):
        self.assertEqual(self.platform.get('/api/my-schools/').status_code, 403)
        self.assertEqual(self.platform.post('/api/my-schools/', {'school_name': 'x', 'phone': '0912345678'},
                                            format='json').status_code, 403)
        self.assertEqual(self.platform.post('/api/my-schools/upgrade/', {'phone': '0912345678'},
                                            format='json').status_code, 403)


def read_workbook(response):
    """{sheet name: rows} of a downloaded Excel file, as Excel would open it."""
    book = load_workbook(io.BytesIO(response.content))
    return {ws.title: [[c.value for c in row] for row in ws.iter_rows()] for ws in book}


def column(rows, heading):
    at = rows[0].index(heading)
    return [row[at] for row in rows[1:]]


class ExcelExportTests(Fixture):
    """The Excel files hold what the account's own lists show, no more."""

    def setUp(self):
        super().setUp()
        self.s1, self.e1 = self.student('P1', self.g6)
        self.s2, self.e2 = self.student('S9', self.g8)
        Student.objects.filter(pk=self.s1.pk).update(id_number='119900112233', birth_date=datetime.date(2015, 3, 2))
        self.pay(self.e1, 100000)
        self.pay(self.e2, 30000)

    def get(self, url, client=None, **headers):
        res = (client or self.client).get(url, **headers)
        self.assertEqual(res.status_code, 200, getattr(res, 'data', res))
        return res

    def test_students_file_matches_the_list(self):
        res = self.get('/api/students/export/')
        self.assertIn('spreadsheetml', res['Content-Type'])
        self.assertEqual(res['Cache-Control'], 'no-store')
        self.assertIn("filename*=utf-8''", res['Content-Disposition'])
        rows = read_workbook(res)['الطلاب']
        self.assertEqual(column(rows, 'كود الطالب'), ['P1', 'S9'])  # by grade, youngest first
        self.assertEqual(column(rows, 'هاتف ولي الأمر'), ['0912345678'] * 2)  # text: the leading zero stays
        self.assertEqual(column(rows, 'رقم الوثيقة'), ['119900112233', None])
        self.assertEqual(column(rows, 'تاريخ الميلاد')[0].date(), datetime.date(2015, 3, 2))
        self.assertEqual(column(rows, 'المدفوع'), [100000, 30000])
        self.assertEqual(column(rows, 'المتبقي'), [400000, 470000])
        one = read_workbook(self.get(f'/api/students/export/?grade={self.g8.pk}'))['الطلاب']
        self.assertEqual(column(one, 'كود الطالب'), ['S9'])
        every = read_workbook(self.get('/api/students/export/?year=all'))['الطلاب']
        self.assertEqual(column(every, 'المدفوع'), [100000, 30000])

    def test_a_name_that_looks_like_a_formula_stays_text(self):
        Student.objects.filter(pk=self.s1.pk).update(name='=HYPERLINK("http://x.test";"a")', address='a\x0bb')
        book = load_workbook(io.BytesIO(self.get('/api/students/export/').content))
        cell = book['الطلاب']['B2']
        self.assertEqual((cell.data_type, cell.value), ('s', '=HYPERLINK("http://x.test";"a")'))

    def test_columns_follow_the_role(self):
        def heads(role):
            return read_workbook(self.get('/api/students/export/', self.make_user(role)[1]))['الطلاب'][0]
        academic, finance = heads(StaffProfile.ROLE_ACADEMIC), heads(StaffProfile.ROLE_FINANCE)
        self.assertIn('رقم الوثيقة', academic)
        self.assertNotIn('المتبقي', academic)
        self.assertIn('المتبقي', finance)
        self.assertNotIn('رقم الوثيقة', finance)

    def test_who_may_download_what(self):
        urls = ['/api/students/export/', '/api/receipts/export/', '/api/reports/arrears/export/', '/api/expenses/export/']
        _, teacher = self.make_user(StaffProfile.ROLE_TEACHER)
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        for url in urls:
            self.assertEqual(teacher.get(url).status_code, 403, url)
            self.assertEqual(self.platform.get(url).status_code, 403, url)
            self.assertEqual(APIClient().get(url).status_code, 401, url)
        for url in urls[1:]:
            self.assertEqual(registrar.get(url).status_code, 403, url)
        self.assertEqual(registrar.get(f'/api/exams/export/?year={self.y1.pk}').status_code, 403)

    def test_another_school_and_other_stages_stay_out(self):
        other = School.objects.create(name='مدرسة أخرى', slug='other-export')
        owner = User.objects.create_user('other-owner', password='pw-for-tests')
        StaffProfile.objects.create(user=owner, role=StaffProfile.ROLE_ADMIN, school=other)
        theirs = APIClient()
        theirs.force_authenticate(owner)
        self.assertEqual(len(read_workbook(self.get('/api/students/export/?year=all', theirs))['الطلاب']), 1)
        self.assertEqual(len(read_workbook(self.get('/api/receipts/export/', theirs))['الإيصالات']), 1)
        self.assertEqual(theirs.get(f'/api/exams/export/?year={self.y1.pk}').status_code, 400)

        manager, client = self.make_user(StaffProfile.ROLE_STAGE_MANAGER)
        manager.staff_profile.stages.set([self.g6.school_stage])
        for url, sheet in (('/api/students/export/', 'الطلاب'), ('/api/receipts/export/', 'الإيصالات'),
                           ('/api/reports/arrears/export/', 'حسب الطالب')):
            self.assertEqual(column(read_workbook(self.get(url, client))[sheet], 'كود الطالب'), ['P1'], url)
        viewed = self.get('/api/students/export/', HTTP_X_STAGE=str(self.g8.school_stage.pk))
        self.assertEqual(column(read_workbook(viewed)['الطلاب'], 'كود الطالب'), ['S9'])

    def test_voided_receipts_are_listed_apart_from_the_money_received(self):
        payment = Payment.objects.get(enrollment=self.e2)
        res = self.client.post(f'/api/payments/{payment.pk}/void/', {'reason': 'خطأ في المبلغ'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        book = read_workbook(self.get('/api/receipts/export/'))
        named = self.get('/api/receipts/export/?from=2026-01-01&to=2026-01-31')['Content-Disposition']
        self.assertIn('الإيصالات من 2026-01-01 إلى 2026-01-31.xlsx', unquote(named))
        rows = book['الإيصالات']
        self.assertEqual(sum(v or 0 for v in column(rows, 'المبلغ')), 100000)
        self.assertEqual(sum(v or 0 for v in column(rows, 'مبلغ ملغى')), 30000)
        self.assertEqual(book['المجاميع'][-1], ['المجموع', 1, 100000])

    def test_arrears_and_expenses(self):
        book = read_workbook(self.get('/api/reports/arrears/export/'))
        self.assertEqual(sorted(column(book['حسب الطالب'], 'المتبقي')), [400000, 470000])
        self.assertEqual(book['حسب الأسرة'][1][3:6:2], [2, 870000])  # one phone, two children
        category = ExpenseCategory.objects.create(name='كهرباء ومياه للاختبار')
        for amount in (500, 700):
            Expense.objects.create(category=category, amount=amount, description='فاتورة', created_by=self.admin)
        void = Expense.objects.get(amount=700)
        self.client.post(f'/api/expenses/{void.pk}/void/', {'reason': 'مكرر'}, format='json')
        rows = read_workbook(self.get('/api/expenses/export/'))['المصروفات']
        self.assertEqual(sum(v or 0 for v in column(rows, 'المبلغ')), 500)

    def test_exam_marks_and_a_teachers_own_subjects(self):
        math, arabic_ = Subject.objects.create(name='رياضيات ت'), Subject.objects.create(name='عربي ت')
        exam = Exam.objects.create(academic_year=self.y1, grade_level=self.g6, name='نهائي [1]/2', status='published')
        es1 = ExamSubject.objects.create(exam=exam, subject=math, max_score=100, pass_score=50)
        es2 = ExamSubject.objects.create(exam=exam, subject=arabic_, max_score=50, pass_score=25)
        Score.objects.create(exam_subject=es1, enrollment=self.e1, score=Decimal('80.50'))
        Score.objects.create(exam_subject=es2, enrollment=self.e1, status=Score.ABSENT)
        book = read_workbook(self.get(f'/api/exams/export/?year={self.y1.pk}'))
        self.assertEqual(book['الامتحانات'][1][1], 'نهائي [1]/2')
        rows = list(book.values())[1]
        self.assertEqual(rows[0][:5], ['كود الطالب', 'اسم الطالب', 'رياضيات ت من 100', 'عربي ت من 50', 'المجموع'])
        self.assertEqual(rows[1][2:8], [80.5, 'غائب', 80.5, 150, 53.67, 'راسب'])

        teacher, client = self.make_user(StaffProfile.ROLE_TEACHER)
        self.assertEqual(client.get(f'/api/exams/{exam.pk}/export/').status_code, 404)
        TeacherAssignment.objects.create(user=teacher, grade_level=self.g6, subject=math)
        rows = list(read_workbook(self.get(f'/api/exams/{exam.pk}/export/', client)).values())[1]
        self.assertEqual(rows[0], ['كود الطالب', 'اسم الطالب', 'رياضيات ت من 100'])
        self.assertEqual(self.client.get('/api/exams/export/?year=x').status_code, 400)

    def test_the_number_of_queries_does_not_grow_with_the_list(self):
        def queries(url):
            with CaptureQueriesContext(connection) as seen:
                self.get(url)
            return len(seen)
        urls = ('/api/students/export/', '/api/students/export/?year=all', '/api/receipts/export/')
        before = [queries(u) for u in urls]
        for n in range(6):
            _, e = self.student(f'Q{n}', self.g7)
            self.pay(e, 1000)
        self.assertEqual([queries(u) for u in urls], before)


class SectionTests(Fixture):
    """Classes (فصول) inside a grade: optional, and never touching fees or the grade's own results."""

    def setUp(self):
        super().setUp()
        self.s1, self.e1 = self.student('P1', self.g6)
        self.s2, self.e2 = self.student('P2', self.g6)
        self.s3, self.e3 = self.student('P3', self.g6)
        self.a, self.b = self.section('أ'), self.section('ب')

    def section(self, name, grade=None):
        res = self.client.post('/api/sections/', {'grade_level': (grade or self.g6).pk, 'name': name}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return Section.objects.get(pk=res.data['id'])

    def assign(self, pairs, client=None):
        return (client or self.client).post('/api/sections/assign/', {'students': [
            {'enrollment': e.pk, 'section': s and s.pk} for e, s in pairs]}, format='json')

    def test_names_are_unique_in_a_grade_only(self):
        for name in ('أ', 'ا', ' أ ', '  '):
            res = self.client.post('/api/sections/', {'grade_level': self.g6.pk, 'name': name}, format='json')
            self.assertEqual(res.status_code, 400, name)
        self.section('أ', self.g7)
        url = f'/api/sections/{self.b.pk}/'
        self.assertEqual(self.client.patch(url, {'name': 'أ'}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'grade_level': self.g7.pk}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'name': 'ج'}, format='json').status_code, 200)
        grade = next(g for g in self.client.get('/api/grade-levels/').data if g['id'] == self.g6.pk)
        self.assertEqual([s['name'] for s in grade['sections']], ['أ', 'ج'])

    def test_assigning_after_payments_keeps_the_fees(self):
        self.assertEqual(self.pay(self.e1, 100000).status_code, 201)
        before = self.e1.totals()
        res = self.assign([(self.e1, self.a), (self.e2, self.b), (self.e3, None)])
        self.assertEqual((res.status_code, res.data), (200, {'saved': 2}))
        self.e1.refresh_from_db()
        self.assertEqual((self.e1.section, self.e1.totals()), (self.a, before))
        roster = self.client.get(f'/api/sections/roster/?grade={self.g6.pk}').data
        self.assertEqual([s['section'] for s in roster['students']], [self.a.pk, self.b.pk, None])
        detail = self.client.get(f'/api/students/{self.s1.pk}/').data['enrollments'][0]
        self.assertEqual(detail['class_name'], f'{self.g6.name} (أ)')

    def test_a_bad_assignment_changes_nothing(self):
        other = self.section('أ', self.g7)
        self.assertEqual(self.assign([(self.e1, self.a), (self.e2, other)]).status_code, 400)
        for students in ('x', [1], [{'section': self.a.pk}], [{'enrollment': 'x'}],
                         [{'enrollment': self.e1.pk, 'section': self.a.pk}, {'enrollment': 10 ** 6}]):
            res = self.client.post('/api/sections/assign/', {'students': students}, format='json')
            self.assertEqual(res.status_code, 400, students)
        for query in ('', '?grade=x', f'?grade={self.g6.pk}&year=x'):
            self.assertEqual(self.client.get(f'/api/sections/roster/{query}').status_code, 400, query)
        self.assertFalse(Enrollment.objects.filter(section__isnull=False).exists())

    def test_student_form_sets_and_clears_the_class(self):
        self.assertEqual(self.create_student('P4', self.g6, section=self.a.pk).status_code, 201)
        enrollment = Enrollment.objects.get(student__student_code='P4')
        self.assertEqual(enrollment.section, self.a)
        self.assertEqual(self.create_student('P5', self.g7, section=self.a.pk).status_code, 400)
        self.assertFalse(Student.objects.filter(student_code='P5').exists())
        url = f'/api/students/{enrollment.student_id}/'
        self.client.patch(url, {'phone': '0912000000'}, format='json')
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.section, self.a)  # not mentioned, not touched
        self.assertEqual(self.client.patch(url, {'section': self.b.pk}, format='json').status_code, 200)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.section, self.b)
        # Another grade: the old class does not follow.
        self.assertEqual(self.client.patch(url, {'grade_level': self.g7.pk}, format='json').status_code, 200)
        enrollment.refresh_from_db()
        self.assertEqual((enrollment.grade_level, enrollment.section), (self.g7, None))

    def test_list_filter_and_file(self):
        self.assign([(self.e1, self.b), (self.e2, self.a)])

        def codes(query):
            return [r['student_code'] for r in self.client.get(f'/api/students/?{query}').data]
        self.assertEqual(codes(f'section={self.a.pk}'), ['P2'])
        self.assertEqual(codes('section=none'), ['P3'])
        rows = read_workbook(self.client.get(f'/api/students/export/?grade={self.g6.pk}'))['الطلاب']
        self.assertEqual(list(zip(column(rows, 'كود الطالب'), column(rows, 'الفصل'))),
                         [('P3', None), ('P2', 'أ'), ('P1', 'ب')])
        one = read_workbook(self.client.get(f'/api/students/export/?section={self.b.pk}'))['الطلاب']
        self.assertEqual(column(one, 'كود الطالب'), ['P1'])

    def test_deleting_a_class(self):
        self.assign([(self.e1, self.a)])
        self.assertEqual(self.client.delete(f'/api/sections/{self.a.pk}/').status_code, 409)
        self.assertEqual(self.client.delete(f'/api/sections/{self.b.pk}/').status_code, 204)
        self.assertFalse(Section.objects.filter(pk=self.b.pk).exists())
        # Used in an earlier year only: closed, and that year still shows it.
        AcademicYear.objects.filter(pk=self.y1.pk).update(is_current=False)
        AcademicYear.objects.filter(pk=self.y2.pk).update(is_current=True)
        self.assertEqual(self.client.delete(f'/api/sections/{self.a.pk}/').status_code, 204)
        self.assertEqual(self.client.get('/api/sections/').data, [])
        self.e1.refresh_from_db()
        self.assertEqual(self.e1.class_name, f'{self.g6.name} (أ)')
        self.assertEqual(self.section('أ').pk, self.a.pk)  # opened again under its name

    def test_year_end_moves_to_the_class_of_the_same_name(self):
        next_a = self.section('أ', self.g7)
        self.assign([(self.e1, self.a), (self.e2, self.b)])
        services.promote_all(self.y1, self.y2, self.admin, {self.e3.pk: 'repeated'})
        new = {e.student.student_code: e for e in Enrollment.objects.filter(academic_year=self.y2)}
        self.assertEqual((new['P1'].grade_level, new['P1'].section), (self.g7, next_a))
        self.assertEqual((new['P2'].grade_level, new['P2'].section), (self.g7, None))  # no «ب» there

    def test_roles_stages_and_schools(self):
        for role in (StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_TEACHER):
            client = self.make_user(role)[1]
            self.assertEqual(client.get('/api/sections/').status_code, 200)
            self.assertEqual(client.get(f'/api/sections/roster/?grade={self.g6.pk}').status_code, 403)
            self.assertEqual(self.assign([(self.e1, self.a)], client).status_code, 403)
        self.assertEqual(self.assign([(self.e1, self.a)], self.make_user(StaffProfile.ROLE_REGISTRAR)[1]).status_code, 200)

        manager, mgr = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'secondary-head')
        manager.staff_profile.stages.set([self.g8.school_stage])
        self.assert_out_of_reach(mgr)
        self.assertEqual(mgr.post('/api/sections/', {'grade_level': self.g8.pk, 'name': 'أ'}, format='json').status_code, 201)

        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        self.assert_out_of_reach(other)

    def assert_out_of_reach(self, client):
        self.assertEqual(client.get('/api/sections/').data, [])
        self.assertEqual(client.get(f'/api/sections/roster/?grade={self.g6.pk}').status_code, 400)
        self.assertEqual(self.assign([(self.e2, self.b)], client).status_code, 400)
        self.assertEqual(client.post('/api/sections/', {'grade_level': self.g6.pk, 'name': 'ج'}, format='json').status_code, 400)
        self.assertEqual(client.patch(f'/api/sections/{self.a.pk}/', {'name': 'ج'}, format='json').status_code, 404)
        self.assertEqual(client.delete(f'/api/sections/{self.b.pk}/').status_code, 404)
        self.e2.refresh_from_db()
        self.assertIsNone(self.e2.section)


class SectionExamTests(Fixture):
    """A teacher given one class of a grade sees and enters that class only."""

    def setUp(self):
        super().setUp()
        self.math = Subject.objects.create(name='رياضيات تجريبية', order=901)
        self.art = Subject.objects.create(name='فنون تجريبية', order=902)
        for subject in (self.math, self.art):
            GradeSubject.objects.create(grade_level=self.g6, subject=subject, max_score=100, pass_score=50)
        self.a = Section.objects.create(grade_level=self.g6, name='أ')
        self.b = Section.objects.create(grade_level=self.g6, name='ب')
        self.e = {}
        for code, section in (('P1', self.a), ('P2', self.b), ('P3', self.b)):
            self.e[code] = self.student(code, self.g6)[1]
            Enrollment.objects.filter(pk=self.e[code].pk).update(section=section)
        self.teacher, self.t = self.make_user(StaffProfile.ROLE_TEACHER, 'math-teacher')
        res = self.client.post('/api/exams/', {'academic_year': self.y1.pk, 'grade_level': self.g6.pk,
                                               'name': 'رصد شهري', 'kind': 'monthly'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.exam = Exam.objects.get(pk=res.data['id'])
        self.url = f'/api/exams/{self.exam.pk}/'
        self.es = {s.subject_id: s.pk for s in self.exam.subjects.all()}

    def give(self, subject, section=None):
        return self.client.post('/api/teacher-assignments/', {
            'user': self.teacher.pk, 'grade_level': self.g6.pk, 'subject': subject.pk,
            'section': section and section.pk}, format='json').status_code

    def enter(self, client, *marks):
        return client.post(f'{self.url}scores/', {'scores': [
            {'exam_subject': self.es[subject.pk], 'enrollment': self.e[code].pk, 'status': 'present', 'score': score}
            for code, subject, score in marks]}, format='json').status_code

    def test_teacher_of_one_class(self):
        self.assertEqual(self.give(self.math, self.b), 201)
        sheet = self.t.get(f'{self.url}sheet/').data
        self.assertEqual([r['student_code'] for r in sheet['rows']], ['P2', 'P3'])
        self.assertNotIn('rank', sheet['rows'][0])
        self.assertEqual(sheet['missing']['total_missing'], 2)
        self.assertEqual(self.enter(self.t, ('P2', self.math, 70)), 200)
        self.assertEqual(self.enter(self.t, ('P1', self.math, 70)), 403)
        self.assertEqual(self.enter(self.t, ('P2', self.art, 70)), 403)
        mine = self.t.get('/api/teacher-assignments/mine/').data['classes']
        self.assertEqual([(c['grade_name'], [s['code'] for s in c['students']], len(c['open_exams'])) for c in mine],
                         [(f'{self.g6.name} (ب)', ['P2', 'P3'], 1)])
        self.assertEqual(self.t.get('/api/dashboard/stats/').data['total_students'], 2)
        rows = list(read_workbook(self.t.get(f'{self.url}export/')).values())[1]
        codes = [value for row in rows for value in row if value in self.e]
        self.assertEqual(codes, ['P2', 'P3'])

    def test_one_subject_in_a_class_and_another_in_the_whole_grade(self):
        self.assertEqual(self.give(self.math, self.b), 201)
        self.assertEqual(self.give(self.art), 201)
        rows = {r['student_code']: [c['applies'] for c in r['cells']] for r in self.t.get(f'{self.url}sheet/').data['rows']}
        self.assertEqual(rows, {'P1': [False, True], 'P2': [True, True], 'P3': [True, True]})
        self.assertEqual(self.enter(self.t, ('P1', self.art, 60)), 200)
        self.assertEqual(self.enter(self.t, ('P1', self.math, 60)), 403)
        self.assertEqual(self.t.get('/api/dashboard/stats/').data['total_students'], 3)

    def test_assignments_do_not_overlap(self):
        self.assertEqual(self.give(self.math, Section.objects.create(grade_level=self.g7, name='أ')), 400)
        self.assertEqual([self.give(self.math, s) for s in (self.a, self.a, self.b, None)], [201, 400, 201, 400])
        self.assertEqual([self.give(self.art), self.give(self.art, self.a), self.give(self.art)], [201, 400, 400])

    def test_rank_in_the_class_beside_the_grade(self):
        marks = [('P1', 90), ('P2', 80), ('P3', 85)]
        self.assertEqual(self.enter(self.client, *[(c, s, m) for c, m in marks for s in (self.math, self.art)]), 200)
        rows = {r['student_code']: (r['rank'], r['section_rank'], r['section_rank_of'])
                for r in self.client.get(f'{self.url}sheet/').data['rows']}
        self.assertEqual(rows, {'P1': (1, 1, 1), 'P3': (2, 1, 2), 'P2': (3, 2, 2)})
        for action in ('submit', 'approve', 'publish'):
            self.client.post(f'{self.url}transition/', {'action': action}, format='json')
        card = self.client.get(f"/api/students/{self.e['P3'].student_id}/report-card/").data
        self.assertEqual(card['grade'], f'{self.g6.name} (ب)')
        self.assertEqual((card['exams'][0]['rank'], card['exams'][0]['section_rank']), (2, 1))
        rows = list(read_workbook(self.client.get(f'{self.url}export/?section={self.b.pk}')).values())[1]
        self.assertEqual([v for row in rows for v in row if v in self.e], ['P2', 'P3'])


class NextStudentCodeTests(Fixture):
    """The code suggested when a student is added by hand."""

    def suggested(self, client=None):
        res = (client or self.client).get('/api/students/next_code/')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data['code']

    def add(self, *codes, school=None):
        for code in codes:
            Student._base_manager.create(school=school or self.school, student_code=code, name=code, parent_name='ولي', parent_phone='0912345678')

    def test_numbers_continue_from_the_highest(self):
        self.assertEqual(self.suggested(), '1001')
        self.add('7')
        self.assertEqual(self.suggested(), '1001')
        self.add('2050', '2003', 'STD9000')
        self.assertEqual(self.suggested(), '2051')
        self.assertEqual(self.create_student(code=self.suggested()).status_code, 201)
        self.assertEqual(self.suggested(), '2052')

    def test_a_school_that_uses_letters_keeps_them(self):
        self.add('STD098', 'STD099', 'STD-extra')
        self.assertEqual(self.suggested(), 'STD100')
        self.add('B/001')
        self.assertEqual(self.suggested(), 'B/002')

    def test_other_schools_do_not_count_and_only_who_adds_students_asks(self):
        self.add('9000', school=School.objects.create(name='أخرى', slug='next-code-other'))
        registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)[1]
        self.assertEqual(self.suggested(registrar), '1001')
        for role in (StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_TEACHER):
            self.assertEqual(self.make_user(role)[1].get('/api/students/next_code/').status_code, 403, role)


class StudentEntryTests(Fixture):
    """A student typed by hand is checked as strictly as one from an Excel file."""

    def test_a_short_phone_is_refused(self):
        for field in ('parent_phone', 'phone'):
            res = self.create_student('SHORT', **{field: '12'})
            self.assertEqual(res.status_code, 400, field)
            self.assertIn('غير مكتمل', str(res.data[field]))
        self.assertFalse(Student.objects.filter(student_code='SHORT').exists())
        for i, phone in enumerate(('٠٩١٢٣٤٥٦٧٨', '+249 912 345 678', '912345678')):
            self.assertEqual(self.create_student(f'OK{i}', parent_phone=phone).status_code, 201, phone)

    def test_an_old_short_phone_does_not_block_other_corrections(self):
        student, _ = self.student()
        Student.objects.filter(pk=student.pk).update(parent_phone='12')
        url = f'/api/students/{student.pk}/'
        self.assertEqual(self.client.patch(url, {'name': 'اسم مصحح', 'parent_phone': '12'}, format='json').status_code, 200)
        self.assertEqual(self.client.patch(url, {'parent_phone': '123'}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(url, {'parent_phone': '0912345678'}, format='json').status_code, 200)

    def test_the_same_student_is_not_added_twice(self):
        first = self.create_student('A1', name='سمية أحمد', parent_phone='0912777888')
        self.assertEqual(first.status_code, 201, first.data)
        again = self.create_student('A2', name='سميه  احمد', parent_phone='+249912777888')
        self.assertEqual(again.status_code, 400)
        self.assertIn('A1', str(again.data['error']))
        self.assertEqual([str(v) for v in again.data['existing_student']], [str(first.data['id'])])
        # A sister, and a namesake in another family.
        self.assertEqual(self.create_student('A3', name='هبة أحمد', parent_phone='0912777888').status_code, 201)
        self.assertEqual(self.create_student('A4', name='سمية أحمد', parent_phone='0912777889').status_code, 201)

    def test_another_schools_student_is_not_a_repeat(self):
        other = School.objects.create(name='أخرى', slug='entry-other')
        Student._base_manager.create(school=other, student_code='X', name='سمية أحمد', parent_name='ولي', parent_phone='0912777888')
        self.assertEqual(self.create_student('A1', name='سمية أحمد', parent_phone='0912777888').status_code, 201)

    def test_a_student_of_another_stage_is_refused_without_naming_the_file(self):
        self.assertEqual(self.create_student('HID', name='سمية أحمد', parent_phone='0912777888').status_code, 201)
        with mock.patch('school.guardians.Student.objects') as hidden:
            hidden.values_list.return_value = []
            res = self.create_student('A2', name='سمية أحمد', parent_phone='0912777888')
        self.assertEqual(res.status_code, 400)
        self.assertNotIn('existing_student', res.data)
        self.assertNotIn('HID', str(res.data['error']))


class StudentImportTests(Fixture):
    """Many students from one Excel file: checked first, then saved whole or not at all."""

    HEAD = ['الاسم', 'الصف', 'الفصل', 'اسم ولي الأمر', 'رقم هاتف ولي الأمر', 'الكود', 'تاريخ الميلاد', 'الجنس', 'الرقم الوطني',
            'التخصص', 'ملاحظة']

    def row(self, name='طالب أول', grade=None, section=None, phone='0912345678', code=None, birth=None, gender=None,
            number=None, track=None):
        return [name, grade or self.g6.name, section, 'ولي الأمر', phone, code, birth, gender, number, track, None]

    def send(self, rows, client=None, save=False, head=None, raw=None):
        if raw is None:
            book = Workbook()
            book.active.append(['مدرسة تجريبية'])  # a title above the headings
            book.active.append(head or self.HEAD)
            for row in rows:
                book.active.append(row)
            out = io.BytesIO()
            book.save(out)
            raw = out.getvalue()
        return (client or self.client).post('/api/students/import_file/', {
            'file': SimpleUploadedFile('s.xlsx', raw), **({'save': 'true'} if save else {})}, format='multipart')

    def problems(self, *rows):
        res = self.send(rows, save=True)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertFalse(res.data['saved'])
        return {e['row']: ' '.join(e['messages']) for e in res.data['errors']}

    def test_a_student_who_joined_late(self):
        head = [*self.HEAD[:-1], 'تاريخ الالتحاق']
        self.client.patch('/api/late-joiners/', {'by_month': True}, format='json')
        res = self.send([[*self.row('أحمد علي')[:-1], '10/11/2025'], self.row('سارة علي', phone='0912000333')], save=True, head=head)
        self.assertTrue(res.data['saved'], res.data)
        self.assertEqual({e.student.name: (e.joined_on and e.joined_on.isoformat(), e.fee_months) for e in Enrollment.objects.all()},
                         {'أحمد علي': ('2025-11-10', 8), 'سارة علي': (None, None)})
        self.assertEqual([(c.subject, c.action) for c in ChangeLog.objects.order_by('pk')],
                         [('أحمد علي', 'import'), ('سارة علي', 'import')])
        res = self.send([[*self.row('منى علي', phone='0912000444')[:-1], '10/11/2020']], save=True, head=head)
        self.assertIn('خارج عام', res.data['errors'][0]['messages'][0])

    def test_a_second_guardian(self):
        head = [*self.HEAD[:-1], 'ولي الأمر الثاني', 'هاتف ولي الأمر الثاني']
        row = lambda name, phone, *second: [*self.row(name, phone=phone)[:-1], *second]
        res = self.send([row('أحمد علي', '0912000111', 'فاطمة (الأم)', 923456789), row('سارة علي', '0912000333', None, None)],
                        save=True, head=head)
        self.assertTrue(res.data['saved'], res.data)
        self.assertEqual({s.name: (s.parent2_name, s.parent2_phone) for s in Student.objects.all()},
                         {'أحمد علي': ('فاطمة (الأم)', '0923456789'), 'سارة علي': ('', '')})
        res = self.send([row('منى علي', '0912000444', 'خالها', None), row('هدى علي', '0912000555', 'خالها', '0912000555')],
                        save=True, head=head)
        self.assertFalse(res.data['saved'])
        self.assertIn('اكتب هاتف ولي الأمر الثاني', res.data['errors'][0]['messages'][0])
        self.assertIn('هاتف ولي الأمر نفسه', res.data['errors'][1]['messages'][0])

    def test_check_saves_nothing_then_save_enrolls_everyone(self):
        rows = [
            self.row('أحمد علي', section='أ', phone=912345678, birth=datetime.datetime(2015, 3, 25), gender='ذكر',
                     number=11990011223),
            self.row('سارة علي', section='أ', phone='٠٩١٢٣٤٥٦٧٨', birth='٢٥/٣/٢٠١٤', gender='انثى', code='K-7'),
            [None] * 11,
            self.row('منى عمر', grade='الصف ' + self.g8.name, track='علمي', phone='+249912000111'),
        ]
        res = self.send(rows)
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual((res.data['saved'], res.data['students'], res.data['errors']), (False, 3, []))
        self.assertEqual(res.data['new_sections'], [f'{self.g6.name} (أ)'])
        self.assertEqual(res.data['unused'], ['ملاحظة'])
        self.assertEqual(res.data['preview'][0]['parent_phone'], '0912345678')
        self.assertEqual((Student.objects.count(), Section.objects.count()), (0, 0))

        res = self.send(rows, save=True)
        self.assertTrue(res.data['saved'], res.data)
        first, second, third = (Student.objects.get(name=n) for n in ('أحمد علي', 'سارة علي', 'منى عمر'))
        self.assertEqual((first.student_code, first.parent_phone, first.id_number, first.gender, first.birth_date),
                         ('1001', '0912345678', '11990011223', 'm', datetime.date(2015, 3, 25)))
        self.assertEqual((second.student_code, second.parent_phone, second.gender, second.birth_date),
                         ('K-7', '0912345678', 'f', datetime.date(2014, 3, 25)))
        self.assertEqual(third.student_code, '1002')
        enrollment = first.enrollments.get()
        self.assertEqual((enrollment.academic_year, enrollment.section.name, enrollment.charges.count()), (self.y1, 'أ', 5))
        self.assertEqual(third.enrollments.get().specialization, 'Sci')
        self.assertEqual(Section.objects.count(), 1)

        # The same file again: everyone is already there, and nobody is added twice.
        again = self.send(rows, save=True).data
        self.assertEqual((again['saved'], again['error_count'], Student.objects.count()), (False, 3, 3))

    def test_one_wrong_row_saves_nobody(self):
        found = self.problems(
            self.row('سليم', section='ج'),
            self.row('ب', grade='صف غير موجود'),
            self.row('ج', phone='123'),
            self.row('د', birth='31/02/2015', gender='غير'),
            self.row('ه', track='علمي'),
            self.row(None),
            self.row('و', birth='01/01/2090'),
        )
        self.assertEqual(sorted(found), [4, 5, 6, 7, 8, 9])  # the row numbers seen in Excel
        for row, text in ((4, 'صف غير موجود'), (5, 'غير مكتمل'), (6, '31/02/2015'), (6, 'الجنس'), (7, 'تخصص'),
                          (8, 'اسم الطالب'), (9, 'تاريخ الميلاد')):
            self.assertIn(text, found[row])
        self.assertEqual((Student.objects.count(), Section.objects.count()), (0, 0))

    def test_repeats_in_the_file_and_the_school(self):
        self.student('77')
        Student.objects.update(name='أحمد عمر', id_number='555')
        found = self.problems(
            self.row('احمد عمر'),                          # 3: already in the school
            self.row('ب', code=77),                        # 4: its code
            self.row('ج', number='5-55'),                  # 5: its number
            self.row('د', code='9', number='600'), self.row('ه', code='٩'), self.row('و', number='600'),  # 6, 7, 8
            self.row('ز'), self.row('ز'),                  # 9, 10
        )
        self.assertEqual(sorted(found), [3, 4, 5, 7, 8, 10])
        self.assertIn('77', found[3])
        for row in (7, 8):
            self.assertIn('السطر 6', found[row])
        self.assertIn('السطر 9', found[10])

    def test_codes_continue_after_the_highest_number(self):
        self.student('2040')
        self.assertTrue(self.send([self.row('ا'), self.row('ب', code='2050'), self.row('ج')], save=True).data['saved'])
        self.assertEqual(set(Student.objects.values_list('student_code', flat=True)), {'2040', '2050', '2051', '2052'})

    def test_files_that_cannot_be_used(self):
        for res in (self.send([], raw=b'not a workbook'), self.send([], raw=b'\xd0\xcf\x11\xe0 old xls'),
                    self.send([]), self.send([self.row()], head=['عمود'] * 11),
                    self.client.post('/api/students/import_file/', {}, format='multipart')):
            self.assertEqual(res.status_code, 400)
            self.assertIn('error', res.data)
        with mock.patch('school.student_import.MAX_STUDENTS', 1):
            self.assertEqual(self.send([self.row('ا'), self.row('ب')]).status_code, 400)
        with mock.patch('school.student_import.MAX_UNPACKED', 10):
            self.assertEqual(self.send([self.row()]).status_code, 400)
        AcademicYear.objects.update(is_current=False)
        self.assertEqual(self.send([self.row()]).status_code, 400)

    def test_plan_limit_counts_the_whole_file(self):
        plan = Plan.objects.create(name='صغيرة', max_students=2)
        Subscription.objects.filter(school=self.school).update(plan=plan, complimentary=False, is_trial=False,
                                                               period_end=timezone.localdate() + datetime.timedelta(30))
        self.assertEqual(self.send([self.row(n) for n in 'ابج']).status_code, 400)
        self.assertTrue(self.send([self.row(n) for n in 'اب'], save=True).data['saved'])
        self.assertEqual(self.create_student('Z').status_code, 400)

    def test_roles_stages_and_schools(self):
        for role in (StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_ACADEMIC, StaffProfile.ROLE_TEACHER):
            client = self.make_user(role)[1]
            self.assertEqual(self.send([self.row()], client).status_code, 403)
            self.assertEqual(client.get('/api/students/import_template/').status_code, 403)
        self.student('S9', self.g8)
        Student.objects.update(name='سارة')
        manager, mgr = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        data = self.send([self.row('أ', grade=self.g8.name), self.row('سارة')], mgr).data
        self.assertEqual([e['row'] for e in data['errors']], [3, 4])
        self.assertNotIn('S9', str(data))  # a student of another stage is not described

        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        res = other.get('/api/students/import_template/')
        names = [r[0] for r in read_workbook(res)['القوائم'][1:] if r[0]]
        self.assertTrue(names)
        self.assertNotIn(self.g6.name, names)

    def test_template_and_exported_list_can_be_read_back(self):
        res = self.client.get('/api/students/import_template/')
        book = load_workbook(io.BytesIO(res.content))
        sheet = book['الطلاب']
        self.assertEqual(sheet.column_dimensions['G'].number_format, '@')
        heads = [c.value for c in sheet[1]]
        for heading, value in (('اسم الطالب *', 'أحمد'), ('الصف *', self.g7.name), ('ولي الأمر *', 'علي'),
                               ('هاتف ولي الأمر *', '0912345678')):
            sheet.cell(2, heads.index(heading) + 1, value)
        out = io.BytesIO()
        book.save(out)
        data = self.send([], raw=out.getvalue(), save=True).data
        self.assertTrue(data['saved'], data)
        self.assertEqual(data['unused'], [])
        exported = self.client.get('/api/students/export/').content
        Student.objects.update(name='غيره', student_code='X')
        self.assertTrue(self.send([], raw=exported, save=True).data['saved'])
        self.assertEqual(Student.objects.get(student_code='1001').enrollments.get().grade_level, self.g7)


class PendingTransferTests(Fixture):
    """A transfer the school has not seen in its account yet is recorded, but is not money."""

    URL = '/api/pending-transfers/'

    def hold(self, enrollment, amount=100000, client=None, **extra):
        data = {'enrollment_id': enrollment.pk, 'amount': amount, 'method': 'bankak', 'reference': 'T-1', **extra}
        return (client or self.client).post(self.URL, data, format='json')

    def waiting(self, client=None, **params):
        return (client or self.client).get(self.URL, params).data

    def test_waiting_is_not_paid_until_confirmed(self):
        student, e = self.student('W1')
        yesterday = timezone.localdate() - datetime.timedelta(days=1)
        res = self.hold(e, notes='من الأب', paid_on=yesterday.isoformat())
        self.assertEqual(res.status_code, 201, res.data)
        pk = res.data['transfer']['id']
        self.assertEqual((e.totals()['total_paid'], e.totals()['remaining']), (0, 500000))
        self.assertFalse(Receipt.objects.exists())
        finance = self.client.get('/api/dashboard/stats/').data['finance']
        self.assertEqual((finance['total_collected'], finance['waiting_transfers']), (0, {'count': 1, 'amount': 100000}))
        arrears = self.client.get('/api/reports/arrears/').data
        self.assertEqual((arrears['rows'][0]['remaining'], arrears['rows'][0]['waiting']), (500000, 100000))
        self.assertEqual(sum(f['waiting'] for f in arrears['families']), 100000)
        shown = self.client.get(f'/api/students/{student.pk}/').data['enrollments'][0]
        self.assertEqual(shown['pending_transfers'][0]['reference'], 'T-1')

        cashier, client = self.make_user(StaffProfile.ROLE_FINANCE, 'cashier')
        res = client.post(f'{self.URL}{pk}/confirm/')
        self.assertEqual(res.status_code, 200, res.data)
        payment = Payment.objects.get()
        self.assertEqual((payment.amount, payment.method, payment.reference, payment.notes, payment.received_by),
                         (100000, 'bankak', 'T-1', 'من الأب', cashier))
        self.assertEqual(timezone.localdate(payment.paid_at), yesterday)
        self.assertEqual(res.data['receipt']['remaining_amount'], '400000.00')
        self.assertEqual(self.waiting(), [])
        # A second click finds the same receipt.
        again = client.post(f'{self.URL}{pk}/confirm/')
        self.assertEqual((again.status_code, again.data['receipt']['id']), (200, res.data['receipt']['id']))
        self.assertEqual(Payment.objects.count(), 1)
        self.assertEqual(client.post(f'{self.URL}{pk}/reject/', {'reason': 'لا'}).status_code, 400)

    def test_rejected_stays_on_record_and_frees_the_number(self):
        _, e = self.student('W1')
        pk = self.hold(e).data['transfer']['id']
        self.assertEqual(self.client.post(f'{self.URL}{pk}/reject/', {'reason': ' '}).status_code, 400)
        self.assertEqual(self.client.post(f'{self.URL}{pk}/reject/', {'reason': 'ليس في الكشف'}).status_code, 200)
        self.assertEqual(self.waiting(), [])
        row = self.waiting(status='rejected')[0]
        self.assertEqual((row['reject_reason'], row['decided_by']), ('ليس في الكشف', 'admin'))
        self.assertEqual(self.client.post(f'{self.URL}{pk}/confirm/').status_code, 400)
        self.assertFalse(Payment.objects.exists())
        self.assertEqual(self.pay(e, 100000, method='bankak', reference='T-1').status_code, 201)

    def test_one_transfer_is_not_counted_twice(self):
        _, e = self.student('W1')
        _, other = self.student('W2')
        self.assertEqual(self.hold(e, reference='٧٧').status_code, 201)
        for res in (self.hold(other, reference='77'), self.pay(other, 5, method='bankak', reference='77')):
            self.assertEqual(res.status_code, 400)
            self.assertTrue(res.data['reference_used'])
            self.assertIn('Student W1', str(res.data['reference']))
        self.assertEqual(self.pay(e, 5, method='bankak', reference='88').status_code, 201)
        self.assertEqual(self.hold(other, reference='88').status_code, 400)
        # Brothers paid by one transfer: asked once, then both can be confirmed.
        self.assertEqual(self.hold(other, reference='77', allow_reused_reference=True).status_code, 201)
        for t in self.waiting():
            self.assertEqual(self.client.post(f"{self.URL}{t['id']}/confirm/").status_code, 200)

    def test_what_can_be_held(self):
        _, e = self.student('W1')
        tomorrow = (timezone.localdate() + datetime.timedelta(days=1)).isoformat()
        for bad in ({'method': 'cash'}, {'reference': ' '}, {'amount': 0}, {'amount': 500001}, {'paid_on': tomorrow}):
            self.assertEqual(self.hold(e, **bad).status_code, 400, bad)
        key = '7d0f3f0e-6f0c-4b57-9d58-0f2f1f0f6a11'
        self.assertEqual(self.hold(e, 400000, attempt=key).status_code, 201)
        again = self.hold(e, 400000, attempt=key)
        self.assertEqual((again.status_code, again.data['already_recorded']), (200, True))
        self.assertTrue(self.hold(e, 1000, attempt=key).data['attempt_used'])
        self.assertEqual(self.hold(e, 100001, reference='T-2').status_code, 400)  # 400,000 of the 500,000 is waiting
        self.assertEqual(self.hold(e, 100000, reference='T-2').status_code, 201)

    def test_balance_that_changed_while_waiting(self):
        student, e = self.student('W1')
        first = e.charges.get(installment_number=1)
        a = self.hold(e, charge_id=first.pk).data['transfer']['id']
        b = self.hold(e, 400000, reference='T-2').data['transfer']['id']
        self.pay(e, 100000)  # cash settles the first installment meanwhile
        res = self.client.post(f'{self.URL}{a}/confirm/')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['receipt']['allocations'][0]['description'], 'القسط 2')
        res = self.client.post(f'{self.URL}{b}/confirm/')  # more than what is left now
        self.assertEqual(res.status_code, 400)
        self.assertEqual(len(self.waiting()), 1)
        _, only = self.student('W3')
        self.hold(only, reference='T-3')
        self.assertEqual(self.client.delete(f'/api/students/{only.student_id}/').status_code, 409)

    def test_roles_stages_and_schools(self):
        _, e = self.student('W1', self.g8)
        pk = self.hold(e).data['transfer']['id']
        for role in (StaffProfile.ROLE_REGISTRAR, StaffProfile.ROLE_ACADEMIC, StaffProfile.ROLE_TEACHER):
            client = self.make_user(role)[1]
            self.assertEqual(client.get(self.URL).status_code, 403)
            self.assertEqual(client.post(f'{self.URL}{pk}/confirm/').status_code, 403)
        academic = APIClient()
        academic.force_authenticate(User.objects.get(username=StaffProfile.ROLE_ACADEMIC))
        self.assertNotIn('pending_transfers', academic.get(f'/api/students/{e.student_id}/').data['enrollments'][0])
        manager, limited = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        for client in (limited, other):
            self.assertEqual(self.waiting(client), [])
            self.assertEqual(client.post(f'{self.URL}{pk}/confirm/').status_code, 404)
            self.assertEqual(client.post(f'{self.URL}{pk}/reject/', {'reason': 'x'}).status_code, 404)
            self.assertEqual(self.hold(e, client=client, reference='T-9').status_code, 400)
        self.assertEqual(self.platform.get(self.URL).status_code, 403)


class PortalPendingTransferTests(PortalFixture):
    def test_parent_sees_it_apart_from_what_is_paid(self):
        e = self.s1.enrollments.get()
        paid = e.totals()['total_paid']
        res = self.client.post('/api/pending-transfers/', {
            'enrollment_id': e.pk, 'amount': 100000, 'method': 'bankak', 'reference': 'T-1'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        parent, _ = self.activate_portal(self.issue(self.s1))
        fees = parent.get(f'/api/portal/students/{self.s1.pk}/fees/').data['enrollment']
        self.assertEqual((fees['pending_transfers'][0]['amount'], fees['totals']['total_paid']), ('100000.00', f'{paid:.2f}'))
        self.client.post(f"/api/pending-transfers/{fees['pending_transfers'][0]['id']}/confirm/")
        fees = parent.get(f'/api/portal/students/{self.s1.pk}/fees/').data['enrollment']
        self.assertEqual((fees['pending_transfers'], fees['totals']['total_paid']), ([], f'{paid + 100000:.2f}'))


class CertificateCandidateTests(PortalFixture):
    """The certificate grade's list: missing papers, registration and seat numbers."""

    def setUp(self):
        super().setUp()
        _, self.a = self.student('C1', self.g8)
        _, self.b = self.student('C2', self.g8)

    def list(self, client=None, grade=None, **extra):
        return (client or self.client).get('/api/certificates/', {'grade': (grade or self.g8).pk, **extra})

    def save(self, *rows, client=None):
        return (client or self.client).post('/api/certificates/save/', {'students': [
            {'enrollment': e.pk, **values} for e, values in rows]}, format='json')

    def test_register_then_seat_numbers(self):
        rows = {r['code']: r for r in self.list().data['students']}
        self.assertEqual(rows['C1']['missing'], ['id_number', 'birth_date', 'gender', 'specialization'])
        self.assertTrue(rows['C1']['short_name'])
        self.assertIsNone(rows['C1']['registered_on'])
        today = timezone.localdate().isoformat()
        self.assertEqual(self.save((self.a, {'registered_on': today}), (self.b, {'registered_on': today})).status_code, 200)
        res = self.save((self.a, {'seat_number': ' ١٢ ٣٤ '}), (self.b, {'center': 'مدرسة النهضة'}))
        self.assertEqual(res.data, {'saved': 2})
        rows = {r['code']: r for r in self.list().data['students']}
        self.assertEqual((str(rows['C1']['registered_on']), rows['C1']['seat_number']), (today, '1234'))
        self.assertEqual((str(rows['C2']['registered_on']), rows['C2']['center']), (today, 'مدرسة النهضة'))
        shown = self.client.get(f'/api/students/{self.a.student_id}/').data['enrollments'][0]
        self.assertEqual(shown['certificate']['seat_number'], '1234')
        # Cleared: nothing is left of it.
        self.save((self.a, {'registered_on': None, 'seat_number': '', 'center': ''}))
        self.assertFalse(CertificateCandidate.objects.filter(enrollment=self.a).exists())

    def test_a_seat_number_belongs_to_one_student(self):
        self.save((self.a, {'seat_number': '10'}), (self.b, {'seat_number': '11'}))
        res = self.save((self.b, {'seat_number': '١٠'}))
        self.assertEqual(res.status_code, 400)
        self.assertIn('Student C1', res.data['error'])
        self.assertEqual(CertificateCandidate.objects.get(enrollment=self.b).seat_number, '11')
        # Two numbers entered the wrong way round are swapped in one save.
        self.assertEqual(self.save((self.a, {'seat_number': '11'}), (self.b, {'seat_number': '10'})).status_code, 200)
        _, primary = self.student('C3', self.g6)  # another certificate has its own numbers
        self.assertEqual(self.save((primary, {'seat_number': '10'})).status_code, 200)

    def test_refused_input(self):
        tomorrow = (timezone.localdate() + datetime.timedelta(days=1)).isoformat()
        for rows in ([(self.a, {'registered_on': tomorrow})], [(self.a, {'registered_on': 'x'})], [],
                     [(self.a, {'seat_number': '1'}), (self.a, {'seat_number': '2'})]):
            self.assertEqual(self.save(*rows).status_code, 400, rows)
        self.assertFalse(CertificateCandidate.objects.exists())
        for grade in ('', 'x', 999999):
            self.assertEqual(self.client.get('/api/certificates/', {'grade': grade}).status_code, 400)
        self.assertEqual(self.client.post('/api/certificates/save/', {'students': 'x'}, format='json').status_code, 400)

    def test_registration_holds_the_student_in_place(self):
        self.save((self.a, {'registered_on': timezone.localdate().isoformat()}))
        self.assertEqual(self.client.delete(f'/api/students/{self.a.student_id}/').status_code, 409)
        res = self.client.patch(f'/api/students/{self.a.student_id}/', {'grade_level': self.g7.pk}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('الشهادة', str(res.data))
        Enrollment.objects.filter(pk=self.b.pk).update(status=Enrollment.STATUS_WITHDRAWN)
        self.assertEqual([r['code'] for r in self.list().data['students']], ['C1'])

    def test_excel_file(self):
        Student.objects.filter(pk=self.a.student_id).update(id_number='0123', gender='f', birth_date='2009-05-01')
        self.save((self.a, {'seat_number': '0077'}))
        res = self.client.get('/api/certificates/export/', {'grade': self.g8.pk})
        rows = read_workbook(res)['مرشحو الشهادة']
        self.assertEqual(column(rows, 'رقم الوثيقة')[0], '0123')
        self.assertEqual(column(rows, 'رقم الجلوس')[0], '0077')
        self.assertEqual(column(rows, 'ينقصه')[0], 'التخصص')

    def test_roles_stages_and_schools(self):
        for role in (StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_TEACHER):
            client = self.make_user(role)[1]
            self.assertEqual(self.list(client).status_code, 403)
            self.assertEqual(self.save((self.a, {'seat_number': '1'}), client=client).status_code, 403)
        self.assertEqual(self.list(self.make_user(StaffProfile.ROLE_ACADEMIC)[1]).status_code, 200)
        manager, limited = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        for client in (limited, other):
            self.assertEqual(self.list(client).status_code, 400)
            self.assertEqual(client.get('/api/certificates/export/', {'grade': self.g8.pk}).status_code, 400)
            self.assertEqual(self.save((self.a, {'seat_number': '1'}), client=client).status_code, 400)
        self.assertEqual(self.platform.get('/api/certificates/').status_code, 403)

    def test_parent_sees_registration_and_seat_number(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        mine = lambda: next(s for s in parent.get('/api/portal/me/').data['students'] if s['id'] == self.s1.pk)
        self.assertIsNone(mine()['certificate'])
        self.save((self.s1.enrollments.get(), {'seat_number': '55', 'center': 'مركز بحري'}))
        self.assertEqual((mine()['certificate']['seat_number'], mine()['certificate']['center']), ('55', 'مركز بحري'))


class AttendanceTests(PortalFixture):
    """Daily registers, who may take them, and following up the absent."""

    def setUp(self):
        super().setUp()
        self.today = timezone.localdate()
        self.a1 = Section.objects.create(grade_level=self.g7, name='أ')
        self.b1 = Section.objects.create(grade_level=self.g7, name='ب')
        self.a, self.b, self.c = (self.student(code, self.g7)[1] for code in ('A1', 'A2', 'A3'))
        Enrollment.objects.filter(pk__in=[self.a.pk, self.b.pk]).update(section=self.a1)
        Enrollment.objects.filter(pk=self.c.pk).update(section=self.b1)
        self.teacher, self.teacher_client = self.make_user(StaffProfile.ROLE_TEACHER)
        TeacherAssignment.objects.create(user=self.teacher, grade_level=self.g7, section=self.a1,
                                         subject=Subject.objects.create(name='مادة الحضور'))

    def day(self, back=0):
        return (self.today - datetime.timedelta(days=back)).isoformat()

    def save(self, *rows, client=None, back=0):
        return (client or self.client).post('/api/attendance/save/', {'date': self.day(back), 'students': [
            {'enrollment': e.pk, 'status': status, **dict(zip(['was'], was))} for e, status, *was in rows]}, format='json')

    def overview(self, client=None, **params):
        return (client or self.client).get('/api/attendance/', params)

    def test_teacher_records_own_class_only(self):
        res = self.overview(self.teacher_client)
        self.assertEqual([(c['section_name'], c['students'], c['recorded']) for c in res.data['classes']], [('أ', 2, 0)])
        self.assertIsNone(res.data['absent'])
        res = self.save((self.a, 'present'), (self.b, 'absent'), client=self.teacher_client)
        self.assertEqual(res.data, {'saved': 2, 'kept': [], 'left_out': 0})
        row = self.overview(self.teacher_client).data['classes'][0]
        self.assertEqual((row['recorded'], row['absent'], row['late']), (2, 1, 0))
        self.assertEqual(self.save((self.c, 'absent'), client=self.teacher_client).status_code, 400)
        res = self.save((self.a, 'late'), (self.c, 'absent'), client=self.teacher_client)
        self.assertEqual((res.data['saved'], res.data['left_out']), (1, 1))
        self.assertFalse(Attendance.objects.filter(enrollment=self.c).exists())
        sheet = lambda section: self.teacher_client.get(
            '/api/attendance/sheet/', {'grade': self.g7.pk, 'section': section.pk})
        self.assertEqual([s['status'] for s in sheet(self.a1).data['students']], ['late', 'absent'])
        self.assertNotIn('0912345678', str(sheet(self.a1).data))
        self.assertEqual(sheet(self.b1).status_code, 400)
        pk = Attendance.objects.get(enrollment=self.b).pk
        for call in (lambda: self.teacher_client.post(f'/api/attendance/{pk}/follow_up/', {'contact': 'reached'}),
                     lambda: self.teacher_client.get('/api/attendance/export/')):
            self.assertEqual(call().status_code, 403)

    def test_days_that_may_be_recorded(self):
        self.assertEqual(self.save((self.a, 'present'), back=-1).status_code, 400)
        self.assertEqual(self.save((self.a, 'present'), back=(self.today - self.y1.start_date).days + 1).status_code, 400)
        self.assertEqual(self.save((self.a, 'present'), client=self.teacher_client, back=7).status_code, 200)
        self.assertEqual(self.save((self.a, 'absent'), client=self.teacher_client, back=8).status_code, 400)
        self.assertEqual(self.save((self.a, 'absent'), back=8).status_code, 200)
        self.assertEqual(self.overview(date='x').status_code, 400)
        for body in ({'date': self.day(), 'students': 'x'}, {'date': self.day(), 'students': []},
                     {'students': [{'enrollment': self.a.pk, 'status': 'present'}]},
                     {'date': self.day(), 'students': [{'enrollment': self.a.pk, 'status': 'gone'}]}):
            self.assertEqual(self.client.post('/api/attendance/save/', body, format='json').status_code, 400, body)
        self.assertEqual(self.save((self.a, 'late'), (self.a, 'absent')).status_code, 400)

    def test_a_late_upload_keeps_what_the_office_recorded(self):
        self.save((self.a, 'excused'))
        res = self.save((self.a, 'absent', None), (self.b, 'present', None), client=self.teacher_client)
        self.assertEqual((res.data['saved'], res.data['kept']), (1, ['Student A1']))
        self.assertEqual(Attendance.objects.get(enrollment=self.a).status, 'excused')
        # Sent twice, the same register changes nothing.
        self.assertEqual(self.save((self.b, 'present', None), client=self.teacher_client).data['kept'], [])
        self.assertEqual(self.save((self.a, 'late', 'excused'), client=self.teacher_client).data['saved'], 1)
        self.save((self.a, None), (self.b, None))
        self.assertFalse(Attendance.objects.exists())

    def test_absent_list_and_follow_up(self):
        for back, status in ((4, 'absent'), (3, 'present'), (2, 'excused'), (1, 'absent'), (0, 'absent')):
            self.save((self.a, status), (self.b, 'absent' if back == 0 else 'present'), back=back)
        rows = self.overview().data['absent']
        self.assertEqual([(r['code'], r['in_a_row'], r['total']) for r in rows], [('A1', 3, 4), ('A2', 1, 1)])
        self.assertEqual(rows[0]['parent_phone'], '0912345678')
        res = self.client.post(f"/api/attendance/{rows[0]['id']}/follow_up/",
                               {'contact': 'reached', 'note': 'مريض', 'status': 'excused'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        row = self.overview().data['absent'][0]
        self.assertEqual((row['status'], row['contact'], row['note'], row['contacted_by']),
                         ('excused', 'reached', 'مريض', self.client.handler._force_user.username))
        for body in ({'status': 'present'}, {'contact': 'x'}):
            self.assertEqual(self.client.post(f"/api/attendance/{row['id']}/follow_up/", body, format='json').status_code, 400)
        self.save((self.a, 'late'))
        self.assertEqual(self.client.post(f"/api/attendance/{row['id']}/follow_up/", {'note': 'x'}).status_code, 400)
        Enrollment.objects.filter(pk=self.b.pk).update(status=Enrollment.STATUS_WITHDRAWN)
        self.assertEqual(self.overview().data['absent'], [])

    def test_excel_file(self):
        self.save((self.a, 'present'), (self.b, 'late'), back=1)
        self.save((self.a, 'absent'), (self.b, 'present'))
        book = read_workbook(self.client.get('/api/attendance/export/'))
        rows = book['ملخص الحضور']
        self.assertEqual(column(rows, 'كود الطالب'), ['A1', 'A2'])
        self.assertEqual((column(rows, 'أيام مسجلة'), column(rows, 'غائب'), column(rows, 'متأخر')), ([2, 2], [1, 0], [0, 1]))
        self.assertEqual(column(book['الغياب والتأخر'], 'الحالة'), ['متأخر', 'غائب'])
        only_today = read_workbook(self.client.get('/api/attendance/export/', {'from': self.day(), 'to': self.day()}))
        self.assertEqual(column(only_today['ملخص الحضور'], 'أيام مسجلة'), [1, 1])
        self.assertEqual(self.client.get('/api/attendance/export/', {'from': self.day(), 'to': self.day(1)}).status_code, 400)

    def test_roles_stages_and_schools(self):
        self.save((self.a, 'absent'))
        pk = Attendance.objects.get().pk
        finance = self.make_user(StaffProfile.ROLE_FINANCE)[1]
        self.assertEqual(self.overview(finance).status_code, 403)
        self.assertEqual(self.save((self.a, 'present'), client=finance).status_code, 403)
        manager, limited = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        with_year = User.objects.get(username='nile_admin')
        nile = with_year.staff_profile.school
        AcademicYear._base_manager.filter(school=nile).delete()
        AcademicYear._base_manager.create(school=nile, name='n', start_date=self.y1.start_date,
                                          end_date=self.y1.end_date, is_current=True)
        other = APIClient()
        other.force_authenticate(with_year)
        for client in (limited, other):
            data = self.overview(client).data
            self.assertEqual((data['absent'], [c for c in data['classes'] if c['grade'] == self.g7.pk]), ([], []))
            self.assertEqual(client.get('/api/attendance/sheet/', {'grade': self.g7.pk, 'section': self.a1.pk}).status_code, 400)
            self.assertEqual(self.save((self.a, 'present'), client=client).status_code, 400)
            self.assertEqual(client.post(f'/api/attendance/{pk}/follow_up/', {'note': 'x'}).status_code, 400)
            self.assertEqual(column(read_workbook(client.get('/api/attendance/export/'))['ملخص الحضور'], 'كود الطالب'), [])
        self.assertEqual(self.overview(self.platform).status_code, 403)

    def test_student_page_and_parent_portal(self):
        parent, _ = self.activate_portal(self.issue(self.s1))
        mine = lambda: next(s for s in parent.get('/api/portal/me/').data['students'] if s['id'] == self.s1.pk)
        self.assertIsNone(mine()['attendance'])
        enrollment = self.s1.enrollments.get()
        self.save((enrollment, 'present'), back=1)
        self.save((enrollment, 'absent'))
        Attendance.objects.filter(status='absent').update(note='ملاحظة للإدارة')
        shown = mine()['attendance']
        self.assertEqual((shown['recorded'], shown['absent'], shown['today'], len(shown['last'])), (2, 1, 'absent', 1))
        self.assertNotIn('ملاحظة', str(shown))
        page = self.client.get(f'/api/students/{self.s1.pk}/').data['enrollments'][0]
        self.assertEqual(page['attendance']['absent'], 1)


class CashCountTests(Fixture):
    """What the box should hold follows from the last count and every cash entry made since."""

    def setUp(self):
        super().setUp()
        self.finance_user, self.finance = self.make_user(StaffProfile.ROLE_FINANCE)
        _, self.e = self.student('K1')
        self.rent = ExpenseCategory.objects.get(name='إيجار')

    def state(self, client=None):
        return (client or self.finance).get('/api/cash/').data

    def count(self, counted, client=None, **extra):
        data = {'counted': counted, 'expected': self.state()['expected'], **extra}
        return (client or self.finance).post('/api/cash/count/', data, format='json')

    def move(self, kind, amount, client=None, **extra):
        return (client or self.finance).post('/api/cash/move/', {'kind': kind, 'amount': amount, **extra}, format='json')

    def spend(self, amount, **extra):
        res = self.client.post('/api/expenses/', {
            'category': self.rent.pk, 'amount': amount, 'description': 'إيجار', 'spent_on': '2025-11-01', **extra}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['id']

    def test_first_count_is_the_starting_point(self):
        self.pay(self.e, 50000)
        self.assertEqual((self.state()['last'], self.state()['expected']), (None, None))
        res = self.count(70000)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual((res.data['expected'], res.data['difference']), (None, None))
        self.assertEqual(self.state()['expected'], '70000.00')

    def test_expected_counts_every_cash_entry_once(self):
        old = self.pay(self.e, 20000).data['payment']['id']
        self.count(20000)
        self.pay(self.e, 100000)
        self.pay(self.e, 30000, paid_on=(timezone.localdate() - datetime.timedelta(days=40)).isoformat())  # typed in today for an earlier day
        self.pay(self.e, 40000, method='bankak', reference='B-1')
        self.spend(15000)
        self.spend(9000, method='bankak', reference='B-2')
        ahmed = Employee.objects.create(name='أحمد', base_salary=30000)
        self.finance.post('/api/salary-advances/', {
            'employee': ahmed.pk, 'amount': 5000, 'monthly_deduction': 5000, 'given_on': '2025-09-15'}, format='json')
        self.move('bank_in', 25000)
        self.move('owner_out', 60000)
        run = self.finance.post('/api/payroll-runs/', {'year': 2025, 'month': 10}, format='json').data['id']
        self.client.post(f'/api/payroll-runs/{run}/approve/')
        self.assertEqual(self.client.post(f'/api/payroll-runs/{run}/pay/', {'paid_on': '2025-11-01'}, format='json').status_code, 200)
        state = self.state()
        self.assertEqual(state['moved'], {
            'fees': '130000.00', 'transfers': '40000.00', 'expenses': '15000.00', 'advances': '5000.00',
            'salaries': '25000.00', 'exam_fees': '0.00', 'moved_in': '25000.00', 'moved_out': '60000.00'})
        self.assertEqual(state['expected'], '70000.00')  # 20,000 + 130,000 + 25,000 - 15,000 - 5,000 - 25,000 - 60,000
        self.assertEqual(self.count(70000).data['difference'], '0.00')
        # A receipt from before the count, voided after it: the money went back to the family.
        self.client.post(f'/api/payments/{old}/void/', {'reason': 'خطأ'}, format='json')
        self.assertEqual((self.state()['expected'], self.state()['moved']['fees']), ('50000.00', '-20000.00'))

    def test_difference_needs_a_reason_and_carries_on_from_what_was_counted(self):
        self.count(0)
        self.pay(self.e, 100000)
        self.assertEqual(self.count(95000).status_code, 400)
        res = self.count(95000, note='غير معروف')
        self.assertEqual((res.data['difference'], res.data['opening'], res.data['counted_by']),
                         ('-5000.00', '0.00', self.finance_user.username))
        self.assertEqual(self.state()['expected'], '95000.00')
        for counted in (-1, 'x', ''):
            self.assertEqual(self.count(counted, note='x').status_code, 400)

    def test_books_moved_after_the_comparison(self):
        self.count(0)
        seen = self.state()['expected']
        self.pay(self.e, 100000)
        res = self.count(0, expected=seen)
        self.assertEqual(res.status_code, 400)
        self.assertIn('changed', res.data)
        self.assertEqual(CashCount.objects.count(), 1)

    def test_moves(self):
        self.count(100000)
        key = '7f0c2a52-9d0e-4b36-8f0a-2f2f0a5d7a11'
        first = self.move('bank_out', 40000, attempt=key)
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.move('bank_out', 40000, attempt=key).data['id'], first.data['id'])  # a retry
        self.assertEqual(self.state()['expected'], '60000.00')
        for kind, amount in (('bank_out', 0), ('bank_out', -5), ('gone', 5), ('other_in', 5)):
            self.assertEqual(self.move(kind, amount).status_code, 400, kind)
        url = f"/api/cash/{first.data['id']}/void_move/"
        self.assertEqual(self.finance.post(url, {'reason': 'x'}).status_code, 403)
        self.assertEqual(self.client.post(url, {}).status_code, 400)
        self.assertEqual(self.client.post(url, {'reason': 'لم يُودع'}).status_code, 200)
        self.assertEqual(self.client.post(url, {'reason': 'x'}).status_code, 400)
        self.assertEqual(self.state()['expected'], '100000.00')
        self.count(100000)
        self.assertEqual(self.state()['moves'], [])

    def test_only_the_last_count_is_voided(self):
        first = self.count(10000).data['id']
        second = self.count(9000, note='x').data['id']
        void = lambda pk, client=None: (client or self.client).post(f'/api/cash/{pk}/void_count/', {'reason': 'خطأ في العدّ'})
        self.assertEqual(void(second, self.finance).status_code, 403)
        self.assertEqual(void(first).status_code, 400)
        self.assertEqual(void(second).status_code, 200)
        state = self.state()
        self.assertEqual((state['expected'], state['last']['id'], len(state['counts'])), ('10000.00', first, 2))

    def test_excel_file(self):
        self.count(0)
        self.pay(self.e, 50000)
        self.move('bank_out', 20000, note='إيصال 9')
        self.count(29000, note='غير معروف')
        book = read_workbook(self.finance.get('/api/cash/export/'))
        rows = book['عدّ النقد']
        self.assertEqual((column(rows, 'المتوقع')[0], column(rows, 'المعدود')[0], column(rows, 'الفرق')[0]), (30000, 29000, -1000))
        self.assertEqual((column(rows, 'رسوم نقدية')[0], column(rows, 'أُخرج من الصندوق')[0]), (50000, 20000))
        self.assertEqual(column(book['حركات الصندوق'], 'إخراج'), [20000])

    def test_roles_stages_and_schools(self):
        for role in (StaffProfile.ROLE_REGISTRAR, StaffProfile.ROLE_ACADEMIC, StaffProfile.ROLE_TEACHER):
            self.assertEqual(self.make_user(role)[1].get('/api/cash/').status_code, 403)
        manager, limited = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        self.assertEqual(limited.get('/api/cash/').status_code, 403)
        self.assertEqual(self.platform.get('/api/cash/').status_code, 403)
        self.count(0)
        self.pay(self.e, 100000)
        move = self.move('bank_out', 1000).data['id']
        # One box: looking at another stage does not change what it should hold.
        res = self.client.get('/api/cash/', HTTP_X_STAGE=str(self.g8.school_stage_id))
        self.assertEqual(res.data['expected'], '99000.00')
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        state = other.get('/api/cash/').data
        self.assertEqual((state['last'], state['counts'], state['moves']), (None, [], []))
        self.assertEqual(other.post(f'/api/cash/{move}/void_move/', {'reason': 'x'}).status_code, 400)
        self.assertEqual(other.post(f'/api/cash/{CashCount.objects.get().pk}/void_count/', {'reason': 'x'}).status_code, 400)
        self.assertEqual(column(read_workbook(other.get('/api/cash/export/'))['حركات الصندوق'], 'إخراج'), [])
        self.assertIsNone(CashMove.objects.get(pk=move).voided_at)


class StudentLetterTests(ExamFixture):
    """Transfer certificates and enrolment letters keep what they said, and a transfer can be taken back."""

    def setUp(self):
        super().setUp()
        _, self.registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)

    def issue(self, kind='transfer', student=None, client=None, **extra):
        return (client or self.registrar).post(
            '/api/letters/', {'student': (student or self.sci).pk, 'kind': kind, **extra}, format='json')

    def paper(self, pk, client=None):
        return (client or self.registrar).get(f'/api/letters/{pk}/')

    def void(self, pk, client=None, reason='خطأ'):
        return (client or self.client).post(f'/api/letters/{pk}/void/', {'reason': reason}, format='json')

    def publish(self):
        exam, ar, ma, ph = self.exam()
        self.fill(exam, ar, ma, ph)
        for step in ('submit', 'approve', 'publish'):
            self.client.post(f'/api/exams/{exam.pk}/transition/', {'action': step}, format='json')

    def test_transfer_records_the_move_and_carries_the_results(self):
        self.publish()
        res = self.issue(addressed_to='مدرسة النهضة', note='انتقال الأسرة')
        self.assertEqual(res.status_code, 201, res.data)
        self.e_sci.refresh_from_db()
        self.assertEqual(self.e_sci.status, Enrollment.STATUS_TRANSFERRED)
        self.assertIn('شهادة نقل رقم 1 إلى مدرسة النهضة', self.e_sci.notes)
        data = self.paper(res.data['id']).data['data']
        self.assertEqual(data['years'], [{
            'year': self.y1.name, 'class_name': self.g8.name, 'track': 'علمي', 'status': 'محوَّل لمدرسة أخرى',
            'result': {'exam': 'نهائي', 'percentage': '80.00', 'outcome': 'passed'}}])
        self.assertNotIn('remaining', data)  # a debt is written only when asked for
        # The marks stay readable after the student left, without a rank.
        card = self.client.get(f'/api/students/{self.sci.pk}/report-card/?year={self.y1.pk}').data
        self.assertEqual((card['exams'][0]['percentage'], card['exams'][0]['rank']), ('80.00', None))
        again = self.issue()
        self.assertEqual(again.status_code, 400)
        self.assertIn('رقم 1', again.data['error'])

    def test_an_exam_after_the_student_left_is_not_shown(self):
        self.issue()
        exam, ar, ma, _ = self.exam()
        self.save(exam, [(ar, self.e_lit, {'score': 60}), (ma, self.e_lit, {'score': 30})])
        for step in ('submit', 'approve', 'publish'):
            self.client.post(f'/api/exams/{exam.pk}/transition/', {'action': step}, format='json')
        card = self.client.get(f'/api/students/{self.sci.pk}/report-card/?year={self.y1.pk}').data
        self.assertEqual(card['exams'], [])

    def test_a_paper_keeps_what_it_said(self):
        pk = self.issue('enrolment', addressed_to='السفارة').data['id']
        self.sci.name = 'اسم آخر'
        self.sci.save()
        self.assertEqual(self.paper(pk).data['data']['student']['name'], self.paper(pk).data['student_name'])
        self.assertNotEqual(self.paper(pk).data['student_name'], 'اسم آخر')

    def test_enrolment_letter_only_while_enrolled(self):
        first = self.issue('enrolment')
        self.assertEqual((first.status_code, first.data['number'], first.data['left_on']), (201, 1, None))
        self.assertEqual(self.issue('enrolment', addressed_to='البنك').data['number'], 2)
        self.e_sci.refresh_from_db()
        self.assertEqual(self.e_sci.status, Enrollment.STATUS_ACTIVE)
        self.assertEqual(self.issue().data['number'], 3)
        self.assertEqual(self.issue('enrolment').status_code, 400)

    def test_void_puts_the_student_back(self):
        pk = self.issue().data['id']
        self.assertEqual(self.void(pk, self.registrar).status_code, 403)
        self.assertEqual(self.void(pk, reason=' ').status_code, 400)
        self.assertEqual(self.void(pk).status_code, 200)
        self.assertEqual(self.void(pk).status_code, 400)
        self.e_sci.refresh_from_db()
        self.assertEqual(self.e_sci.status, Enrollment.STATUS_ACTIVE)
        self.assertEqual(self.issue().data['number'], 2)  # numbers are never used twice

    def test_a_transfer_recorded_before_the_paper_stays_after_voiding_it(self):
        self.client.post(f'/api/enrollments/{self.e_sci.pk}/close/', {'decision': 'transferred'}, format='json')
        res = self.issue()
        self.assertEqual((res.status_code, res.data['closed_enrollment']), (201, False))
        self.void(res.data['id'])
        self.e_sci.refresh_from_db()
        self.assertEqual(self.e_sci.status, Enrollment.STATUS_TRANSFERRED)

    def test_dates_and_fees(self):
        tomorrow = timezone.localdate() + datetime.timedelta(days=1)
        for day in (tomorrow, self.y1.start_date - datetime.timedelta(days=1)):
            res = self.issue(left_on=day.isoformat())
            self.assertEqual(res.status_code, 400, day)
            self.assertIn('left_on', res.data)
        self.e_sci.refresh_from_db()
        self.assertEqual(self.e_sci.status, Enrollment.STATUS_ACTIVE)  # a refused paper changes nothing
        owed = self.e_sci.totals()['remaining']
        self.assertGreater(owed, 0)
        res = self.issue(with_fees=True)
        self.assertEqual(Decimal(self.paper(res.data['id']).data['data']['remaining']), owed)

    def test_a_registered_candidate_stays_on_the_certificate_list(self):
        self.client.post('/api/certificates/save/', {'students': [
            {'enrollment': self.e_sci.pk, 'registered_on': timezone.localdate().isoformat()}]}, format='json')
        res = self.issue()
        self.assertEqual(self.paper(res.data['id']).data['data']['certificate']['registered_on'], timezone.localdate().isoformat())
        self.issue(student=self.lit)
        rows = self.client.get('/api/certificates/', {'grade': self.g8.pk}).data['students']
        self.assertEqual([(r['code'], r['transferred']) for r in rows], [('SCI', True)])

    def test_register_and_excel(self):
        self.issue(addressed_to='مدرسة النهضة')
        self.issue('enrolment', self.lit)
        self.client.post(f'/api/enrollments/{self.e_lit.pk}/close/', {'decision': 'transferred'}, format='json')
        self.assertEqual([x['number'] for x in self.registrar.get('/api/letters/').data], [2, 1])
        self.assertEqual(self.registrar.get('/api/letters/', {'year': self.y2.pk}).data, [])
        self.assertEqual([x['number'] for x in self.registrar.get('/api/letters/', {'student': self.lit.pk}).data], [2])
        book = read_workbook(self.registrar.get('/api/letters/export/'))
        gone = book['المحوَّلون']
        self.assertEqual(dict(zip(column(gone, 'كود الطالب'), column(gone, 'رقم شهادة النقل'))), {'SCI': 1, 'LIT': 'لم تصدر'})
        self.assertEqual(column(book['كل ما صدر'], 'الرقم'), [2, 1])

    def test_a_student_with_a_letter_is_not_deleted(self):
        self.issue('enrolment')
        self.assertEqual(self.client.delete(f'/api/students/{self.sci.pk}/').status_code, 409)

    def test_a_file_that_spans_two_stages(self):
        child, old = self.student('SPAN', self.g6)
        old.status = Enrollment.STATUS_GRADUATED
        old.save()
        Enrollment.objects.create(student=child, academic_year=self.y2, grade_level=self.g8)
        primary, primary_client = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        primary.staff_profile.stages.set([self.g6.school_stage])
        secondary, secondary_client = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'secondary-head')
        secondary.staff_profile.stages.set([self.g8.school_stage])
        self.assertEqual(self.issue(student=child, client=primary_client).status_code, 400)
        self.assertIn('with_fees', self.issue(student=child, client=secondary_client, with_fees=True).data)
        res = self.issue(student=child, client=secondary_client)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(len(self.paper(res.data['id'], secondary_client).data['data']['years']), 2)
        self.assertEqual(self.paper(res.data['id'], primary_client).status_code, 400)

    def test_roles_and_schools(self):
        pk = self.issue().data['id']
        for role in (StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_ACADEMIC, StaffProfile.ROLE_TEACHER):
            self.assertEqual(self.make_user(role)[1].get('/api/letters/').status_code, 403)
        self.assertEqual(self.platform.get('/api/letters/').status_code, 403)
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(self.paper(pk, other).status_code, 400)
        self.assertEqual(self.void(pk, other).status_code, 400)
        self.assertEqual(self.issue('enrolment', self.lit, other).status_code, 400)
        self.assertEqual(other.get('/api/letters/', {'student': self.sci.pk}).status_code, 400)
        self.assertIsNone(StudentLetter.objects.get(pk=pk).voided_at)


class JoiningDateTests(Fixture):
    """A student who joins late: no instalment before they came, and tuition by month when the owner chose so."""

    def setUp(self):
        super().setUp()
        FeePlanItem.objects.filter(plan__grade_level=self.g6, plan__academic_year=self.y1).delete()
        plan = FeePlan.objects.get(grade_level=self.g6, academic_year=self.y1)
        for kind, name, n, amount, due in (
                ('tuition', 'القسط 1', 1, 100000, '2025-09-01'), ('tuition', 'القسط 2', 2, 200000, '2026-02-01'),
                ('books', 'الكتب', None, 30000, '2025-09-01')):
            FeePlanItem.objects.create(plan=plan, kind=kind, description=name, installment_number=n, amount=amount, due_date=due)
        _, self.registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)

    def add(self, code='L1', client=None, **extra):
        res = (client or self.registrar).post('/api/students/', {
            'student_code': code, 'name': f'طالب {code}', 'parent_name': 'و', 'parent_phone': '0912345678',
            'grade_level': self.g6.pk, **extra}, format='json')
        return Enrollment.objects.get(student__student_code=code) if res.status_code == 201 else res

    def by_month(self):
        self.assertEqual(self.client.patch('/api/late-joiners/', {'by_month': True}, format='json').data, {'by_month': True})

    def charges(self, e):
        return [(int(c.amount), str(c.due_date)) for c in e.charges.order_by('description')]

    def join(self, e, client=None, **data):
        return (client or self.client).post(f'/api/enrollments/{e.pk}/joining/', data, format='json')

    def test_a_usual_student_is_billed_as_before(self):
        self.by_month()
        e = self.add()
        self.assertIsNone(e.joined_on)
        self.assertEqual(self.charges(e), [(100000, '2025-09-01'), (200000, '2026-02-01'), (30000, '2025-09-01')])
        self.assertFalse(e.charges.exclude(plan_amount=None, plan_due_date=None).exists())

    def test_without_the_choice_only_the_due_dates_move(self):
        e = self.add(joined_on='2025-11-10')
        self.assertEqual(self.charges(e), [(100000, '2025-11-10'), (200000, '2026-02-01'), (30000, '2025-11-10')])
        self.assertIsNone(e.fee_months)

    def test_by_month_reduces_tuition_only(self):
        self.by_month()
        e = self.add(joined_on='2025-11-10')
        self.assertEqual((e.fee_months, e.year_months), (8, 12))
        self.assertEqual(self.charges(e), [(66700, '2025-11-10'), (133300, '2026-02-01'), (30000, '2025-11-10')])
        first = next(c for c in self.client.get(f'/api/enrollments/{e.pk}/').data['charges'] if c['installment_number'] == 1)
        self.assertEqual((first['plan_amount'], first['plan_due_date']), ('100000.00', '2025-09-01'))

    def test_enrolling_an_old_student_and_a_later_plan(self):
        self.by_month()
        student = self.add().student
        res = self.registrar.post('/api/enrollments/', {
            'student': student.pk, 'academic_year': self.y2.pk, 'grade_level': self.g7.pk,
            'joined_on': self.y2.end_date.isoformat()}, format='json')
        self.assertEqual((res.status_code, res.data['fee_months']), (201, 1))
        # Charges issued after the student was enrolled follow the same terms.
        late = self.add('L2', joined_on='2025-11-10')
        wanted = self.charges(late)
        late.charges.all().delete()
        self.client.post(f"/api/fee-plans/{FeePlan.objects.get(grade_level=self.g6, academic_year=self.y1).pk}/apply/")
        self.assertEqual(self.charges(late), wanted)

    def test_dates_outside_the_year(self):
        for day in (self.y1.start_date - datetime.timedelta(days=1), self.y1.end_date + datetime.timedelta(days=1)):
            res = self.add(joined_on=day.isoformat())
            self.assertEqual((res.status_code, 'joined_on' in res.data), (400, True))
        self.assertFalse(Student.objects.filter(student_code='L1').exists())

    def test_changed_later_and_back(self):
        e = self.add()
        shown = self.join(e, joined_on='2025-11-10', preview=True)
        self.assertEqual(shown.status_code, 200, shown.data)
        self.assertEqual((shown.data['before'], sorted(int(c['before']['net']) for c in shown.data['charges'])), (330000, [30000, 100000, 200000]))
        self.assertEqual(self.charges(e)[0], (100000, '2025-09-01'))  # nothing saved
        self.join(e, joined_on='2025-11-10', months=6)
        e.refresh_from_db()
        self.assertEqual(self.charges(e), [(50000, '2025-11-10'), (100000, '2026-02-01'), (30000, '2025-11-10')])
        self.join(e, joined_on='2025-11-10', months=3)  # worked out from the plan again, not from the half
        self.assertEqual(self.charges(e)[0][0], 25000)
        self.assertEqual(self.join(e, joined_on='2025-11-10', months=0).status_code, 400)
        self.assertEqual(self.join(e, joined_on='2025-11-10', months=13).status_code, 400)
        self.join(e, joined_on=None)
        e.refresh_from_db()
        self.assertEqual((e.joined_on, e.fee_months), (None, None))
        self.assertEqual(self.charges(e), [(100000, '2025-09-01'), (200000, '2026-02-01'), (30000, '2025-09-01')])

    def test_discounts_keep_their_share(self):
        e = self.add()
        self.client.post(f'/api/enrollments/{e.pk}/discount/', {'percent': 10, 'reason': 'إخوة'}, format='json')
        self.join(e, joined_on='2025-11-10', months=6)
        self.assertEqual(e.totals()['total_charges'], 45000 + 90000 + 30000)
        # A discount given after the date is a part of what is left, not of the whole year.
        self.client.post(f'/api/enrollments/{e.pk}/discount/', {'percent': 20, 'reason': 'إخوة'}, format='json')
        self.assertEqual(e.totals()['total_charges'], 40000 + 80000 + 30000)

    def test_an_instalment_paid_beyond_its_new_amount(self):
        e = self.add()
        self.pay(e, 100000)
        res = self.join(e, joined_on='2025-11-10', months=6)
        self.assertEqual(res.status_code, 400)
        self.assertIn('دُفع من', res.data['error'])
        e.refresh_from_db()
        self.assertIsNone(e.joined_on)
        self.assertEqual(self.join(e, joined_on='2025-11-10', months=None).status_code, 200)  # the date alone

    def test_who_may_and_other_schools(self):
        e = self.add()
        _, finance = self.make_user(StaffProfile.ROLE_FINANCE)
        for client in (self.registrar, finance):
            self.assertEqual(self.join(e, client, joined_on='2025-11-10').status_code, 403)
            self.assertEqual(client.patch('/api/late-joiners/', {'by_month': True}, format='json').status_code, 403)
        manager, limited = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'primary-head')
        manager.staff_profile.stages.set([self.g6.school_stage])
        self.assertEqual(limited.patch('/api/late-joiners/', {'by_month': True}, format='json').status_code, 403)
        self.assertEqual(self.join(e, limited, joined_on='2025-11-10').status_code, 200)
        manager.staff_profile.stages.set([self.g8.school_stage])
        self.assertEqual(self.join(e, limited, joined_on='2025-11-10').status_code, 404)
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(self.join(e, other, joined_on='2025-11-10').status_code, 404)
        other.patch('/api/late-joiners/', {'by_month': True}, format='json')
        self.assertEqual(self.registrar.get('/api/late-joiners/').data, {'by_month': False})
        self.assertEqual(self.platform.get('/api/late-joiners/').status_code, 403)

    def test_a_left_student_and_a_hand_set_amount(self):
        e = self.add()
        self.join(e, joined_on='2025-11-10', months=6)
        charge = e.charges.get(installment_number=1)
        self.client.patch(f'/api/charges/{charge.pk}/', {'amount': 60000}, format='json')
        charge.refresh_from_db()
        self.assertEqual((charge.amount, charge.plan_amount), (60000, None))
        self.client.post(f'/api/enrollments/{e.pk}/close/', {'decision': 'withdrawn'}, format='json')
        self.assertEqual(self.join(e, joined_on=None).status_code, 400)


class ExamFeeTests(Fixture):
    """Exam fees: owed and receipted like any charge, never the school's income, and handed on to the authority."""

    def setUp(self):
        super().setUp()
        self.finance_user, self.finance = self.make_user(StaffProfile.ROLE_FINANCE)
        (_, self.a), (_, self.b) = self.student('E1', self.g6), self.student('E2', self.g6)

    def call(self, name, client=None, **data):
        return (client or self.client).post(f'/api/exam-fees/{name}/', {'grade': self.g6.pk, **data}, format='json')

    def issue(self, amount=40000, **data):
        res = self.call('issue', self.finance, amount=amount, due_date='2026-01-15', **data)
        self.assertEqual(res.status_code, 200, res.data)
        return res.data['issued']

    def pay_fee(self, enrollment, amount, **extra):
        res = self.finance.post('/api/payments/', {
            'enrollment_id': enrollment.pk, 'amount': amount, 'method': 'cash',
            'charge_id': enrollment.charges.get(kind='exam').pk, **extra}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return Payment.objects.latest('pk')

    def remit(self, client=None, **data):
        return (client or self.finance).post('/api/exam-fees/remit/', {
            'grade_level': self.g6.pk, 'amount': 30000, 'paid_to': 'إدارة الامتحانات', 'method': 'cash',
            'paid_on': timezone.localdate().isoformat(), **data}, format='json')

    def row(self, client=None):
        return next((r for r in (client or self.client).get('/api/exam-fees/').data['grades'] if r['grade'] == self.g6.pk), None)

    def test_issue_once_to_every_enrolled_student(self):
        self.assertIsNone(self.row())
        _, gone = self.student('E3', self.g6)
        self.client.post(f'/api/enrollments/{gone.pk}/close/', {'decision': 'withdrawn'}, format='json')
        self.assertEqual((self.issue(), self.issue()), (2, 0))
        charge = self.a.charges.get(kind='exam')
        self.assertEqual((charge.amount, str(charge.due_date), gone.charges.filter(kind='exam').count()), (40000, '2026-01-15', 0))
        _, late = self.student('E4', self.g6)
        listed = self.finance.get('/api/exam-fees/students/', {'grade': self.g6.pk}).data['students']
        self.assertEqual([(r['code'], r['fee']) for r in listed], [('E1', '40000.00'), ('E2', '40000.00'), ('E4', None)])
        self.assertEqual(self.issue(), 1)
        self.assertEqual(self.call('issue', amount=0).status_code, 400)

    def test_figures_and_what_is_held(self):
        self.issue()
        self.pay_fee(self.a, 40000)
        self.pay_fee(self.b, 10000)
        self.assertEqual(self.row(), {
            'grade': self.g6.pk, 'name': self.g6.name, 'students': 2, 'settled': 1, 'billed': '80000.00',
            'collected': '50000.00', 'remitted': '0.00', 'held': '50000.00'})
        self.assertEqual(self.remit().status_code, 201)
        self.assertEqual(self.row()['held'], '20000.00')
        self.remit(amount=50000)  # the deadline came before the last family paid
        self.assertEqual(self.row()['held'], '-30000.00')

    def test_never_the_schools_income(self):
        today = timezone.localdate()
        AcademicYear.objects.filter(pk=self.y1.pk).update(
            start_date=today - datetime.timedelta(days=100), end_date=today + datetime.timedelta(days=200))
        self.issue()
        self.pay(self.a, 100000, client=self.finance)
        self.pay_fee(self.a, 40000)
        self.remit()
        summary = self.finance.get('/api/reports/cash-summary/').data
        self.assertEqual((summary['totals']['income'], summary['totals']['expenses'], summary['totals']['net']),
                         ('100000.00', '0.00', '100000.00'))
        self.assertEqual(summary['months'][0]['income'], '100000.00')
        self.assertEqual(summary['exam'], {'collected': '40000.00', 'remitted': '30000.00', 'held': '10000.00'})
        stages = self.finance.get('/api/reports/stages/').data['totals']
        self.assertEqual((stages['billed'], stages['collected'], stages['outstanding']),
                         ('1000000.00', '100000.00', '900000.00'))
        home = self.finance.get('/api/dashboard/stats/').data['finance']
        self.assertEqual((home['total_collected'], home['exam_collected']), (100000, 40000))
        self.assertEqual(home['total_outstanding'], 940000)  # families do owe the rest of it
        receipts = self.finance.get('/api/receipts/summary/').data
        self.assertEqual((receipts['total'], receipts['exam']), (140000, 40000))
        self.assertEqual(self.client.get('/api/my-schools/').data[0]['collected'], 100000)

    def test_a_voided_payment_leaves_the_trust(self):
        self.issue()
        payment = self.pay_fee(self.a, 40000)
        self.client.post(f'/api/payments/{payment.pk}/void/', {'reason': 'خطأ'}, format='json')
        self.assertEqual((self.row()['collected'], self.finance.get('/api/receipts/summary/').data['exam']), ('0.00', 0))

    def test_handing_over_leaves_the_cash_box(self):
        self.issue()
        self.finance.post('/api/cash/count/', {'counted': 0, 'expected': None}, format='json')
        self.pay_fee(self.a, 40000)
        record = self.remit().data
        self.remit(amount=5000, method='bankak', reference='778899')  # not from the box
        box = self.finance.get('/api/cash/').data
        self.assertEqual((box['expected'], box['moved']['exam_fees']), ('10000.00', '30000.00'))
        self.assertEqual(self.finance.post(f"/api/exam-fees/{record['id']}/void/", {'reason': 'x'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f"/api/exam-fees/{record['id']}/void/", {}, format='json').status_code, 400)
        self.assertEqual(self.client.post(f"/api/exam-fees/{record['id']}/void/", {'reason': 'مكرر'}, format='json').status_code, 200)
        self.assertEqual(self.finance.get('/api/cash/').data['expected'], '40000.00')
        self.assertEqual(self.row()['remitted'], '5000.00')

    def test_remittance_checks(self):
        today = timezone.localdate()
        for bad in ({'amount': 0}, {'paid_to': ''}, {'method': 'bankak'}, {'grade_level': None},
                    {'paid_on': (today + datetime.timedelta(days=1)).isoformat()},
                    {'paid_on': (today - datetime.timedelta(days=500)).isoformat()}):
            self.assertEqual(self.remit(**bad).status_code, 400, bad)
        key = str(uuid.uuid4())
        self.assertEqual(self.remit(attempt=key).data['id'], self.remit(attempt=key).data['id'])
        self.assertEqual(self.row()['remitted'], '30000.00')

    def test_take_back_a_wrong_amount(self):
        self.issue(4000)
        self.pay_fee(self.a, 1000)
        self.assertEqual(self.call('withdraw', self.finance).status_code, 403)
        self.assertEqual(self.call('withdraw').data, {'withdrawn': 1})
        self.assertEqual((self.a.charges.filter(kind='exam').count(), self.b.charges.filter(kind='exam').count()), (1, 0))
        self.assertEqual(self.b.charges.count(), self.a.charges.count() - 1)  # the other fees stay

    def test_fees_entered_before_as_another_kind(self):
        charge = Charge.objects.create(enrollment=self.a, kind='other', description='رسوم الامتحان', amount=40000)
        Charge.objects.create(enrollment=self.a, kind='tuition', description='القسط 3 والامتحان', amount=90000)
        self.pay(self.a, 40000, client=self.finance, charge_id=charge.pk)
        found = self.finance.get('/api/exam-fees/students/', {'grade': self.g6.pk}).data['lookalikes']
        self.assertEqual(found, [{'description': 'رسوم الامتحان', 'students': 1}])
        self.assertEqual(self.call('convert', self.finance, description='رسوم الامتحان').status_code, 403)
        self.assertEqual(self.call('convert', description='القسط 3 والامتحان').data, {'converted': 0})
        self.assertEqual(self.call('convert', description='رسوم الامتحان').data, {'converted': 1})
        self.assertEqual(self.row()['collected'], '40000.00')
        self.assertEqual(self.issue(), 1)  # only the student who had none

    def test_a_late_joiner_owes_it_whole(self):
        self.client.patch('/api/late-joiners/', {'by_month': True}, format='json')
        self.client.post(f'/api/enrollments/{self.a.pk}/joining/', {'joined_on': '2026-02-10'}, format='json')
        self.issue()
        charge = self.a.charges.get(kind='exam')
        self.assertEqual((charge.amount, str(charge.due_date)), (40000, '2026-02-10'))

    def test_who_may_and_other_schools(self):
        self.issue()
        self.remit()
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        for client in (registrar, self.platform):
            self.assertEqual(client.get('/api/exam-fees/').status_code, 403)
        manager, limited = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'other-head')
        manager.staff_profile.stages.set([self.g8.school_stage])
        self.assertEqual(limited.get('/api/exam-fees/').data, {'grades': [], 'remittances': []})
        self.assertEqual(self.call('issue', limited, amount=1).status_code, 400)
        self.assertEqual(self.remit(limited).status_code, 400)
        manager.staff_profile.stages.set([self.g6.school_stage])
        self.assertEqual(self.row(limited)['remitted'], '30000.00')
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(other.get('/api/exam-fees/', {'year': self.y1.pk}).status_code, 400)
        for name in ('issue', 'withdraw', 'convert'):
            self.assertEqual(self.call(name, other, amount=5, year=self.y1.pk).status_code, 400)
        self.assertEqual(self.remit(other).status_code, 400)
        record = self.client.get('/api/exam-fees/').data['remittances'][0]['id']
        self.assertEqual(other.post(f'/api/exam-fees/{record}/void/', {'reason': 'x'}, format='json').status_code, 400)
        self.assertEqual(self.row()['remitted'], '30000.00')

    def test_excel(self):
        self.issue()
        self.pay_fee(self.a, 40000)
        self.remit()
        res = self.finance.get('/api/exam-fees/export/')
        self.assertEqual(res.status_code, 200)
        book = read_workbook(res)
        self.assertEqual(list(book), ['حسب الصف', 'الطلاب', 'التوريد'])
        self.assertEqual(column(book['الطلاب'], 'الحالة'), ['مسدد', 'عليه متبقٍ'])
        self.assertEqual(column(book['حسب الصف'], 'الباقي لدى المدرسة'), [10000])


class FamilyPaymentTests(Fixture):
    """One transfer or one sum for several brothers and sisters."""

    URL = '/api/family-payments/'

    def setUp(self):
        super().setUp()
        self.cashier_user, self.cashier = self.make_user(StaffProfile.ROLE_FINANCE)
        (self.s1, self.a), (self.s2, self.b), (self.s3, self.c) = (
            self.student('F1', self.g6), self.student('F2', self.g8), self.student('F3', self.g7))
        Student.objects.filter(pk__in=[self.s1.pk, self.s2.pk]).update(parent_phone='0912345678')
        Student.objects.filter(pk=self.s3.pk).update(parent_phone='0999999999')
        for s in Student.objects.all():
            s.save()

    def send(self, *lines, client=None, **extra):
        lines = lines or ((self.a, 100000), (self.b, 50000))
        return (client or self.cashier).post(self.URL, {
            'lines': [{'enrollment_id': e.pk, 'amount': n} for e, n in lines], 'amount': sum(n for _, n in lines),
            'method': 'bankak', 'reference': 'T-77', 'attempt': str(uuid.uuid4()), **extra}, format='json')

    def paid(self, *enrollments):
        return [int(e.totals()['total_paid']) for e in enrollments]

    def test_what_the_family_owes(self):
        self.pay(self.a, 100000, client=self.cashier)
        data = self.cashier.get(self.URL, {'student': self.s2.pk}).data
        self.assertEqual([(r['code'], r['remaining'], r['waiting']) for r in data['lines']],
                         [('F1', '400000.00', '0.00'), ('F2', '500000.00', '0.00')])
        self.assertEqual(sum(Decimal(c['remaining']) for c in data['lines'][0]['charges']), 400000)
        self.assertEqual([r['code'] for r in self.cashier.get(self.URL, {'student': self.s3.pk}).data['lines']], ['F3'])

    def test_one_transfer_a_receipt_each(self):
        res = self.send()
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(self.paid(self.a, self.b), [100000, 50000])
        self.assertEqual([r['number'] for r in res.data['receipts']], [1, 2])
        page = self.cashier.get(f"{self.URL}{res.data['family']}/").data
        self.assertEqual((page['total'], page['hidden'], [r['student_name'] for r in page['receipts']]),
                         ('150000.00', 0, [self.s1.name, self.s2.name]))
        receipt = self.cashier.get(f"/api/receipts/{res.data['receipts'][0]['id']}/").data
        self.assertEqual(str(receipt['family']), str(res.data['family']))
        # The number is used now: another payment with it is asked about, here too.
        self.assertTrue(self.send().data['reference_used'])
        self.assertEqual(self.send(allow_reused_reference=True).status_code, 201)

    def test_voiding_one_leaves_the_others(self):
        res = self.send().data
        payment = Payment.objects.get(receipt=res['receipts'][0]['id'])
        self.client.post(f'/api/payments/{payment.pk}/void/', {'reason': 'خطأ'}, format='json')
        self.assertEqual(self.paid(self.a, self.b), [0, 50000])
        page = self.cashier.get(f"{self.URL}{res['family']}/").data
        self.assertEqual((page['total'], len(page['receipts'])), ('50000.00', 2))

    def test_all_or_nothing(self):
        res = self.send((self.a, 100000), (self.b, 600000))
        self.assertEqual(res.status_code, 400)
        self.assertIn(self.s2.name, str(res.data['amount']))
        for bad in ({'amount': 1}, {'attempt': None}, {'reference': ''}, {'lines': []}):
            self.assertEqual(self.send(**bad).status_code, 400, bad)
        self.assertEqual(self.send((self.a, 1000), (self.a, 1000)).status_code, 400)
        self.assertFalse(Payment.objects.exists() or Receipt.objects.exists())

    def test_a_retry_records_once(self):
        key = str(uuid.uuid4())
        first, again = self.send(attempt=key), self.send(attempt=key)
        self.assertEqual((again.status_code, again.data['already_recorded']), (200, True))
        self.assertEqual(again.data['receipts'], first.data['receipts'])
        changed = self.send((self.a, 100000), (self.b, 60000), attempt=key)
        self.assertEqual((changed.status_code, bool(changed.data['attempt_used'])), (400, True))
        self.assertEqual(Payment.objects.count(), 2)

    def test_one_student_is_an_ordinary_payment(self):
        res = self.send((self.a, 5000), method='cash', reference='left over')
        self.assertEqual((res.status_code, res.data['family']), (201, None))
        self.assertEqual(Payment.objects.get().reference, '')

    def hold(self, **extra):
        res = self.send(arrived=False, **extra)
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['transfers']

    def test_waiting_together_and_confirmed_together(self):
        held = self.hold()
        self.assertEqual(self.paid(self.a, self.b), [0, 0])
        self.assertEqual([(t['amount'], t['family_total'], t['family_count']) for t in held],
                         [('100000.00', '150000.00', 2), ('50000.00', '150000.00', 2)])
        waiting = self.client.get('/api/dashboard/stats/').data['finance']['waiting_transfers']
        self.assertEqual(waiting, {'count': 1, 'amount': 150000})
        lines = self.cashier.get(self.URL, {'student': self.s1.pk}).data['lines']
        self.assertEqual(lines[0]['waiting'], '100000.00')
        for _ in range(2):  # a second click changes nothing
            res = self.cashier.post(f"/api/pending-transfers/{held[1]['id']}/confirm/")
            self.assertEqual(res.status_code, 200, res.data)
            self.assertEqual(self.paid(self.a, self.b), [100000, 50000])
        self.assertEqual(len(self.cashier.get(f"{self.URL}{res.data['family']}/").data['receipts']), 2)
        self.assertEqual(self.cashier.get('/api/pending-transfers/').data, [])

    def test_rejected_together(self):
        held = self.hold()
        self.cashier.post(f"/api/pending-transfers/{held[0]['id']}/reject/", {'reason': 'لم يصل'}, format='json')
        self.assertEqual(self.cashier.get('/api/pending-transfers/').data, [])
        self.assertEqual(len(self.cashier.get('/api/pending-transfers/', {'status': 'rejected'}).data), 2)
        self.assertEqual(self.cashier.post(f"/api/pending-transfers/{held[1]['id']}/confirm/").status_code, 400)
        self.assertEqual(self.send().status_code, 201)  # its number is free again

    def test_confirming_when_one_has_paid_meanwhile(self):
        held = self.hold()
        self.pay(self.b, 480000, client=self.cashier)
        res = self.cashier.post(f"/api/pending-transfers/{held[0]['id']}/confirm/")
        self.assertEqual(res.status_code, 400)
        self.assertIn(self.s2.name, str(res.data))
        self.assertEqual(self.paid(self.a), [0])

    def test_stages_roles_and_other_schools(self):
        self.cashier_user.staff_profile.stages.set([self.g6.school_stage])
        self.assertEqual([r['code'] for r in self.cashier.get(self.URL, {'student': self.s1.pk}).data['lines']], ['F1'])
        self.assertEqual(self.send().status_code, 400)  # F2 is in a stage they do not see
        held = self.hold(client=self.client)
        self.assertEqual([t['family_total'] for t in self.cashier.get('/api/pending-transfers/').data], ['150000.00'])
        res = self.cashier.post(f"/api/pending-transfers/{held[0]['id']}/confirm/")
        self.assertEqual((res.status_code, self.paid(self.a)), (400, [0]))
        family = self.client.post(f"/api/pending-transfers/{held[0]['id']}/confirm/").data['family']
        self.assertEqual(self.cashier.get(f'{self.URL}{family}/').data['hidden'], 1)
        _, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        for client in (registrar, self.platform):
            self.assertEqual(client.get(self.URL, {'student': self.s1.pk}).status_code, 403)
            self.assertEqual(self.send(client=client).status_code, 403)
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        other = APIClient()
        other.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(other.get(self.URL, {'student': self.s1.pk}).status_code, 400)
        self.assertEqual(self.send(client=other, reference='N-1').status_code, 400)
        self.assertEqual(other.get(f'{self.URL}{family}/').status_code, 404)


class AnnouncementTests(PortalFixture):
    """News to families: who gets it in the portal, who may publish it, and one notification each."""

    URL = '/api/announcements/'
    NEWS = '/api/portal/announcements/'

    def setUp(self):
        super().setUp()
        self.parent, res = self.activate_portal(self.issue(self.s1))  # P1 (g6) and P2 (g7)
        self.assertEqual(res.status_code, 200, res.data)
        self.other, res = self.activate_portal(self.issue(self.s3), identifier='0999999999')  # P3 (g6)
        self.assertEqual(res.status_code, 200, res.data)

    def publish(self, client=None, **extra):
        return (client or self.client).post(self.URL, {
            'title': 'اجتماع أولياء الأمور', 'body': 'الخميس الساعة الرابعة.', 'attempt': str(uuid.uuid4()),
            'shown_until': str(timezone.localdate() + datetime.timedelta(days=7)), **extra}, format='json')

    def titles(self, client):
        return [a['title'] for a in client.get(self.NEWS).data]

    def test_whole_school_then_read(self):
        res = self.publish(whole_school=True)
        self.assertEqual(res.status_code, 201, res.data)
        home = self.parent.get('/api/portal/me/').data['announcements']
        self.assertEqual((home['unread'], home['latest'][0]['new']), (1, True))
        self.assertEqual([(a['title'], a['new'], a['children']) for a in self.parent.get(self.NEWS).data],
                         [('اجتماع أولياء الأمور', True, [])])
        self.assertFalse(self.parent.get(self.NEWS).data[0]['new'])
        self.assertEqual(self.parent.get('/api/portal/me/').data['announcements']['unread'], 0)
        self.assertEqual(self.other.get('/api/portal/me/').data['announcements']['unread'], 1)
        self.assertEqual(self.client.get(self.URL).data['announcements'][0]['seen'], 1)

    def test_only_the_grade_or_class_it_is_for(self):
        self.publish(title='للسابع', grades=[self.g7.pk])
        self.assertEqual((self.titles(self.parent), self.titles(self.other)), (['للسابع'], []))
        self.assertEqual(self.parent.get(self.NEWS).data[0]['children'], [self.s2.name])
        a = Section.objects.create(grade_level=self.g6, name='أ')
        Section.objects.create(grade_level=self.g6, name='ب')
        self.e3.section = a
        self.e3.save()
        res = self.publish(title='لفصل أ', sections=[a.pk])
        self.assertEqual((res.data['groups'], res.data['audience']), ([f'{self.g6.name} (أ)'],) * 2)
        self.assertEqual((self.titles(self.parent), self.titles(self.other)), (['للسابع'], ['لفصل أ']))
        res = self.publish(grades=[self.g6.pk], sections=[a.pk])  # the grade already covers its class
        self.assertEqual(res.data['audience'], [self.g6.name])
        self.assertEqual(res.data['groups'], [self.g6.name, f'{self.g6.name} (أ)', f'{self.g6.name} (ب)'])

    def test_a_deleted_class_does_not_open_it_to_everyone(self):
        section = Section.objects.create(grade_level=self.g6, name='ج')
        self.publish(sections=[section.pk])
        section.delete()
        self.assertEqual((self.titles(self.parent), self.titles(self.other)), ([], []))

    def test_students_who_left_or_are_of_another_year(self):
        self.publish(whole_school=True)
        self.e3.status = Enrollment.STATUS_WITHDRAWN
        self.e3.save()
        self.assertEqual(self.titles(self.other), [])
        self.y1.is_current = False
        self.y1.save()
        self.assertEqual(self.titles(self.parent), [])

    def test_ended_edited_and_withdrawn(self):
        pk = self.publish(whole_school=True).data['id']
        res = self.client.patch(f'{self.URL}{pk}/', {'body': 'الخميس الساعة الخامسة.', 'whole_school': False}, format='json')
        self.assertEqual((res.status_code, res.data['whole_school']), (200, True))
        self.assertIsNotNone(self.parent.get(self.NEWS).data[0]['edited_at'])
        Announcement.objects.filter(pk=pk).update(shown_until=timezone.localdate() - datetime.timedelta(days=1))
        self.assertEqual(self.titles(self.parent), [])
        self.assertEqual(self.client.get(self.URL).data['announcements'], [])
        self.assertEqual(self.client.get(self.URL, {'ended': 1}).data['announcements'][0]['state'], 'ended')
        later = str(timezone.localdate() + datetime.timedelta(days=1))
        self.client.patch(f'{self.URL}{pk}/', {'shown_until': later}, format='json')
        self.assertEqual(len(self.titles(self.parent)), 1)
        self.assertEqual(self.client.post(f'{self.URL}{pk}/withdraw/').data['state'], 'withdrawn')
        self.assertEqual(self.titles(self.parent), [])
        self.assertEqual(self.client.patch(f'{self.URL}{pk}/', {'shown_until': later}, format='json').status_code, 400)

    def test_what_is_refused(self):
        yesterday = str(timezone.localdate() - datetime.timedelta(days=1))
        for bad in ({}, {'whole_school': True, 'title': ' '}, {'whole_school': True, 'body': ''},
                    {'whole_school': True, 'shown_until': yesterday}, {'whole_school': True, 'attempt': 'x'},
                    {'whole_school': True, 'shown_until': '2090-01-01'}, {'grades': [999999]}):
            self.assertEqual(self.publish(**bad).status_code, 400, bad)
        self.assertEqual(Announcement.objects.count(), 0)

    def test_a_retry_publishes_and_notifies_once(self):
        self.parent.post('/api/portal/push/', PortalPushTests.SUB, format='json')
        key = str(uuid.uuid4())
        with mock.patch('school.announcements._in_background', lambda work, *args: work(*args)), \
                mock.patch('pywebpush.webpush') as send, self.captureOnCommitCallbacks(execute=True):
            first = self.publish(whole_school=True, attempt=key)
            again = self.publish(whole_school=True, attempt=key)
            self.publish(title='لصف آخر', grades=[self.g8.pk])
        self.assertEqual((first.status_code, again.status_code, again.data['id']), (201, 200, first.data['id']))
        self.assertEqual(send.call_count, 1)
        self.assertIn('اجتماع أولياء الأمور', send.call_args.args[1])

    def test_reach(self):
        res = self.client.post(f'{self.URL}reach/', {'whole_school': True}, format='json')
        self.assertEqual(res.data, {'students': 3, 'families': 2, 'with_portal': 2})
        res = self.client.post(f'{self.URL}reach/', {'grades': [self.g7.pk]}, format='json')
        self.assertEqual(res.data, {'students': 1, 'families': 1, 'with_portal': 1})

    def test_stages_roles_and_other_schools(self):
        whole = self.publish(whole_school=True).data['id']
        both = self.publish(title='للصفين', grades=[self.g6.pk, self.g7.pk]).data['id']
        self.publish(title='للسابع', grades=[self.g7.pk])
        user, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        user.staff_profile.stages.set([self.g6.school_stage])
        rows = registrar.get(self.URL).data['announcements']
        self.assertEqual([(a['title'], a['can_change']) for a in rows],
                         [('للصفين', False), ('اجتماع أولياء الأمور', False)])
        for pk in (whole, both):
            self.assertEqual(registrar.post(f'{self.URL}{pk}/withdraw/').status_code, 403)
        self.assertEqual(self.publish(registrar, whole_school=True).status_code, 400)
        self.assertEqual(self.publish(registrar, grades=[self.g7.pk]).status_code, 400)
        self.assertTrue(self.publish(registrar, grades=[self.g6.pk]).data['can_change'])
        _, cashier = self.make_user(StaffProfile.ROLE_FINANCE)
        for client in (cashier, self.platform, self.parent):
            self.assertIn(client.get(self.URL).status_code, (401, 403))
            self.assertIn(self.publish(client, whole_school=True).status_code, (401, 403))
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(nile.get(self.URL).data['announcements'], [])
        self.assertEqual(nile.post(f'{self.URL}{whole}/withdraw/').status_code, 404)
        self.assertEqual(self.publish(nile, grades=[self.g6.pk]).status_code, 400)
        self.assertEqual(self.publish(nile, title='من النيل', whole_school=True).status_code, 201)
        self.assertNotIn('من النيل', self.titles(self.parent))


class ChangeLogTests(Fixture):
    """Who changed fees, discounts and student details, and what they were before."""

    URL = '/api/changes/'

    def setUp(self):
        super().setUp()
        self.s, self.e = self.student('L1')
        ChangeLog.objects.all().delete()

    def log(self, client=None, **params):
        res = (client or self.client).get(self.URL, params)
        self.assertEqual(res.status_code, 200, res.data)
        return res.data['changes']

    def items(self, row):
        return [(i['label'], i['of'], i['old'], i['new']) for i in row['items']]

    def charge(self, n=1):
        return self.e.charges.get(installment_number=n)

    def test_student_details(self):
        user, registrar = self.make_user(StaffProfile.ROLE_REGISTRAR)
        res = registrar.patch(f'/api/students/{self.s.pk}/', {
            'parent_phone': '٠٩٢٢٢٢٢٢٢٢', 'birth_date': '2014-05-01', 'name': self.s.name}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        registrar.patch(f'/api/students/{self.s.pk}/', {'name': self.s.name}, format='json')  # nothing changed
        row, = self.log()
        self.assertEqual((row['user'], row['action'], row['student'], row['code']),
                         (user.username, 'تعديل بيانات الطالب', self.s.pk, 'L1'))
        self.assertEqual(self.items(row), [('هاتف ولي الأمر', '', '0912345678', '0922222222'),
                                           ('تاريخ الميلاد', '', '', '2014-05-01')])
        self.assertEqual((self.log(type='money'), len(self.log(type='data'))), ([], 1))

    def test_charges_and_discounts(self):
        url = f'/api/charges/{self.charge().pk}/'
        self.client.patch(url, {'discount': 20000, 'discount_reason': 'منحة'}, format='json')
        self.client.patch(url, {'amount': 90000}, format='json')
        self.client.post('/api/charges/', {'enrollment': self.e.pk, 'kind': 'books', 'description': 'كتب', 'amount': 5000}, format='json')
        self.client.delete(f"/api/charges/{self.e.charges.get(kind='books').pk}/")
        self.client.post(f'/api/enrollments/{self.e.pk}/discount/', {'percent': 10, 'reason': 'إخوة'}, format='json')
        percent, deleted, added, amount, discount = self.log()
        self.assertEqual(self.items(discount), [('الخصم', 'القسط 1، 2025-2026', '0.00', '20000.00'),
                                                ('سبب الخصم', 'القسط 1، 2025-2026', '', 'منحة')])
        self.assertEqual(self.items(amount), [('المبلغ', 'القسط 1، 2025-2026', '100000.00', '90000.00')])
        self.assertEqual(self.items(added), [('مطالبة', 'كتب، 2025-2026', '', '5000.00')])
        self.assertEqual(self.items(deleted), [('مطالبة', 'كتب، 2025-2026', '5000.00', '')])
        self.assertEqual(self.items(percent)[0], ('الخصم', 'القسط 1، 2025-2026', '20000.00', '9000.00'))
        self.assertEqual(len(percent['items']), 10)

    def test_what_is_refused_leaves_no_line(self):
        self.pay(self.e, 100000)
        self.assertEqual(self.client.delete(f'/api/charges/{self.charge().pk}/').status_code, 409)
        self.assertEqual(self.client.patch(f'/api/charges/{self.charge().pk}/', {'amount': 1}, format='json').status_code, 400)
        self.client.post(f'/api/enrollments/{self.e.pk}/joining/', {'joined_on': '2025-12-01', 'preview': True}, format='json')
        self.assertEqual(self.log(), [])

    def test_a_corrected_grade_reads_as_changed_fees(self):
        FeePlanItem.objects.filter(plan__grade_level=self.g7, plan__academic_year=self.y1, installment_number=1).update(amount=130000)
        self.client.patch(f'/api/students/{self.s.pk}/', {'grade_level': self.g7.pk}, format='json')
        row, = self.log()
        self.assertEqual(self.items(row), [('الصف', '2025-2026', self.g6.name, self.g7.name),
                                           ('المبلغ', 'القسط 1، 2025-2026', '100000.00', '130000.00')])
        self.assertEqual((len(self.log(type='money')), len(self.log(type='data'))), (1, 1))

    def test_enrollment_from_start_to_transfer(self):
        self.create_student('L2')
        self.client.post(f'/api/enrollments/{self.e.pk}/joining/', {'joined_on': '2025-12-01', 'months': 6}, format='json')
        letter = self.client.post('/api/letters/', {'student': self.s.pk, 'kind': 'transfer'}, format='json')
        self.assertEqual(letter.status_code, 201, letter.data)
        self.client.post(f"/api/letters/{letter.data['id']}/void/", {'reason': 'خطأ'}, format='json')
        self.client.post(f'/api/enrollments/{self.e.pk}/close/', {'decision': 'promoted', 'next_year': self.y2.pk}, format='json')
        closed, void, issued, joining, created = self.log()
        self.assertEqual(self.items(created), [('قيد', '2025-2026', '', self.g6.name)])
        self.assertEqual([i['label'] for i in joining['items']][:3], ['تاريخ الالتحاق', 'أشهر الرسوم المحسوبة', 'المبلغ'])
        self.assertEqual(self.items(issued), [('حالة القيد', '2025-2026', 'مقيد', 'محوَّل لمدرسة أخرى')])
        self.assertEqual(self.items(void), [('حالة القيد', '2025-2026', 'محوَّل لمدرسة أخرى', 'مقيد')])
        self.assertEqual(self.items(closed), [('حالة القيد', '2025-2026', 'مقيد', 'منقول للصف التالي'),
                                              ('قيد', '2026-2027', '', self.g7.name)])

    def test_a_deleted_student_stays_in_the_log(self):
        name = self.s.name
        self.assertEqual(self.client.delete(f'/api/students/{self.s.pk}/').status_code, 204)
        row, = self.log(q='L1')
        self.assertEqual((row['student'], row['subject'], self.items(row)),
                         (None, name, [('ملف الطالب', '', f'{self.g6.name}، 2025-2026', '')]))

    def test_an_operation_on_many_is_one_row(self):
        self.create_student('L2')
        self.create_student('L3', self.g7)
        a = Section.objects.create(grade_level=self.g6, name='أ')
        rows = [{'enrollment': e.pk, 'section': a.pk} for e in Enrollment.objects.filter(grade_level=self.g6)]
        self.client.post('/api/sections/assign/', {'students': rows}, format='json')
        self.client.post('/api/exam-fees/issue/', {'grade': self.g6.pk, 'amount': 7000}, format='json')
        self.client.post(f'/api/academic-years/{self.y1.pk}/promote_all/', {'to_year': self.y2.pk}, format='json')
        promoted, issued, sections = self.log()[:3]
        self.assertEqual([(r['count'], r['items']) for r in (promoted, issued, sections)], [(3, []), (2, []), (2, [])])
        inside = self.log(batch=promoted['batch'])
        self.assertEqual({r['code'] for r in inside}, {'L1', 'L2', 'L3'})
        self.assertEqual(self.items(self.log(batch=sections['batch'])[0]), [('الفصل', '2025-2026', '', 'أ')])
        mine = self.log(student=self.s.pk)
        self.assertEqual([r['count'] for r in mine], [1, 1, 1])
        self.assertTrue(mine[0]['items'])

    def test_fee_plan(self):
        plan = FeePlan.objects.get(academic_year=self.y2, grade_level=self.g6)
        items = [{'kind': 'tuition', 'description': f'القسط {n}', 'installment_number': n,
                  'amount': 120000 if n == 1 else 100000, 'due_date': f'2020-01-0{n}' if n <= 2 else None} for n in range(1, 5)]
        res = self.client.patch(f'/api/fee-plans/{plan.pk}/', {'items': items}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        row, = self.log(type='money')
        self.assertEqual((row['student'], row['subject']), (None, f'خطة رسوم {self.g6.name}، 2026-2027'))
        self.assertEqual(self.items(row), [('المبلغ', 'القسط 1', '100000.00', '120000.00'), ('بند', 'القسط 5', '100000.00', '')])

    def test_filters_and_excel(self):
        self.client.patch(f'/api/charges/{self.charge().pk}/', {'discount': 20000, 'discount_reason': '=1+1'}, format='json')
        today = str(timezone.localdate())
        tomorrow = str(timezone.localdate() + datetime.timedelta(days=1))
        self.assertEqual([len(self.log(**p)) for p in (
            {'user': self.admin.pk}, {'user': self.operator_user.pk}, {'from': today, 'to': today}, {'from': tomorrow},
            {'q': self.s.name}, {'q': 'لا أحد'}, {'page': 2})], [1, 0, 1, 0, 1, 0, 0])
        for bad in ({'from': 'x'}, {'from': '2026-13-01'}, {'student': 'x'}, {'batch': 'x'}):
            self.assertEqual(self.client.get(self.URL, bad).status_code, 400, bad)
        rows = read_workbook(self.client.get(f'{self.URL}export/'))['سجل التعديلات']
        self.assertEqual((column(rows, 'قبل'), column(rows, 'بعد')), ([0, None], [20000, '=1+1']))

    def test_stages_roles_and_other_schools(self):
        self.client.patch(f'/api/students/{self.s.pk}/', {'address': 'بحري'}, format='json')
        self.client.post(f'/api/enrollments/{self.e.pk}/close/', {'decision': 'promoted', 'next_year': self.y2.pk}, format='json')
        managers = {}
        for grade in (self.g6, self.g7):
            user, managers[grade] = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, f'manager{grade.pk}')
            user.staff_profile.stages.set([grade.school_stage])
        # Promoted since: what was done in the first stage stays with its manager.
        self.assertEqual((len(self.log(managers[self.g6])), len(self.log(managers[self.g7]))), (2, 0))
        for role in (StaffProfile.ROLE_REGISTRAR, StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_ACADEMIC):
            self.assertEqual(self.make_user(role)[1].get(self.URL).status_code, 403)
        self.assertEqual(self.platform.get(self.URL).status_code, 403)
        line = ChangeLog.objects.first()
        for method in (self.client.delete, self.client.patch, self.client.put):
            self.assertIn(method(f'{self.URL}{line.pk}/').status_code, (404, 405))
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual((self.log(nile), self.log(nile, student=self.s.pk), self.log(nile, batch=str(line.batch))), ([], [], []))


class OfflinePaymentTests(Fixture):
    """Fees taken without a connection and sent later under a temporary number."""

    KEY = '7f2b8c1e-5d7a-4e9b-9c3d-1a2b3c4d5e6f'
    SLIP = 'T-K7Q-12'

    def send(self, e, amount=5000, **extra):
        return self.pay(e, amount, **{'attempt': self.KEY, 'slip': self.SLIP, **extra})

    def test_the_receipt_names_the_slip_and_is_found_by_it(self):
        _, e = self.student('F1')
        yesterday = timezone.localdate() - datetime.timedelta(days=1)
        first, again = self.send(e, paid_on=str(yesterday)), self.send(e, paid_on=str(yesterday))
        self.assertEqual((first.status_code, again.status_code), (201, 200), again.data)
        self.assertEqual((Payment.objects.count(), first.data['receipt']['slip']), (1, self.SLIP))
        self.assertEqual(timezone.localdate(Payment.objects.get().paid_at), yesterday)
        for q in (self.SLIP, 't-k7q-١٢'):
            self.assertEqual([r['number'] for r in self.client.get('/api/receipts/', {'q': q}).data], [1])
        for bad in ('12', 'T-K7Q-', '<b>', 'T-K7Q-12\n1'):
            self.assertEqual(self.send(e, slip=bad, attempt=None).status_code, 400, bad)

    def test_a_payment_recorded_before_the_reply_was_lost_takes_the_slip(self):
        _, e = self.student('F1')
        self.pay(e, 5000, attempt=self.KEY)
        res = self.send(e, paid_on=str(timezone.localdate()))
        self.assertEqual((res.status_code, res.data['receipt']['slip'], Payment.objects.count()), (200, self.SLIP, 1))

    def test_a_settled_charge_does_not_refuse_money_already_taken(self):
        _, e = self.student('F1')
        first, second = e.charges.order_by('installment_number')[:2]
        self.pay(e, 100000, charge_id=first.pk)
        self.assertEqual(self.pay(e, 5000, charge_id=first.pk).status_code, 400)
        res = self.send(e, charge_id=first.pk)
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(second.allocations.get().amount, 5000)
        self.assertEqual(self.send(e, 999999, attempt=None).status_code, 400)  # more than is owed: a person decides

    def test_a_transfer_keeps_its_slip_until_confirmed(self):
        _, e = self.student('F1')
        data = {'enrollment_id': e.pk, 'amount': 5000, 'method': 'bankak', 'reference': '771', 'attempt': self.KEY}
        self.client.post('/api/pending-transfers/', data, format='json')
        held = self.client.post('/api/pending-transfers/', {**data, 'slip': self.SLIP}, format='json')
        self.assertEqual((held.status_code, held.data['transfer']['slip']), (200, self.SLIP))
        res = self.client.post(f"/api/pending-transfers/{held.data['transfer']['id']}/confirm/")
        self.assertEqual(res.data['receipt']['slip'], self.SLIP)

    def test_the_list_a_device_keeps(self):
        _, a = self.student('F1')
        _, b = self.student('F2', self.g7)
        self.pay(a, 130000)
        self.pay(b, 500000)
        Charge.objects.filter(enrollment=a, installment_number=5).update(discount=100000)
        row, = self.client.get('/api/offline/').data['students']  # F2 owes nothing
        self.assertEqual((row['student_code'], row['enrollments'][0]['remaining']), ('F1', '270000.00'))
        self.assertEqual([c['remaining'] for c in row['enrollments'][0]['charges']], ['70000.00', '100000.00', '100000.00'])
        with self.assertNumQueries(self.queries()):
            self.client.get('/api/offline/')

    def queries(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext
        with CaptureQueriesContext(connection) as before:
            self.client.get('/api/offline/')
        used = len(before)
        for n in range(3):
            self.student(f'Q{n}')
        return used

    def test_who_may_and_what_they_see(self):
        self.student('F1')
        _, e7 = self.student('F2', self.g7)
        user, manager = self.make_user(StaffProfile.ROLE_STAGE_MANAGER)
        user.staff_profile.stages.set([self.g6.school_stage])
        self.assertEqual([s['student_code'] for s in manager.get('/api/offline/').data['students']], ['F1'])
        self.assertEqual(self.make_user(StaffProfile.ROLE_FINANCE)[1].get('/api/offline/').status_code, 200)
        for client in (self.make_user(StaffProfile.ROLE_REGISTRAR)[1], self.make_user(StaffProfile.ROLE_TEACHER)[1], self.platform):
            self.assertEqual(client.get('/api/offline/').status_code, 403)
            self.assertEqual(client.post('/api/offline/drop/', {}, format='json').status_code, 403)
        res = self.platform.post('/api/schools/', {
            'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
            'admin_username': 'nile_admin', 'admin_email': 'nile@example.com',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(nile.get('/api/offline/').data['students'], [])
        # Another school's student is not named by a guessed enrollment.
        nile.post('/api/offline/drop/', {'slip': self.SLIP, 'amount': 1, 'enrollment_id': e7.pk, 'reason': 'س'}, format='json')
        row, = nile.get('/api/changes/').data['changes']
        self.assertEqual((row['student'], row['subject']), (None, 'سند مؤقت'))

    def test_a_dropped_slip_is_in_the_log(self):
        s, e = self.student('F1')
        _, cashier = self.make_user(StaffProfile.ROLE_FINANCE)
        data = {'slip': self.SLIP, 'amount': 5000, 'enrollment_id': e.pk, 'reason': 'رُدّ المبلغ'}
        self.assertEqual(cashier.post('/api/offline/drop/', {**data, 'reason': ''}, format='json').status_code, 400)
        self.assertEqual(cashier.post('/api/offline/drop/', data, format='json').status_code, 200)
        row = self.client.get('/api/changes/', {'type': 'money'}).data['changes'][0]
        self.assertEqual((row['student'], row['user'], [(i['of'], i['old'], i['new']) for i in row['items']]),
                         (s.pk, 'finance', [(self.SLIP, '5000.00', ''), (self.SLIP, '', 'رُدّ المبلغ')]))
        self.assertEqual(Payment.objects.count(), 0)


class VerifyLetterTests(Fixture):
    """Anyone holding a school's paper can check it by the code printed on it."""

    def setUp(self):
        super().setUp()
        from django.core.cache import cache
        cache.clear()  # the rate limit
        self.s, self.e = self.student('V1')
        Student.objects.filter(pk=self.s.pk).update(name='أحمد علي', id_number='99887766', birth_date='2014-05-01')
        self.s.refresh_from_db()
        res = self.client.post('/api/letters/', {'student': self.s.pk, 'kind': 'transfer', 'addressed_to': 'مدرسة النور'}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.id = res.data['id']
        self.code = self.client.get(f'/api/letters/{self.id}/').data['code']

    def check(self, code):
        return APIClient().post('/api/public/verify/', {'code': code}, format='json')

    def test_the_paper_is_found_however_the_code_is_typed(self):
        self.assertRegex(self.code, r'^[A-HJ-NP-Z2-9]{10}$')
        for typed in (self.code, f' {self.code[:5].lower()}-{self.code[5:].lower()} ', f'{self.code[:5]} {self.code[5:]}'):
            res = self.check(typed)
            self.assertEqual(res.status_code, 200, typed)
        self.assertEqual((res.data['student'], res.data['number'], res.data['school'], res.data['addressed_to'], res.data['voided_at']),
                         (self.s.name, 1, self.school.name, 'مدرسة النور', None))

    def test_nothing_private_is_shown(self):
        body = str(self.check(self.code).data)
        for private in ('99887766', '2014-05-01', self.s.parent_phone, self.s.parent_name, self.s.student_code):
            self.assertNotIn(private, body)

    def test_a_voided_paper_says_so_and_a_wrong_code_finds_nothing(self):
        self.client.post(f'/api/letters/{self.id}/void/', {'reason': 'خطأ في الاسم'}, format='json')
        res = self.check(self.code)
        self.assertTrue(res.data['voided_at'])
        self.assertNotIn('خطأ في الاسم', str(res.data))
        for wrong in ('', None, 'AAAAAAAAAA', self.code[:9], ['x'], {'a': 1}, '%'):
            self.assertEqual(self.check(wrong).status_code, 404, wrong)

    def test_too_many_guesses_are_stopped(self):
        from unittest import mock
        from .verify import VerifyThrottle
        with mock.patch.object(VerifyThrottle, 'rate', '3/hour'):
            self.assertEqual([self.check('AAAAAAAAAA').status_code for _ in range(4)], [404, 404, 404, 429])


class BankMatchTests(Fixture):
    """The bank's statement beside the transfers waiting to be confirmed."""

    def setUp(self):
        super().setUp()
        self.today = timezone.localdate()
        self.a, self.b = self.student('B1')[1], self.student('B2', self.g7)[1]

    def hold(self, e, amount, reference, **extra):
        res = self.client.post('/api/pending-transfers/', {
            'enrollment_id': e.pk, 'amount': amount, 'method': 'bankak', 'reference': reference, **extra}, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data['transfer']['id']

    def match(self, rows, client=None, raw=None, name='s.xlsx'):
        if raw is None:
            book = Workbook()
            for row in rows:
                book.active.append(row)
            out = io.BytesIO()
            book.save(out)
            raw = out.getvalue()
        return (client or self.client).post('/api/pending-transfers/match/', {'file': SimpleUploadedFile(name, raw)}, format='multipart')

    def found(self, *rows, **kw):
        res = self.match(rows, **kw)
        self.assertEqual(res.status_code, 200, res.data)
        return {t['id']: (t['status'], t['line'] and t['line']['number']) for t in res.data['transfers']}

    def test_number_and_amount_wherever_they_stand(self):
        one, two = self.hold(self.a, 50000, '20260001234'), self.hold(self.b, 7500, 'FT26ABC99')
        three, four = self.hold(self.a, 1000, '777888'), self.hold(self.a, 900, '555444')
        short = self.hold(self.a, 800, '12')
        self.assertEqual(self.found(
            ['كشف حساب مدرسة'], ['Date', 'Details', 'Credit', 'Balance'],
            [datetime.datetime(2026, 1, 5), 'BANKAK 20260001234 محمد', 50000, 900000],
            ['06/01/2026', 'تحويل ft26abc99', '7,500.00 SDG', ''],
            ['07/01/2026', '777888', 999, 1000000],
            ['08/01/2026', 'ref 15554449', 900, 12],
        ), {one: ('match', 3), two: ('match', 4), three: ('differs', 5), four: ('missing', None), short: ('short', None)})
        self.assertEqual((Payment.objects.count(), PendingTransfer.objects.filter(decided_at=None).count()), (0, 5))

    def test_numbers_written_as_numbers(self):
        whole, long = self.hold(self.a, 500, '٢٠٢٦٠٠٠١'), self.hold(self.a, 600, '20260105123456789')
        # Excel keeps 15 digits of a long number.
        self.assertEqual(self.found([20260001.0, 500], [20260105123456700, 600.0]), {whole: ('match', 1), long: ('match', 2)})

    def test_one_transfer_for_several_students_is_their_sum(self):
        a = self.hold(self.a, 3000, '909090')
        b = self.hold(self.b, 2000, '909090', allow_reused_reference=True)
        self.assertEqual({s for s, _ in self.found(['909090', 5000]).values()}, {'match'})
        self.assertEqual({s for s, _ in self.found(['909090', 3000]).values()}, {'differs'})  # used twice for one transfer
        self.client.post(f'/api/pending-transfers/{a}/confirm/')
        self.assertEqual(self.found(['909090', 5000]), {b: ('match', 1)})
        # A stage's cashier compares with the whole transfer too.
        user, manager = self.make_user(StaffProfile.ROLE_STAGE_MANAGER)
        user.staff_profile.stages.set([self.g7.school_stage])
        self.assertEqual(self.found(['909090', 5000], client=manager), {b: ('match', 1)})

    def test_csv_from_arabic_windows(self):
        t = self.hold(self.a, 1500, '445566')
        text = 'التاريخ;البيان;المبلغ\n05/01/2026;تحويل بنكك 445566;1500.00\n'
        for encoding in ('cp1256', 'utf-8', 'utf-8-sig'):
            self.assertEqual(self.found(raw=text.encode(encoding), name='s.csv'), {t: ('match', 2)}, encoding)

    def test_payments_said_to_have_arrived_but_not_in_the_statement(self):
        day = self.today - datetime.timedelta(days=5)
        self.pay(self.a, 100, method='bankak', reference='111222', paid_on=str(day))
        self.pay(self.a, 200, method='bankak', reference='333444', paid_on=str(day))
        self.pay(self.a, 300, method='bankak', reference='555666', paid_on=str(self.today - datetime.timedelta(days=60)))
        self.pay(self.a, 400, paid_on=str(day))
        span = [[self.today - datetime.timedelta(days=9), 'x', 1], [self.today, '111222', 100]]
        self.assertEqual([p['reference'] for p in self.match(span).data['unseen']], ['333444'])
        self.assertEqual(self.match([['111222', 100]]).data['unseen'], [])  # no dates: nothing is claimed

    def test_files_that_cannot_be_read(self):
        for raw in (b'%PDF-1.7', b'\xd0\xcf\x11\xe0 old', b'<html><table>', b'PK broken', b'', b'one word'):
            res = self.match(None, raw=raw)
            self.assertEqual(res.status_code, 400, raw)
            self.assertIn('error', res.data)
        self.assertEqual(self.client.post('/api/pending-transfers/match/', {}, format='multipart').status_code, 400)

    def test_who_may(self):
        self.hold(self.a, 1500, '445566')
        rows = [['445566', 1500]]
        for client in (self.make_user(StaffProfile.ROLE_REGISTRAR)[1], self.make_user(StaffProfile.ROLE_TEACHER)[1], self.platform):
            self.assertEqual(self.match(rows, client).status_code, 403)
        self.platform.post('/api/schools/', {'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
                                             'admin_username': 'nile_admin', 'admin_email': 'nile@example.com'}, format='json')
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(self.found(*rows, client=nile), {})


class SalaryPaymentTests(Fixture):
    """Salaries paid in parts, what is still owed, and pay by the lesson."""

    def setUp(self):
        super().setUp()
        self.ahmed = Employee.objects.create(name='أحمد', base_salary=200000)
        self.huda = Employee.objects.create(name='هدى', base_salary=100000)
        self.finance = self.make_user(StaffProfile.ROLE_FINANCE)[1]

    def approved(self, month):
        run = self.finance.post('/api/payroll-runs/', {'year': 2025, 'month': month}, format='json').data['id']
        self.assertEqual(self.client.post(f'/api/payroll-runs/{run}/approve/').status_code, 200)
        return run

    def sheet(self, run):
        data = self.finance.get(f'/api/payroll-runs/{run}/').data
        return data, {l['employee_name']: l for l in data['lines']}

    def pay(self, run, amounts=None, client=None, **extra):
        if amounts is not None:
            lines = self.sheet(run)[1]
            extra['amounts'] = [{'line': lines[name]['id'], 'amount': amount} for name, amount in amounts.items()]
        return (client or self.finance).post(f'/api/payroll-runs/{run}/pay/', extra, format='json')

    def test_paid_in_parts_until_nothing_is_owed(self):
        run = self.approved(9)
        res = self.pay(run, {'أحمد': 120000}, paid_on='2025-09-30')
        self.assertEqual((res.status_code, res.data['status'], res.data['status_display'], res.data['totals']['paid']),
                         (200, 'approved', 'مصروف جزئياً', '120000.00'))
        self.assertEqual(self.pay(run, {'أحمد': 80001}).status_code, 400)
        self.assertEqual(self.pay(run, {'أحمد': 0}).status_code, 400)
        self.assertEqual(self.pay(run, {}).status_code, 400)
        res = self.pay(run, paid_on='2025-10-12', method='bankak')  # everyone's rest
        self.assertEqual((res.data['status'], res.data['paid_on'], res.data['paid_method']), ('paid', '2025-10-12', ''))
        data, lines = self.sheet(run)
        self.assertEqual({(p['employee_name'], p['amount']) for p in data['payments']},
                         {('أحمد', '120000.00'), ('أحمد', '80000.00'), ('هدى', '100000.00')})
        self.assertEqual(lines['أحمد']['owed'], '0.00')
        self.assertEqual(self.pay(run).status_code, 400)
        # The reports count each part in its own month.
        months = {m['month']: m['salaries'] for m in self.finance.get(f'/api/reports/cash-summary/?year={self.y1.pk}').data['months']}
        self.assertEqual(months, {'2025-09': '120000.00', '2025-10': '180000.00'})

    def test_the_same_press_twice_pays_once(self):
        run, key = self.approved(9), str(uuid.uuid4())
        for _ in range(2):
            self.assertEqual(self.pay(run, {'هدى': 40000}, attempt=key).status_code, 200)
        self.assertEqual(self.sheet(run)[1]['هدى']['owed'], '60000.00')

    def test_arrears_carry_to_the_next_months(self):
        first, second = self.approved(9), self.approved(10)
        self.pay(first, {'أحمد': 150000, 'هدى': 100000})
        self.pay(second, {'هدى': 30000})
        self.assertEqual([(p['name'], p['total'], [m['month'] for m in p['months']])
                          for p in self.finance.get('/api/payroll-runs/arrears/').data],
                         [('أحمد', '250000.00', [9, 10]), ('هدى', '70000.00', [10])])
        self.assertEqual({n: l['arrears'] for n, l in self.sheet(second)[1].items()}, {'أحمد': '50000.00', 'هدى': None})
        self.assertIsNone(self.sheet(first)[1]['أحمد']['arrears'])

    def test_voiding_opens_the_month_again(self):
        run = self.approved(9)
        self.pay(run)
        payment = next(p for p in self.sheet(run)[0]['payments'] if p['employee_name'] == 'هدى')
        url = f'/api/payroll-runs/{run}/payments/{payment["id"]}/void/'
        self.assertEqual(self.finance.post(url, {'reason': 'x'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 400)
        res = self.client.post(url, {'reason': 'لم تستلم'}, format='json')
        self.assertEqual((res.status_code, res.data['status'], res.data['paid_on']), (200, 'approved', None))
        self.assertEqual(self.client.post(url, {'reason': 'مرة أخرى'}, format='json').status_code, 400)
        self.assertEqual(self.client.post(f'/api/payroll-runs/{run}/reopen/').status_code, 400)  # Ahmed was paid
        other = next(p for p in self.sheet(run)[0]['payments'] if not p['voided_at'])
        self.client.post(f'/api/payroll-runs/{run}/payments/{other["id"]}/void/', {'reason': 'خطأ'}, format='json')
        self.assertEqual(self.client.post(f'/api/payroll-runs/{run}/reopen/').status_code, 200)
        # What was recorded and taken back stays on record.
        line = self.sheet(run)[1]['هدى']['id']
        self.assertEqual(self.client.delete(f'/api/payroll-runs/{run}/lines/{line}/').status_code, 400)
        self.assertEqual(self.client.delete(f'/api/payroll-runs/{run}/').status_code, 400)

    def test_cash_box_counts_cash_parts_only(self):
        self.finance.post('/api/cash/count/', {'counted': 500000, 'expected': None}, format='json')
        run = self.approved(9)
        self.pay(run, {'أحمد': 50000})
        self.pay(run, {'هدى': 60000}, method='bankak')
        self.assertEqual(self.finance.get('/api/cash/').data['expected'], '450000.00')

    def test_pay_by_the_lesson(self):
        res = self.finance.post('/api/employees/', {'name': 'منى', 'base_salary': 0, 'lesson_rate': 2500}, format='json')
        self.assertEqual((res.status_code, res.data['lesson_rate']), (201, '2500.00'))
        run = self.finance.post('/api/payroll-runs/', {'year': 2025, 'month': 9}, format='json').data['id']
        mona = self.sheet(run)[1]['منى']
        self.assertEqual((mona['lessons'], mona['lesson_rate'], mona['net']), (0, '2500.00', '0.00'))
        url = f'/api/payroll-runs/{run}/lines/{mona["id"]}/'
        self.assertEqual(self.finance.patch(url, {'lessons': -1}, format='json').status_code, 400)
        res = self.finance.patch(url, {'lessons': 42, 'deductions': 5000}, format='json')
        self.assertEqual((res.data['lesson_pay'], res.data['net']), ('105000.00', '100000.00'))
        self.assertEqual(self.sheet(run)[0]['totals']['lesson_pay'], '105000.00')
        Employee.objects.filter(name='منى').update(lesson_rate=9000)  # a new rate leaves this month as it was
        self.assertEqual(self.sheet(run)[1]['منى']['net'], '100000.00')

    def test_a_line_of_another_run_or_school_is_refused(self):
        first, second = self.approved(9), self.approved(10)
        line = self.sheet(second)[1]['أحمد']['id']
        self.assertEqual(self.finance.post(f'/api/payroll-runs/{first}/pay/', {'amounts': [{'line': line, 'amount': 5}]}, format='json').status_code, 400)
        self.platform.post('/api/schools/', {'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
                                             'admin_username': 'nile_admin', 'admin_email': 'nile@example.com'}, format='json')
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(self.pay(first, client=nile).status_code, 404)
        self.assertEqual(nile.get('/api/payroll-runs/arrears/').data, [])

    def test_months_paid_before_this_keep_their_figures(self):
        from importlib import import_module
        from django.apps import apps
        run = PayrollRun.objects.create(year=2025, month=8, status='paid', paid_on='2025-08-31', paid_method='cash')
        run.lines.create(employee=self.ahmed, base_salary=200000, allowances=5000, deductions=1000)
        run.lines.create(employee=self.huda, base_salary=0)
        fill = import_module('school.migrations.0062_past_salary_payments').fill
        fill(apps, None)
        fill(apps, None)
        self.assertEqual([(str(p.amount), str(p.paid_on), p.method) for p in SalaryPayment.objects.all()],
                         [('204000.00', '2025-08-31', 'cash')])
        self.assertEqual(self.sheet(run.pk)[1]['أحمد']['owed'], '0.00')


class TimetableFixture(Fixture):
    """Two grades with two subjects, and three teachers."""

    def setUp(self):
        super().setUp()
        self.ar, self.ma = Subject.objects.get(name='اللغة العربية'), Subject.objects.get(name='الرياضيات')
        for g in (self.g6, self.g7):
            for s in (self.ar, self.ma):
                GradeSubject.objects.get_or_create(grade_level=g, subject=s, specialization='')
        self.t1, self.c1 = self.make_user(StaffProfile.ROLE_TEACHER, 't1')
        self.t2, self.c2 = self.make_user(StaffProfile.ROLE_TEACHER, 't2')
        self.t3, _ = self.make_user(StaffProfile.ROLE_TEACHER, 't3')
        AcademicYear.objects.filter(pk=self.y1.pk).update(end_date=timezone.localdate() + datetime.timedelta(days=90))
        self.date = timezone.localdate()
        while self.date.weekday() != 0:  # the coming Monday
            self.date += datetime.timedelta(days=1)

    def put(self, grade, day, period, subject=None, teacher=None, client=None, **extra):
        return (client or self.client).post('/api/timetable/lesson/', {
            'grade': grade.pk, 'day': day, 'period': period, 'subject': subject and subject.pk, 'teacher': teacher and teacher.pk, **extra}, format='json')

    def day(self, client=None):
        return (client or self.client).get('/api/timetable/day/', {'date': self.date}).data

    def absent(self, user, client=None):
        res = (client or self.client).post('/api/timetable/absent/', {'user': user.pk, 'date': str(self.date), 'reason': 'مرض'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        return next(a for a in res.data['absences'] if a['user'] == user.pk)

    def cover(self, absence, period, substitute, grade=None, client=None):
        return (client or self.client).post(f'/api/timetable/absent/{absence["id"]}/cover/', {
            'grade': (grade or self.g6).pk, 'period': period, 'substitute': substitute and substitute.pk}, format='json')


class TimetableTests(TimetableFixture):
    """The weekly timetable, absent teachers and who takes their lessons."""

    def test_a_class_week(self):
        self.assertEqual(self.put(self.g6, 0, 1, self.ar, self.t1).status_code, 200)
        self.assertEqual(self.put(self.g6, 0, 1, self.ma, self.t2).status_code, 200)  # replaced
        self.put(self.g6, 0, 2, self.ma)
        data = self.client.get('/api/timetable/', {'grade': self.g6.pk}).data
        self.assertEqual([(l['period'], l['subject'], l['teacher']) for l in data['lessons']], [(1, self.ma.pk, self.t2.pk), (2, self.ma.pk, None)])
        row = next(c for c in data['classes'] if c['grade'] == self.g6.pk)
        self.assertEqual((row['lessons'], row['vacant']), (2, 1))
        self.put(self.g6, 0, 1)
        self.assertEqual(Lesson.objects.count(), 1)
        other = Subject.objects.create(name='مادة أخرى', school=self.school)
        for bad in (self.put(self.g6, 4, 1, self.ar), self.put(self.g6, 0, 8, self.ar), self.put(self.g6, 'x', 1, self.ar),
                    self.put(self.g6, 0, 1, other), self.put(self.g6, 0, 1, self.ar, self.admin_user())):
            self.assertEqual(bad.status_code, 400)

    def admin_user(self):
        return self.make_user(StaffProfile.ROLE_REGISTRAR, 'not_teacher')[0]

    def test_a_teacher_in_two_places_at_once(self):
        self.put(self.g6, 0, 1, self.ar, self.t1)
        res = self.put(self.g7, 0, 1, self.ar, self.t1)
        self.assertEqual(res.status_code, 400)
        self.assertTrue(res.data['busy'])
        self.assertEqual(self.put(self.g7, 0, 1, self.ar, self.t1, joined=True).status_code, 200)  # two classes taught together
        self.assertEqual(self.put(self.g7, 0, 2, self.ar, self.t1).status_code, 200)

    def test_sections_have_their_own_week(self):
        a, b = (Section.objects.create(grade_level=self.g6, name=n) for n in 'أب')
        self.put(self.g6, 0, 1, self.ar, self.t1, section=a.pk)
        self.assertEqual(self.put(self.g6, 0, 1, self.ar, self.t1, section=b.pk).status_code, 400)
        self.assertEqual(self.put(self.g6, 0, 1, self.ma, self.t2, section=b.pk).status_code, 200)
        self.assertEqual(self.put(self.g7, 0, 1, self.ma, section=b.pk).status_code, 400)
        names = [(c['name'], c['lessons']) for c in self.client.get('/api/timetable/').data['classes'] if c['grade'] == self.g6.pk]
        self.assertEqual(names, [(f'{self.g6.name} (أ)', 1), (f'{self.g6.name} (ب)', 1)])

    def test_school_days_and_periods(self):
        self.put(self.g6, 0, 7, self.ar)
        send = lambda **d: self.client.post('/api/timetable/week/', d, format='json')
        self.assertEqual(send(days=[0, 1], periods=6).status_code, 400)  # a lesson would vanish
        self.assertEqual(send(days=[0, 5], periods=8).data, {'days': [5, 0], 'periods': 8})
        for bad in ({'days': [], 'periods': 5}, {'days': [9], 'periods': 5}, {'days': [0], 'periods': 40}, {'days': 'x', 'periods': 5}):
            self.assertEqual(send(**bad).status_code, 400)

    def test_covering_an_absent_teacher(self):
        self.put(self.g6, 0, 1, self.ar, self.t1)
        self.put(self.g6, 0, 2, self.ar, self.t1)
        self.put(self.g7, 0, 1, self.ma, self.t2)
        absence = self.absent(self.t1)
        self.assertEqual([l['period'] for l in absence['lessons']], [1, 2])
        free = self.day()['free']
        self.assertEqual({t['id'] for t in free[1]}, {self.t3.pk})  # t1 away, t2 teaching
        self.assertEqual({t['id'] for t in free[2]}, {self.t2.pk, self.t3.pk})
        self.assertEqual(self.cover(absence, 1, self.t2).status_code, 400)
        self.assertEqual(self.cover(absence, 5, self.t3).status_code, 400)
        self.assertEqual(self.cover(absence, 1, self.t3).status_code, 200)
        self.assertEqual(self.cover(absence, 2, self.t2).status_code, 200)
        self.assertEqual([c['class_name'] for c in self.c2.get('/api/timetable/mine/').data['covers']], [self.g6.name])
        # The day stays as it was when the timetable changes, and the substitute can be absent too.
        self.put(self.g6, 0, 2)
        lessons = self.day()['absences'][0]['lessons']
        self.assertEqual([(l['period'], l['cover']['id']) for l in lessons], [(1, self.t3.pk), (2, self.t2.pk)])
        self.absent(self.t3)
        self.assertIsNone(self.day()['absences'][0]['lessons'][0]['cover'])
        loads = {t['id']: t for t in self.client.get('/api/timetable/loads/', {'from': self.date, 'to': self.date}).data['teachers']}
        self.assertEqual((loads[self.t1.pk]['weekly'], loads[self.t1.pk]['away'], loads[self.t1.pk]['given'], loads[self.t2.pk]['taken']), (1, 1, 1, 1))
        self.assertEqual(self.client.post(f'/api/timetable/absent/{absence["id"]}/remove/').status_code, 200)
        self.assertEqual(LessonCover.objects.count(), 0)

    def test_last_years_timetable_is_copied_once(self):
        old = AcademicYear.objects.create(school=self.school, name='2024', start_date='2024-07-01', end_date='2025-06-30')
        for period, teacher in ((1, self.t1), (2, self.t2)):
            Lesson.objects.create(academic_year=old, grade_level=self.g6, day=0, period=period, subject=self.ar, teacher=teacher)
        User.objects.filter(pk=self.t2.pk).update(is_active=False)
        self.assertTrue(self.client.get('/api/timetable/').data['can_copy'])
        self.assertEqual(self.client.post('/api/timetable/copy/').data, {'copied': 2})
        self.assertEqual(list(Lesson.objects.filter(academic_year=self.y1).values_list('teacher', flat=True)), [self.t1.pk, None])
        self.assertEqual(self.client.post('/api/timetable/copy/').status_code, 400)

    def test_who_sees_and_changes_what(self):
        self.put(self.g6, 0, 1, self.ar, self.t1)
        self.put(self.g7, 0, 2, self.ar, self.t2)
        self.assertEqual([l['class_name'] for l in self.c1.get('/api/timetable/mine/').data['lessons']], [self.g6.name])
        for url in ('/api/timetable/', '/api/timetable/day/', '/api/timetable/loads/'):
            self.assertEqual(self.c1.get(url).status_code, 403)
        registrar = self.make_user(StaffProfile.ROLE_REGISTRAR, 'reg')[1]
        self.assertEqual(registrar.get('/api/timetable/').status_code, 200)
        self.assertEqual(self.put(self.g6, 0, 3, self.ar, client=registrar).status_code, 403)
        user, manager = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'mgr')
        user.staff_profile.stages.set([self.g7.school_stage])
        self.assertNotIn(self.g6.pk, {c['grade'] for c in manager.get('/api/timetable/').data['classes']})
        self.assertEqual(self.put(self.g6, 0, 3, self.ar, client=manager).status_code, 400)
        self.assertEqual(self.put(self.g7, 0, 1, self.ar, self.t1, client=manager).status_code, 400)  # busy in another stage
        self.assertEqual(manager.post('/api/timetable/week/', {'days': [0], 'periods': 5}, format='json').status_code, 400)
        absence = self.absent(self.t1, manager)
        self.assertEqual(absence['lessons'], [])
        self.assertEqual(self.cover(absence, 1, self.t3, client=manager).status_code, 400)

    def test_another_school_reaches_nothing(self):
        self.put(self.g6, 0, 1, self.ar, self.t1)
        absence = self.absent(self.t1)
        self.platform.post('/api/schools/', {'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
                                             'admin_username': 'nile_admin', 'admin_email': 'nile@example.com'}, format='json')
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(sum(c['lessons'] for c in nile.get('/api/timetable/').data['classes']), 0)
        self.assertEqual(nile.get('/api/timetable/day/').data['teachers'], [])
        for res in (nile.get('/api/timetable/', {'grade': self.g6.pk}), nile.get('/api/timetable/teacher/', {'user': self.t1.pk}),
                    nile.post('/api/timetable/absent/', {'user': self.t1.pk, 'date': str(timezone.localdate())}, format='json'),
                    self.cover(absence, 1, self.t3, client=nile), nile.post(f'/api/timetable/absent/{absence["id"]}/remove/')):
            self.assertEqual(res.status_code, 400)
        self.assertEqual(self.platform.get('/api/timetable/').status_code, 403)


class TransportTests(Fixture):
    """Bus routes, who rides them, and the month's charge."""

    def setUp(self):
        super().setUp()
        self.finance = self.make_user(StaffProfile.ROLE_FINANCE)[1]
        self.s1, self.e1 = self.student('B1')
        self.s2, self.e2 = self.student('B2', self.g7)
        self.route = self.add_route(name='خط بحري', monthly_fee=50000, seats=1)

    def add_route(self, client=None, **data):
        res = (client or self.client).post('/api/transport/route/', data, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        return next(r['id'] for r in res.data['routes'] if r['name'] == data['name'])

    def ride(self, student, client=None, **data):
        return (client or self.client).post('/api/transport/rider/', {'student': student.pk, **({'route': self.route} if not data.get('remove') else {}), **data}, format='json')

    def charge(self, month='2025-10', total=None, client=None, **extra):
        if total is None:
            total = self.client.get('/api/transport/month/', {'month': month}).data['total']
        return (client or self.finance).post('/api/transport/charge/', {'month': month, 'total': total, **extra}, format='json')

    def test_riders_and_seats(self):
        self.ride(self.s1, stop='السوق')
        data = self.ride(self.s2, monthly_fee=30000).data['routes'][0]
        self.assertEqual((data['taken'], data['seats']), (2, 1))  # shown, not refused
        self.assertEqual({(r['code'], r['stop'], r['fee'], r['own_fee']) for r in data['riders']},
                         {('B1', 'السوق', '50000.00', None), ('B2', '', '30000.00', '30000.00')})
        other = self.add_route(name='خط أم درمان')
        self.ride(self.s1, route=other)
        self.assertEqual(Rider.objects.get(student=self.s1).route_id, other)  # moved, not doubled
        self.assertEqual(self.client.post('/api/transport/route/', {'name': 'خط بحري'}, format='json').status_code, 400)
        self.assertEqual(self.client.post('/api/transport/route/', {'id': other, 'remove': True}, format='json').status_code, 400)
        self.ride(self.s1, remove=True)
        self.assertEqual(self.client.post('/api/transport/route/', {'id': other, 'remove': True}, format='json').status_code, 200)

    def test_the_month_is_charged_once(self):
        self.ride(self.s1)
        self.ride(self.s2, monthly_fee=0)
        plan = self.client.get('/api/transport/month/', {'month': '2025-10'}).data
        self.assertEqual((plan['riders'], plan['total'], plan['free'], plan['also']), (1, '50000.00', [self.s2.name], []))
        self.assertEqual(self.charge(total='1.00').status_code, 400)
        self.assertEqual(self.charge().status_code, 200)
        charge = Charge.objects.get(kind='transport')
        self.assertEqual((charge.enrollment, charge.amount, str(charge.due_date), charge.description),
                         (self.e1, 50000, '2025-10-31', 'ترحيل أكتوبر 2025، خط بحري'))
        self.assertEqual(self.charge().status_code, 400)
        log = ChangeLog.objects.get(action='transport')
        self.assertEqual((log.student, log.money, log.items[0]['new']), (self.s1, True, '50000.00'))
        # The next month is its own; a rider added later joins the month that was already charged.
        self.assertEqual(self.charge('2025-11', due_date='2025-11-05').status_code, 200)
        self.ride(self.s2, monthly_fee=20000)
        self.assertEqual(self.charge().status_code, 200)
        self.assertEqual(Charge.objects.filter(kind='transport').count(), 3)
        # A charge deleted by the owner can be made again.
        self.client.delete(f'/api/charges/{charge.pk}/')
        self.assertEqual(self.client.get('/api/transport/month/', {'month': '2025-10'}).data['riders'], 1)
        for month in ('2025-13', 'x', '', '2024-01', '2026-08'):
            self.assertEqual(self.client.get('/api/transport/month/', {'month': month}).status_code, 400, month)

    def test_a_transport_fee_from_elsewhere_is_pointed_out(self):
        self.ride(self.s1)
        Charge.objects.create(enrollment=self.e1, kind='transport', description='ترحيل العام', amount=400000)
        self.assertEqual(self.client.get('/api/transport/month/', {'month': '2025-10'}).data['also'], [self.s1.name])

    def test_correcting_the_grade_keeps_the_months_ridden(self):
        self.ride(self.s1)
        self.charge()
        res = self.client.patch(f'/api/students/{self.s1.pk}/', {'grade_level': self.g7.pk}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.e1.charges.filter(kind='transport').count(), 1)
        self.assertEqual(self.client.get('/api/transport/month/', {'month': '2025-10'}).data['riders'], 0)

    def test_students_who_left_do_not_ride(self):
        self.ride(self.s1)
        Enrollment.objects.filter(pk=self.e1.pk).update(status='transferred')
        self.assertEqual(self.client.get('/api/transport/').data['routes'][0]['riders'], [])
        self.assertEqual(self.client.get('/api/transport/month/', {'month': '2025-10'}).data['riders'], 0)
        self.assertEqual(self.ride(self.s1).status_code, 400)

    def test_who_may_and_stages(self):
        self.ride(self.s1)
        self.ride(self.s2)
        registrar = self.make_user(StaffProfile.ROLE_REGISTRAR, 'reg')[1]
        self.assertEqual(self.ride(self.s1, registrar, stop='x').status_code, 200)
        self.assertEqual(self.charge(client=registrar).status_code, 403)
        self.assertEqual(self.make_user(StaffProfile.ROLE_TEACHER, 'tt')[1].get('/api/transport/').status_code, 403)
        self.assertEqual(self.platform.get('/api/transport/').status_code, 403)
        user, manager = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'mgr')
        user.staff_profile.stages.set([self.g7.school_stage])
        route = manager.get('/api/transport/').data['routes'][0]
        self.assertEqual((route['taken'], [r['code'] for r in route['riders']]), (2, ['B2']))
        self.assertEqual(manager.post('/api/transport/route/', {'name': 'خط'}, format='json').status_code, 400)
        self.assertEqual(self.ride(self.s1, manager).status_code, 400)
        self.assertEqual(self.charge(total='50000.00', client=manager).status_code, 200)
        self.assertEqual([c.enrollment for c in Charge.objects.filter(kind='transport')], [self.e2])

    def test_another_school_reaches_nothing(self):
        self.ride(self.s1)
        self.platform.post('/api/schools/', {'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
                                             'admin_username': 'nile_admin', 'admin_email': 'nile@example.com'}, format='json')
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(nile.get('/api/transport/').data['routes'], [])
        self.assertEqual(self.ride(self.s1, nile).status_code, 400)
        self.assertEqual(nile.post('/api/transport/route/', {'id': self.route, 'name': 'x'}, format='json').status_code, 400)
        own = self.add_route(nile, name='خط بحري')  # the same name in another school is fine
        self.assertEqual(self.ride(self.s2, route=own).status_code, 400)


class StatisticsTests(Fixture):
    """The school's figures for a year."""

    def setUp(self):
        super().setUp()
        self.s1, self.e1 = self.student('T1')
        self.s2, self.e2 = self.student('T2')
        self.s3, self.e3 = self.student('T3', self.g7)
        self.s4, self.e4 = self.student('T4')
        # Turned 12 on the first day of the year, and a day short of it.
        Student.objects.filter(pk=self.s1.pk).update(gender='m', birth_date='2013-07-01', id_number='111')
        Student.objects.filter(pk=self.s2.pk).update(gender='f', birth_date='2013-07-02', id_document='passport', id_number='P1')
        Enrollment.objects.filter(pk=self.e4.pk).update(status='transferred')

    def get(self, client=None, **params):
        res = (client or self.client).get('/api/statistics/', params)
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def before(self, student, grade):
        y0, _ = AcademicYear.objects.get_or_create(school=self.school, name='2024-2025', defaults={
            'start_date': datetime.date(2024, 7, 1), 'end_date': datetime.date(2025, 6, 30)})
        Enrollment.objects.create(student=student, academic_year=y0, grade_level=grade, status='promoted')
        return y0

    def test_counts_by_grade_gender_and_age(self):
        data = self.get()
        first = data['stages'][0]['grades'][0]
        self.assertEqual([first[c] for c in ('classes', 'boys', 'girls', 'unknown', 'total', 'transferred', 'withdrawn')],
                         [1, 1, 1, 0, 2, 1, 0])
        self.assertEqual([(a['age'], a['boys'], a['girls']) for a in first['ages']], [(11, 0, 1), (12, 1, 0)])
        self.assertEqual((data['total']['total'], data['total']['unknown']), (3, 1))
        self.assertEqual(data['missing'], {'gender': 1, 'birth_date': 1, 'id_number': 1, 'class': 0})
        self.assertEqual([p['count'] for p in data['papers']], [1, 1])
        self.assertIsNone(data['attendance']['rate'])

    def test_new_and_repeating_need_an_earlier_year(self):
        self.assertIsNone(self.get()['total']['new'])
        y0 = self.before(self.s1, self.g6)  # the same grade again
        self.before(self.s3, self.g6)       # moved up, into another stage
        data = self.get()
        self.assertEqual((data['total']['new'], data['total']['repeating']), (1, 1))
        self.assertEqual(self.get(year=y0.pk)['total']['total'], 2)
        self.assertIsNone(self.get(year=y0.pk)['staff'])
        user, manager = self.make_user(StaffProfile.ROLE_STAGE_MANAGER, 'mgr')
        user.staff_profile.stages.set([self.g7.school_stage])
        data = self.get(manager)
        self.assertEqual((data['total']['total'], data['total']['new'], data['staff']), (1, 0, None))

    def test_classes_attendance_and_staff(self):
        section = Section.objects.create(grade_level=self.g6, name='أ')
        Enrollment.objects.filter(pk=self.e1.pk).update(section=section)
        for e, status in ((self.e1, 'present'), (self.e2, 'late'), (self.e3, 'absent')):
            Attendance.objects.create(enrollment=e, date='2025-10-01', status=status, recorded_at=timezone.now(),
                                      recorded_by=User.objects.first())
        Employee.objects.create(school=self.school, name='أ', job_title='معلم', base_salary=1)
        Employee.objects.create(school=self.school, name='ب', job_title='معلم', base_salary=1)
        Employee.objects.create(school=self.school, name='ج', base_salary=1)
        Employee.objects.create(school=self.school, name='د', job_title='معلم', base_salary=1, is_active=False)
        data = self.get()
        self.assertEqual((data['stages'][0]['grades'][0]['classes'], data['missing']['class']), (1, 1))
        self.assertEqual(data['attendance'], {'recorded': 3, 'rate': 66.7})
        self.assertEqual([(x['title'], x['count']) for x in data['staff']], [('معلم', 2), ('بلا مسمى وظيفي', 1)])

    def test_the_file(self):
        res = self.client.get('/api/statistics/export/')
        self.assertEqual(res.status_code, 200)
        rows = read_workbook(res)['الطلاب حسب الصف']
        self.assertEqual(rows[-1][6], 3)
        self.assertEqual(rows[-1][7], 'غير متاح')

    def test_who_may_and_other_schools(self):
        self.assertEqual(self.make_user(StaffProfile.ROLE_REGISTRAR, 'reg')[1].get('/api/statistics/').status_code, 200)
        self.assertIsNone(self.get(self.make_user(StaffProfile.ROLE_REGISTRAR, 'reg2')[1])['staff'])
        for role in (StaffProfile.ROLE_FINANCE, StaffProfile.ROLE_TEACHER):
            self.assertEqual(self.make_user(role, role)[1].get('/api/statistics/').status_code, 403)
        self.assertEqual(self.platform.get('/api/statistics/').status_code, 403)
        self.platform.post('/api/schools/', {'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
                                             'admin_username': 'nile_admin', 'admin_email': 'nile@example.com'}, format='json')
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(nile.get('/api/statistics/', {'year': self.e1.academic_year_id}).status_code, 400)
        self.assertEqual(self.get(nile)['total']['total'], 0)


class LessonCountTests(TimetableFixture):
    """The month's lessons of a teacher paid by the lesson, from the timetable."""

    def setUp(self):
        super().setUp()
        AcademicYear.objects.filter(pk=self.y1.pk).update(end_date='2026-06-30')
        self.finance = self.make_user(StaffProfile.ROLE_FINANCE)[1]
        self.employee = self.client.post('/api/employees/', {'name': 'معلم الحصة', 'base_salary': 0, 'lesson_rate': 1000,
                                                             'account': self.t1.pk}, format='json')
        self.assertEqual(self.employee.status_code, 201, self.employee.data)
        self.put(self.g6, 0, 1, self.ar, self.t1)  # Mondays: 6, 13, 20 and 27 October 2025
        self.put(self.g7, 0, 1, self.ar, self.t1, joined=True)  # with the other class: still one lesson
        self.put(self.g6, 0, 2, self.ma, self.t1)
        self.put(self.g6, 1, 1, self.ma, self.t2)  # Tuesdays, another teacher's
        res = self.client.post('/api/payroll-runs/', {'year': 2025, 'month': 10}, format='json')
        self.run_url = f"/api/payroll-runs/{res.data['id']}/lessons/"

    def test_absences_covers_and_days_off(self):
        TeacherAbsence.objects.create(school=self.school, user=self.t1, date='2025-10-06', recorded_by=self.t1)
        TeacherAbsence.objects.create(school=self.school, user=self.t1, date='2025-10-13', recorded_by=self.t1)
        away = TeacherAbsence.objects.create(school=self.school, user=self.t2, date='2025-10-07', recorded_by=self.t1)
        LessonCover.objects.create(absence=away, grade_level=self.g6, period=1, subject=self.ma, substitute=self.t1)
        data = self.finance.get(self.run_url).data
        row = data['rows'][0]
        self.assertEqual((len(data['days']), row['scheduled'], row['missed'], row['taken'], row['total'], row['now']), (22, 8, 4, 1, 5, 0))
        row = self.finance.get(self.run_url, {'off': '2025-10-13,2025-10-20,2025-10-07'}).data['rows'][0]
        self.assertEqual((row['scheduled'], row['missed'], row['taken'], row['total']), (4, 2, 0, 2))
        res = self.finance.post(self.run_url, {'off': ['2025-10-20']}, format='json')
        self.assertEqual((res.status_code, res.data['rows'][0]['now']), (200, 3))
        line = PayrollLine.objects.get(employee=self.employee.data['id'])
        self.assertEqual((line.lessons, line.net), (3, 3000))
        self.assertEqual(self.finance.get(self.run_url, {'off': 'x'}).status_code, 400)

    def test_only_a_draft_and_only_the_linked(self):
        self.client.post('/api/employees/', {'name': 'بلا حساب', 'base_salary': 0, 'lesson_rate': 500}, format='json')
        run = PayrollRun.objects.get()
        self.client.post(f'/api/payroll-runs/{run.pk}/add_employee/', {'employee': Employee.objects.get(name='بلا حساب').pk}, format='json')
        self.assertEqual(self.client.get(self.run_url).data['unlinked'], ['بلا حساب'])
        self.assertEqual(self.client.post(self.run_url, {'off': []}, format='json').status_code, 200)
        self.assertEqual(self.client.post(f'/api/payroll-runs/{run.pk}/approve/').status_code, 200)
        self.assertEqual(self.client.post(self.run_url, {'off': []}, format='json').status_code, 400)
        self.assertEqual(self.c1.get(self.run_url).status_code, 403)

    def test_an_account_belongs_to_one_employee_of_this_school(self):
        self.assertEqual({a['id'] for a in self.finance.get('/api/employees/accounts/').data}, {self.t1.pk, self.t2.pk, self.t3.pk})
        new = {'name': 'آخر', 'base_salary': 1}
        self.assertEqual(self.client.post('/api/employees/', {**new, 'account': self.t1.pk}, format='json').status_code, 400)
        self.platform.post('/api/schools/', {'name': 'مدرسة النيل', 'slug': 'nile', 'stages': ['primary'],
                                             'admin_username': 'nile_admin', 'admin_email': 'nile@example.com'}, format='json')
        nile = APIClient()
        nile.force_authenticate(User.objects.get(username='nile_admin'))
        self.assertEqual(nile.get('/api/employees/accounts/').data, [])
        self.assertEqual(nile.post('/api/employees/', {**new, 'account': self.t2.pk}, format='json').status_code, 400)
        self.assertEqual(nile.get(self.run_url).status_code, 404)


class PortalTimetableTests(PortalFixture):
    """The class's week in the portal, when the school shows it."""

    def setUp(self):
        super().setUp()
        self.subject = Subject.objects.get(name='الرياضيات')
        self.teacher, _ = self.make_user(StaffProfile.ROLE_TEACHER, 'secret_login')
        self.a = Section.objects.create(grade_level=self.g6, name='أ')
        self.b = Section.objects.create(grade_level=self.g6, name='ب')
        for section, period in ((self.a, 1), (self.b, 2), (None, 3)):
            Lesson.objects.create(academic_year=self.y1, grade_level=self.g6, section=section, day=0, period=period,
                                  subject=self.subject, teacher=self.teacher)
        self.family, _ = self.activate_portal(self.issue(self.s1))

    def get(self, student):
        return self.family.get(f'/api/portal/students/{student.pk}/timetable/')

    def shown(self):
        return {s['id']: s['timetable'] for s in self.family.get('/api/portal/me/').data['students']}

    def test_only_when_the_school_shows_it(self):
        self.assertEqual(self.get(self.s1).status_code, 403)
        self.assertEqual(self.shown(), {self.s1.pk: False, self.s2.pk: False})
        self.client.patch('/api/portal-settings/', {'portal_timetable': True}, format='json')
        self.assertEqual(self.shown(), {self.s1.pk: True, self.s2.pk: False})  # the sibling's class has none
        self.assertEqual(self.get(self.s3).status_code, 400)  # another family's child

    def test_the_students_own_class(self):
        self.client.patch('/api/portal-settings/', {'portal_timetable': True}, format='json')
        self.assertEqual([l['period'] for l in self.get(self.s1).data['lessons']], [3])  # not in a class yet
        Enrollment.objects.filter(pk=self.e1.pk).update(section=self.b)
        res = self.get(self.s1)
        self.assertEqual([(l['day'], l['period'], l['subject'], l['teacher']) for l in res.data['lessons']], [(0, 2, 'الرياضيات', '')])
        self.assertNotIn('secret_login', str(res.data))
        User.objects.filter(pk=self.teacher.pk).update(first_name='سعاد', last_name='علي')
        self.assertEqual(self.get(self.s1).data['lessons'][0]['teacher'], 'سعاد علي')
        Enrollment.objects.filter(pk=self.e1.pk).update(status='transferred')
        self.assertEqual(self.get(self.s1).data['lessons'], [])
