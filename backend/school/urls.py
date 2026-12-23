"""
URL configuration for School app.
"""

from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    LoginView, LogoutView, MeView, RefreshTokenView, PasswordResetRequestView, PasswordResetConfirmView,
    AcademicYearViewSet, GradeLevelViewSet, FeePlanViewSet, StaffUserViewSet, StageViewSet,
    StudentViewSet, EnrollmentViewSet, ChargeViewSet, PaymentViewSet, ReceiptViewSet,
    ResultViewSet, ArrearsExportView, ArrearsReportView, DashboardStatsView, ContactMessageViewSet, MySchoolsView, UpgradeRequestView,
)

from .exam_views import (
    ExamSubjectViewSet, ExamViewSet, GradeSubjectViewSet, ReportCardView, SubjectViewSet,
    TeacherAssignmentViewSet,
)

from .finance_views import (
    CashSummaryView, StageReportView, EmployeeViewSet, ExpenseCategoryViewSet, ExpenseViewSet, PayrollRunViewSet,
    SalaryAdvanceViewSet,
)

from .school_views import (
    OwnerAccountsView, PlanViewSet, PlatformAnalyticsView, PlatformOverviewView, SchoolViewSet,
    TrackVisitView,
)

from .section_views import SectionViewSet

from .attendance import AttendanceViewSet
from .cash import CashViewSet
from .school_statistics import StatisticsViewSet
from .timetable import TimetableViewSet
from .transport import TransportViewSet
from .exam_fees import ExamFeeViewSet
from .families import FamilyPaymentViewSet
from .joining import LateJoinersView
from .letters import LetterViewSet
from .certificates import CertificateViewSet

from .transfers import PendingTransferViewSet

from .request_views import (
    PlatformRequestCreateView, PlatformRequestTrackView, PlatformRequestViewSet, PublicPlansView,
)

from .changes import ChangeLogViewSet
from .offline import OfflineViewSet
from .verify import VerifyLetterView
from .school_setup import SchoolSetupView
from .announcements import AnnouncementViewSet, PortalAnnouncementsView
from .portal import (
    PortalActivateView, PortalFeesView, PortalLoginView, PortalLogoutAllView, PortalLogoutView, PortalMeView,
    PortalReceiptView, PortalRefreshView, PortalResultsView, PortalSchoolView, PortalSchoolsView, PortalSettingsView,
    StudentPortalView, PortalTimetableView,
)

from .page_views import (
    PublicSchoolMessageView, PublicSchoolPageView, PublicSchoolsView, SchoolPageImageView, SchoolPageView,
)

router = DefaultRouter()
router.register(r'platform-requests', PlatformRequestViewSet, basename='platform-request')
router.register(r'schools', SchoolViewSet, basename='school')
router.register(r'plans', PlanViewSet, basename='plan')
router.register(r'expense-categories', ExpenseCategoryViewSet, basename='expense-category')
router.register(r'expenses', ExpenseViewSet, basename='expense')
router.register(r'employees', EmployeeViewSet, basename='employee')
router.register(r'salary-advances', SalaryAdvanceViewSet, basename='salary-advance')
router.register(r'payroll-runs', PayrollRunViewSet, basename='payroll-run')
router.register(r'subjects', SubjectViewSet, basename='subject')
router.register(r'grade-subjects', GradeSubjectViewSet, basename='grade-subject')
router.register(r'teacher-assignments', TeacherAssignmentViewSet, basename='teacher-assignment')
router.register(r'exams', ExamViewSet, basename='exam')
router.register(r'exam-subjects', ExamSubjectViewSet, basename='exam-subject')
router.register(r'academic-years', AcademicYearViewSet, basename='academic-year')
router.register(r'grade-levels', GradeLevelViewSet, basename='grade-level')
router.register(r'sections', SectionViewSet, basename='section')
router.register(r'attendance', AttendanceViewSet, basename='attendance')
router.register(r'statistics', StatisticsViewSet, basename='statistics')
router.register(r'transport', TransportViewSet, basename='transport')
router.register(r'timetable', TimetableViewSet, basename='timetable')
router.register(r'cash', CashViewSet, basename='cash')
router.register(r'exam-fees', ExamFeeViewSet, basename='exam-fees')
router.register(r'letters', LetterViewSet, basename='letters')
router.register(r'certificates', CertificateViewSet, basename='certificate')
router.register(r'stages', StageViewSet, basename='stage')
router.register(r'fee-plans', FeePlanViewSet, basename='fee-plan')
router.register(r'users', StaffUserViewSet, basename='staff-user')
router.register(r'students', StudentViewSet, basename='student')
router.register(r'enrollments', EnrollmentViewSet, basename='enrollment')
router.register(r'charges', ChargeViewSet, basename='charge')
router.register(r'payments', PaymentViewSet, basename='payment')
router.register(r'family-payments', FamilyPaymentViewSet, basename='family-payments')
router.register(r'pending-transfers', PendingTransferViewSet, basename='pending-transfer')
router.register(r'receipts', ReceiptViewSet, basename='receipt')
router.register(r'results', ResultViewSet, basename='result')
router.register(r'announcements', AnnouncementViewSet, basename='announcement')
router.register(r'changes', ChangeLogViewSet, basename='change')
router.register(r'offline', OfflineViewSet, basename='offline')
router.register(r'contact-messages', ContactMessageViewSet, basename='contact-message')

