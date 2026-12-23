/** The portal of parents and students. It has its own sign-in (portal/), apart from the staff's. */
import { Route, Routes } from 'react-router-dom';
import { PortalActivate, PortalAnnouncements, PortalConversation, PortalFees, PortalFrame, PortalHome, PortalMessages, PortalNewMessage, PortalReceipt, PortalResults, PortalSchools, PortalSession, PortalSignIn, PortalTimetable } from '../portal/PortalPages';
import NotFound from '../site/NotFound';

export default function PortalArea() {
    return (
        <Routes>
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
            <Route path="*" element={<NotFound />} />
        </Routes>
    );
}
