import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import LoginPage from './pages/LoginPage'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import DashboardLayout from './components/dashboard/DashboardLayout'
import DashboardHome from './pages/dashboard/DashboardHome'
import StudentList from './pages/dashboard/StudentList'
import StudentDetail from './pages/dashboard/StudentDetail'
import StudentForm from './pages/dashboard/StudentForm'
import StudentsMissing from './pages/dashboard/StudentsMissing'
import Attendance from './pages/dashboard/Attendance'
import AttendanceSheet from './pages/dashboard/AttendanceSheet'
import Statistics from './pages/dashboard/Statistics'
import Timetable from './pages/dashboard/Timetable'
import Transport from './pages/dashboard/Transport'
import Certificates from './pages/dashboard/Certificates'
import StudentsImport from './pages/dashboard/StudentsImport'
import Sections from './pages/dashboard/Sections'
import Finance from './pages/dashboard/Finance'
import Exams from './pages/dashboard/Exams'
import ExamSheet from './pages/dashboard/ExamSheet'
import ReportCard from './pages/dashboard/ReportCard'
import Letters from './pages/dashboard/Letters'
import LetterView from './pages/dashboard/LetterView'
import StudentLetters from './pages/dashboard/StudentLetters'
import Expenses from './pages/dashboard/Expenses'
import PayrollRun from './pages/dashboard/PayrollRun'
import Schools from './pages/dashboard/Schools'
import Owners from './pages/dashboard/Owners'
import Platform from './pages/dashboard/Platform'
import SchoolSubscription from './pages/dashboard/SchoolSubscription'
import PlatformAnalytics from './pages/dashboard/PlatformAnalytics'
import { PageTracker } from './lib/analytics'
import ProductHome from './site/ProductHome'
import Pricing from './site/Pricing'
import TrialRequest from './site/TrialRequest'
import ContactPage from './site/ContactPage'
import TrackRequest from './site/TrackRequest'
import SchoolsDirectory from './site/SchoolsDirectory'
import SchoolPublicPage from './site/SchoolPublicPage'
import NotFound from './site/NotFound';
import { PortalActivate, PortalAnnouncements, PortalConversation, PortalFees, PortalFrame, PortalHome, PortalMessages, PortalNewMessage, PortalReceipt, PortalResults, PortalSchools, PortalSession, PortalSignIn, PortalTimetable } from './portal/PortalPages';
import SchoolPageEditor from './pages/dashboard/SchoolPageEditor'
import PlatformRequests from './pages/dashboard/PlatformRequests'
import AccountSecurity from './pages/dashboard/AccountSecurity'
import Messages from './pages/dashboard/Messages'
import { FamilyConversation, FamilyMessages } from './pages/dashboard/FamilyMessages';
import Settings from './pages/dashboard/Settings'
import Announcements from './pages/dashboard/Announcements'
import Changes from './pages/dashboard/Changes'
import VerifyLetter from './site/VerifyLetter'
import OfflinePayments from './pages/dashboard/OfflinePayments'
import OfflineSlip from './pages/dashboard/offline/OfflineSlip'
import FamilyReceipt from './pages/dashboard/FamilyReceipt'
import ReceiptView from './pages/dashboard/ReceiptView'
import RequireAuth from './components/RequireAuth'

// Teachers only use the exam screens.
const OFFICE = ['admin', 'registrar', 'finance', 'academic']
const EXAMS = ['admin', 'academic', 'teacher']