from . import family_messages as fm
from . import push
from . import operator_auth
urlpatterns = [
    # Auth endpoints
    path('auth/login/', LoginView.as_view(), name='login'),
    path('auth/logout/', LogoutView.as_view(), name='logout'),
    path('auth/me/', MeView.as_view(), name='me'),
    path('auth/refresh/', RefreshTokenView.as_view(), name='refresh'),
    path('auth/password-reset/', PasswordResetRequestView.as_view(), name='password-reset'),
    path('auth/password-reset/confirm/', PasswordResetConfirmView.as_view(), name='password-reset-confirm'),
    path('auth/login/otp/', operator_auth.LoginOtpView.as_view(), name='login-otp'),
    path('auth/two-factor/setup/', operator_auth.TwoFactorSetupView.as_view(), name='two-factor-setup'),
    path('auth/two-factor/enable/', operator_auth.TwoFactorEnableView.as_view(), name='two-factor-enable'),

    # Parent and student portal
    path('portal/schools/', PortalSchoolsView.as_view(), name='portal-schools'),
    path('portal/schools/<slug:slug>/', PortalSchoolView.as_view(), name='portal-school'),
    path('portal/login/', PortalLoginView.as_view(), name='portal-login'),
    path('portal/activate/', PortalActivateView.as_view(), name='portal-activate'),
    path('portal/refresh/', PortalRefreshView.as_view(), name='portal-refresh'),
    path('portal/logout/', PortalLogoutView.as_view(), name='portal-logout'),
    path('portal/logout-all/', PortalLogoutAllView.as_view(), name='portal-logout-all'),
    path('portal/me/', PortalMeView.as_view(), name='portal-me'),
    path('portal/students/<int:student_id>/fees/', PortalFeesView.as_view(), name='portal-fees'),
    path('portal/receipts/<int:receipt_id>/', PortalReceiptView.as_view(), name='portal-receipt'),
    path('portal/students/<int:student_id>/results/', PortalResultsView.as_view(), name='portal-results'),
    path('portal/students/<int:student_id>/timetable/', PortalTimetableView.as_view(), name='portal-timetable'),
    path('setup/', SchoolSetupView.as_view(), name='school-setup'),
    path('late-joiners/', LateJoinersView.as_view(), name='late-joiners'),
    path('portal-settings/', PortalSettingsView.as_view(), name='portal-settings'),
    path('portal/conversations/', fm.PortalConversationsView.as_view(), name='portal-conversations'),
    path('portal/conversations/<int:pk>/', fm.PortalConversationView.as_view(), name='portal-conversation'),
    path('portal/conversations/<int:pk>/reply/', fm.PortalReplyView.as_view(), name='portal-conversation-reply'),
    path('portal/attachments/<int:pk>/', fm.PortalAttachmentView.as_view(), name='portal-attachment'),
    path('portal/announcements/', PortalAnnouncementsView.as_view(), name='portal-announcements'),
    path('portal/push/', push.PortalPushView.as_view(), name='portal-push'),
    path('portal/schools/<slug:slug>/manifest.webmanifest', push.manifest, name='portal-manifest'),
    path('family-messages/', fm.FamilyMessagesView.as_view(), name='family-messages'),
    path('family-messages/summary/', fm.FamilyMessagesSummaryView.as_view(), name='family-messages-summary'),
    path('family-messages/attachments/<int:pk>/', fm.FamilyAttachmentView.as_view(), name='family-attachment'),
    path('family-messages/<int:pk>/', fm.FamilyMessageView.as_view(), name='family-message'),
    path('family-messages/<int:pk>/<str:action>/', fm.FamilyMessageActionView.as_view(), name='family-message-action'),
    path('canned-replies/', fm.CannedRepliesView.as_view(), name='canned-replies'),
    path('students/<int:student_id>/portal/', StudentPortalView.as_view(), name='student-portal'),

    # Reports
    path('reports/arrears/', ArrearsReportView.as_view(), name='report-arrears'),
    path('reports/arrears/export/', ArrearsExportView.as_view(), name='report-arrears-export'),
    path('reports/cash-summary/', CashSummaryView.as_view(), name='report-cash-summary'),
    path('reports/stages/', StageReportView.as_view(), name='report-stages'),
    path('my-schools/', MySchoolsView.as_view(), name='my-schools'),
    path('my-schools/upgrade/', UpgradeRequestView.as_view(), name='my-schools-upgrade'),
    path('platform/owners/', OwnerAccountsView.as_view(), name='platform-owners'),
    path('students/<int:student_id>/report-card/', ReportCardView.as_view(), name='report-card'),

    # Dashboard stats
    path('dashboard/stats/', DashboardStatsView.as_view(), name='dashboard-stats'),
    path('platform/overview/', PlatformOverviewView.as_view(), name='platform-overview'),
    path('platform/analytics/', PlatformAnalyticsView.as_view(), name='platform-analytics'),
    path('analytics/track/', TrackVisitView.as_view(), name='analytics-track'),
    path('public/plans/', PublicPlansView.as_view(), name='public-plans'),
    path('public/requests/', PlatformRequestCreateView.as_view(), name='public-requests'),
    path('public/verify/', VerifyLetterView.as_view(), name='public-verify'),
    path('public/requests/track/', PlatformRequestTrackView.as_view(), name='public-requests-track'),
    path('public/schools/', PublicSchoolsView.as_view(), name='public-schools'),
    path('public/schools/<slug:slug>/', PublicSchoolPageView.as_view(), name='public-school-page'),
    path('public/schools/<slug:slug>/messages/', PublicSchoolMessageView.as_view(), name='public-school-message'),
    path('school-page/', SchoolPageView.as_view(), name='school-page'),
    path('school-page/image/', SchoolPageImageView.as_view(), name='school-page-image'),

    # Router URLs
    path('', include(router.urls)),
]
