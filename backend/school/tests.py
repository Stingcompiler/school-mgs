from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models.deletion import ProtectedError
from django.test import TestCase
from rest_framework.test import APIClient

from school.models import Student, Installment, Receipt, Result, SubjectResult


def make_student(code="TEST001"):
    return Student.objects.create(
        student_code=code,
        name="Test Student",
        parent_name="Parent",
        parent_phone="123456",
        academic_level=1,
    )


class SignalTests(TestCase):
    def test_statuses_created_and_unlocked_by_full_first_installment(self):
        student = make_student()
        self.assertFalse(student.uniform_status.is_delivered)
        self.assertFalse(student.book_status.is_delivered)

        Installment.objects.create(student=student, installment_number=2, amount=100000)
        student.refresh_from_db()
        self.assertFalse(student.uniform_status.is_delivered)

        Installment.objects.create(student=student, installment_number=1, amount=100000)
        student.refresh_from_db()
        self.assertTrue(student.uniform_status.is_delivered)
        self.assertTrue(student.book_status.is_delivered)

    def test_partial_first_installment_does_not_unlock(self):
        student = make_student()
        Installment.objects.create(student=student, installment_number=1, amount=100)
        student.refresh_from_db()
        self.assertFalse(student.uniform_status.is_delivered)


class ApiTestCase(TestCase):
    def setUp(self):
        self.admin = get_user_model().objects.create_superuser("admin", "a@example.com", "pw-for-tests")
        self.client = APIClient()
        self.client.force_authenticate(self.admin)
        self.student = make_student()


class PaymentTests(ApiTestCase):
    def pay(self, number=1, amount=100000):
        return self.client.post(
            "/api/pay/",
            {"student_id": self.student.id, "installment_number": number, "amount": amount},
            format="json",
        )

    def test_payment_creates_installment_and_receipt(self):
        res = self.pay(1, 60000)
        self.assertEqual(res.status_code, 201)
        receipt = Receipt.objects.get()
        self.assertEqual(receipt.amount, Decimal("60000"))
        self.assertEqual(receipt.total_paid, Decimal("60000"))
        self.assertEqual(receipt.remaining_amount, Decimal("440000"))
        self.assertEqual(receipt.installment, Installment.objects.get())

        res = self.pay(2, 100000)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["receipt"]["amount"], "100000.00")
        self.assertEqual(res.data["receipt"]["total_paid"], "160000.00")

    def test_rejects_non_positive_amount(self):
        for amount in (0, -500):
            self.assertEqual(self.pay(1, amount).status_code, 400)
        self.assertEqual(Installment.objects.count(), 0)
        self.assertEqual(Receipt.objects.count(), 0)

    def test_rejects_duplicate_installment(self):
        self.assertEqual(self.pay(1).status_code, 201)
        self.assertEqual(self.pay(1).status_code, 400)
        self.assertEqual(Installment.objects.count(), 1)
        self.assertEqual(Receipt.objects.count(), 1)

    def test_installments_endpoint_is_read_only(self):
        res = self.client.post(
            "/api/installments/",
            {"student": self.student.id, "installment_number": 1, "amount": 5},
            format="json",
        )
        self.assertEqual(res.status_code, 405)
        self.pay(1)
        inst = Installment.objects.get()
        self.assertEqual(self.client.delete(f"/api/installments/{inst.id}/").status_code, 405)
        self.assertEqual(
            self.client.patch(f"/api/installments/{inst.id}/", {"amount": 1}, format="json").status_code, 405
        )
        self.assertEqual(self.client.get("/api/installments/").status_code, 200)

    def test_dashboard_reports_collected_sum(self):
        self.pay(1, 100000)
        self.pay(2, 50000)
        res = self.client.get("/api/dashboard/stats/")
        self.assertEqual(res.data["total_payments"], 2)
        self.assertEqual(res.data["total_collected"], Decimal("150000"))