function App() {
    return (
        <AuthProvider>
            <Router>
                <PageTracker />
                <Routes>
                    {/* Public Routes */}
                    {/* The platform's website; a school's own domain shows that school's site instead. */}
                    <Route path="/" element={<ProductHome />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/trial" element={<TrialRequest />} />
                    <Route path="/contact" element={<ContactPage />} />
                    <Route path="/track" element={<TrackRequest />} />
                    <Route path="/verify" element={<VerifyLetter />} />
                    <Route path="/schools" element={<SchoolsDirectory />} />
                    <Route path="/s/:slug" element={<SchoolPublicPage />} />
                    <Route path="/portal" element={<PortalSchools />} />
                    <Route path="/portal/:slug" element={<PortalFrame />}>
                        <Route index element={<PortalSignIn />} />
                        <Route path="activate" element={<PortalActivate />} />
                        <Route element={<PortalSession />}>
                            <Route path="home" element={<PortalHome />} />
                            <Route path="students/:studentId" element={<PortalFees />} />
                            <Route path="students/:studentId/results" element={<PortalResults />} />
                            <Route path="students/:studentId/timetable" element={<PortalTimetable />} />
                            <Route path="announcements" element={<PortalAnnouncements />} />
                            <Route path="messages" element={<PortalMessages />} />
                            <Route path="messages/new" element={<PortalNewMessage />} />
                            <Route path="messages/:conversationId" element={<PortalConversation />} />
                            <Route path="receipts/:receiptId" element={<PortalReceipt />} />
                        </Route>
                    </Route>
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/forgot-password" element={<ForgotPassword />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/unauthorized" element={<Navigate to="/login" replace />} />

                    {/* Protected Dashboard Routes */}
                    <Route path="/dashboard" element={
                        <RequireAuth>
                            <DashboardLayout />
                        </RequireAuth>
                    }>
                        <Route index element={<DashboardHome />} />
                        <Route path="students" element={<RequireAuth roles={OFFICE}><StudentList /></RequireAuth>} />
                        <Route path="students/:id" element={<RequireAuth roles={OFFICE}><StudentDetail /></RequireAuth>} />
                        <Route path="students/:id/report-card" element={<RequireAuth roles={['admin', 'registrar', 'academic']}><ReportCard /></RequireAuth>} />
                        <Route path="students/:id/letters" element={<RequireAuth roles={['admin', 'registrar']}><StudentLetters /></RequireAuth>} />
                        <Route path="letters" element={<RequireAuth roles={['admin', 'registrar']}><Letters /></RequireAuth>} />
                        <Route path="letters/:id" element={<RequireAuth roles={['admin', 'registrar']}><LetterView /></RequireAuth>} />
                        <Route path="students/missing" element={<RequireAuth roles={['admin', 'registrar']}><StudentsMissing /></RequireAuth>} />
                        <Route path="students/import" element={<RequireAuth roles={['admin', 'registrar']}><StudentsImport /></RequireAuth>} />
                        <Route path="attendance" element={<RequireAuth roles={['admin', 'registrar', 'academic', 'teacher']}><Attendance /></RequireAuth>} />
                        <Route path="attendance/class" element={<RequireAuth roles={['admin', 'registrar', 'academic', 'teacher']}><AttendanceSheet /></RequireAuth>} />
                        <Route path="timetable" element={<RequireAuth roles={['admin', 'registrar', 'academic', 'teacher']}><Timetable /></RequireAuth>} />
                        <Route path="statistics" element={<RequireAuth roles={['admin', 'registrar']}><Statistics /></RequireAuth>} />
                        <Route path="transport" element={<RequireAuth roles={['admin', 'registrar', 'finance']}><Transport /></RequireAuth>} />
                        <Route path="certificates" element={<RequireAuth roles={['admin', 'registrar', 'academic']}><Certificates /></RequireAuth>} />
                        <Route path="sections" element={<RequireAuth roles={['admin', 'registrar', 'academic']}><Sections /></RequireAuth>} />
                        <Route path="students/new" element={<RequireAuth roles={['admin', 'registrar']}><StudentForm /></RequireAuth>} />
                        <Route path="students/:id/edit" element={<RequireAuth roles={['admin', 'registrar']}><StudentForm /></RequireAuth>} />
                        <Route path="finance" element={<RequireAuth roles={['admin', 'finance']}><Finance /></RequireAuth>} />
                        <Route path="receipts/family/:key" element={<RequireAuth roles={['admin', 'finance']}><FamilyReceipt /></RequireAuth>} />
                        <Route path="receipts/:id" element={<RequireAuth roles={['admin', 'finance']}><ReceiptView /></RequireAuth>} />
                        <Route path="expenses" element={<RequireAuth roles={['admin', 'finance']}><Expenses /></RequireAuth>} />
                        <Route path="payroll/:id" element={<RequireAuth roles={['admin', 'finance']} schoolWide><PayrollRun /></RequireAuth>} />
                        <Route path="exams" element={<RequireAuth roles={EXAMS}><Exams /></RequireAuth>} />
                        <Route path="exams/:id" element={<RequireAuth roles={EXAMS}><ExamSheet /></RequireAuth>} />
                        <Route path="results" element={<Navigate to="/dashboard/exams" replace />} />
                        <Route path="messages" element={<RequireAuth roles={['admin', 'registrar']} schoolWide><Messages /></RequireAuth>} />
                        <Route path="offline-payments" element={<RequireAuth roles={['admin', 'finance']}><OfflinePayments /></RequireAuth>} />
                        <Route path="offline-payments/:slip" element={<RequireAuth roles={['admin', 'finance']}><OfflineSlip /></RequireAuth>} />
                        <Route path="changes" element={<RequireAuth roles={['admin']}><Changes /></RequireAuth>} />
                        <Route path="announcements" element={<RequireAuth roles={['admin', 'registrar', 'academic']}><Announcements /></RequireAuth>} />
                        <Route path="family-messages" element={<RequireAuth roles={['admin', 'finance', 'academic', 'registrar']}><FamilyMessages /></RequireAuth>} />
                        <Route path="family-messages/:id" element={<RequireAuth roles={['admin', 'finance', 'academic', 'registrar']}><FamilyConversation /></RequireAuth>} />
                        <Route path="settings" element={<RequireAuth roles={['admin']}><Settings /></RequireAuth>} />
                        <Route path="school-page" element={<RequireAuth roles={['admin']} ownerOnly><SchoolPageEditor /></RequireAuth>} />
                        <Route path="schools" element={<Schools />} />
                        <Route path="schools/:id" element={<SchoolSubscription />} />
                        <Route path="owners" element={<Owners />} />
                        <Route path="platform" element={<Platform />} />
                        <Route path="analytics" element={<PlatformAnalytics />} />
                        <Route path="requests" element={<PlatformRequests />} />
                        <Route path="security" element={<AccountSecurity />} />
                        <Route path="*" element={<NotFound inDashboard />} />
                    </Route>
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </Router>
        </AuthProvider>
    )
}

export default App
