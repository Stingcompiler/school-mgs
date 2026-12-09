import datetime
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models.deletion import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from school import services
from school.models import (
    AcademicYear, Charge, Enrollment, FeePlan, FeePlanItem, GradeLevel, Payment,
    PaymentAllocation, Receipt, Result, StaffProfile, Student, SubjectResult,
)

User = get_user_model()


class Fixture(TestCase):
    """Two years, the three secondary grades, a 5 x 100,000 plan per grade."""

    def setUp(self):
        # The data migration seeds grades and a year; start from a clean slate.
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

        self.admin = User.objects.create_superuser('admin', 'a@example.com', 'pw-for-tests')
        self.client = APIClient()
        self.client.force_authenticate(self.admin)

    def make_user(self, role, username=None):
        user = User.objects.create_user(username or role, password='pw-for-tests')
        StaffProfile.objects.create(user=user, role=role)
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


class EnrollmentTests(Fixture):
    def test_new_student_is_enrolled_in_current_year_with_plan_charges(self):
        student, enrollment = self.student()
        self.assertEqual(enrollment.academic_year, self.y1)
        self.assertEqual(enrollment.grade_level, self.g6)
        self.assertEqual(enrollment.charges.count(), 5)
        self.assertEqual(enrollment.totals()['remaining'], Decimal('500000'))
        self.assertTrue(student.uniform_status)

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
        self.assertEqual(res.data, {'promoted': 1, 'graduated': 1, 'skipped': 0})
        self.assertEqual(Enrollment.objects.get(student__student_code='A', academic_year=self.y2).grade_level, self.g7)
        b.refresh_from_db()
        self.assertEqual(b.status, Enrollment.STATUS_GRADUATED)
        self.assertFalse(Enrollment.objects.filter(student__student_code='C', academic_year=self.y2).exists())
        # Running it again changes nothing.
        res = self.client.post(f'/api/academic-years/{self.y1.pk}/promote_all/',
                               {'to_year': self.y2.pk}, format='json')
        self.assertEqual(res.data, {'promoted': 0, 'graduated': 0, 'skipped': 0})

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

    def test_dashboard_finance_figures(self):
        _, e = self.student()
        self.pay(e, 120000)
        res = self.client.get('/api/dashboard/stats/')
        self.assertEqual(res.data['total_students'], 1)
        self.assertEqual(res.data['finance']['total_collected'], Decimal('120000'))
        self.assertEqual(res.data['finance']['total_outstanding'], Decimal('380000'))
        self.assertEqual(res.data['finance']['recent_payments'][0]['student_name'], 'Student S1')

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
        res = academic.post('/api/results/add_subject/',
                            {'student_id': student.pk, 'subject_name': 'Math', 'score': 0}, format='json')
        self.assertEqual(res.status_code, 201)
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
        res = self.client.patch(f'/api/users/{self.admin.pk}/', {'is_active': False}, format='json')
        self.assertEqual(res.status_code, 400)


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


class ResultTests(Fixture):
    def add(self, student, name, score):
        return self.client.post('/api/results/add_subject/',
                                {'student_id': student.pk, 'subject_name': name, 'score': score}, format='json')

    def test_scores(self):
        student, _ = self.student()
        self.assertEqual(self.add(student, 'Math', 0).status_code, 201)
        res = self.add(student, 'Physics', 75.5)
        self.assertEqual(res.data['total_score'], '75.50')
        for score in (-1, 'abc', ''):
            self.assertEqual(self.add(student, 'Bio', score).status_code, 400)
        self.assertEqual(self.add(student, 'Math', 10).status_code, 400)
        res = self.client.patch(f'/api/students/{student.pk}/', {'total_score': 99}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.get('/api/students/')
        self.assertEqual(res.data[0]['result']['subjects'][0]['subject_name'], 'Math')


class AuthAndPublicTests(TestCase):
    def test_api_requires_authentication(self):
        client = APIClient()
        self.assertEqual(client.get('/api/students/').status_code, 401)
        self.assertEqual(client.post('/api/payments/', {}, format='json').status_code, 401)

    def test_public_contact_cannot_set_is_read(self):
        res = APIClient().post('/api/contact-messages/', {
            'name': 'A', 'email': 'a@example.com', 'subject': 's', 'message': 'm', 'is_read': True,
        }, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertFalse(res.data['is_read'])

    def test_login_cookie_and_refresh(self):
        User.objects.create_superuser('boss', 'b@example.com', 'pw-for-tests')
        client = APIClient()
        res = client.post('/api/auth/login/', {'username': 'boss', 'password': 'pw-for-tests'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['user']['role'], 'admin')
        self.assertEqual(res.cookies['access_token']['samesite'], 'Lax')
        self.assertEqual(client.post('/api/auth/refresh/').status_code, 200)