class StudentDeleteTests(ApiTestCase):
    def test_student_without_history_can_be_deleted(self):
        Result.objects.create(student=self.student, total_score=10)
        res = self.client.delete(f"/api/students/{self.student.id}/")
        self.assertEqual(res.status_code, 204)
        self.assertFalse(Student.objects.exists())

    def test_student_with_payment_cannot_be_deleted(self):
        self.client.post(
            "/api/pay/",
            {"student_id": self.student.id, "installment_number": 1, "amount": 100000},
            format="json",
        )
        res = self.client.delete(f"/api/students/{self.student.id}/")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(Installment.objects.count(), 1)
        self.assertEqual(Receipt.objects.count(), 1)
        with self.assertRaises(ProtectedError):
            self.student.delete()

    def test_student_with_subject_scores_cannot_be_deleted(self):
        result = Result.objects.create(student=self.student)
        SubjectResult.objects.create(result=result, subject_name="Math", score=50)
        res = self.client.delete(f"/api/students/{self.student.id}/")
        self.assertEqual(res.status_code, 409)
        self.assertTrue(Student.objects.exists())


class ResultTests(ApiTestCase):
    def add(self, name, score):
        return self.client.post(
            "/api/results/add_subject/",
            {"student_id": self.student.id, "subject_name": name, "score": score},
            format="json",
        )

    def test_zero_score_is_accepted_and_total_is_derived(self):
        self.assertEqual(self.add("Math", 0).status_code, 201)
        res = self.add("Physics", 75.5)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["total_score"], "75.50")
        self.assertEqual(len(res.data["subjects"]), 2)

    def test_invalid_scores_rejected(self):
        for score in (-1, "abc", 100000, ""):
            self.assertEqual(self.add("Math", score).status_code, 400, score)
        self.assertEqual(SubjectResult.objects.count(), 0)

    def test_duplicate_subject_rejected_cleanly(self):
        self.assertEqual(self.add("Math", 50).status_code, 201)
        self.assertEqual(self.add("Math", 60).status_code, 400)
        self.assertEqual(SubjectResult.objects.count(), 1)

    def test_student_list_exposes_result_with_subjects(self):
        self.add("Math", 50)
        res = self.client.get("/api/students/")
        self.assertIsInstance(res.data, list)
        self.assertEqual(res.data[0]["result"]["total_score"], "50.00")
        self.assertEqual(res.data[0]["result"]["subjects"][0]["subject_name"], "Math")

    def test_manual_total_blocked_when_subjects_exist(self):
        self.add("Math", 50)
        result = Result.objects.get()
        res = self.client.patch(f"/api/results/{result.id}/", {"total_score": 99}, format="json")
        self.assertEqual(res.status_code, 400)
        res = self.client.patch(f"/api/students/{self.student.id}/", {"total_score": 99}, format="json")
        self.assertEqual(res.status_code, 400)
        # Re-submitting the unchanged total (the edit form does this) is fine.
        res = self.client.patch(
            f"/api/students/{self.student.id}/", {"total_score": 50, "name": "Renamed"}, format="json"
        )
        self.assertEqual(res.status_code, 200)
        result.refresh_from_db()
        self.assertEqual(result.total_score, Decimal("50"))


class PaginationTests(ApiTestCase):
    def test_paginates_only_when_page_requested(self):
        for i in range(12):
            make_student(f"P{i:03d}")
        res = self.client.get("/api/students/?page=1&limit=10")
        self.assertEqual(res.data["count"], 13)
        self.assertEqual(len(res.data["results"]), 10)
        self.assertEqual(len(self.client.get("/api/students/").data), 13)


class AuthAndPublicTests(TestCase):
    def test_api_requires_authentication(self):
        client = APIClient()
        self.assertEqual(client.get("/api/students/").status_code, 401)
        self.assertEqual(client.post("/api/pay/", {}, format="json").status_code, 401)

    def test_public_contact_cannot_set_is_read(self):
        client = APIClient()
        res = client.post(
            "/api/contact-messages/",
            {"name": "A", "email": "a@example.com", "subject": "s", "message": "m", "is_read": True},
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        self.assertFalse(res.data["is_read"])

    def test_refresh_rejected_for_disabled_account(self):
        user = get_user_model().objects.create_superuser("boss", "b@example.com", "pw-for-tests")
        client = APIClient()
        res = client.post("/api/auth/login/", {"username": "boss", "password": "pw-for-tests"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.cookies["access_token"]["samesite"], "Lax")
        self.assertEqual(client.post("/api/auth/refresh/").status_code, 200)
        user.is_active = False
        user.save()
        self.assertEqual(client.post("/api/auth/refresh/").status_code, 401)
