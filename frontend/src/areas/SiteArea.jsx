/** The public website: the platform's own pages and each school's page. */
import { Route, Routes } from 'react-router-dom';
import ProductHome from '../site/ProductHome';
import Pricing from '../site/Pricing';
import TrialRequest from '../site/TrialRequest';
import ContactPage from '../site/ContactPage';
import TrackRequest from '../site/TrackRequest';
import SchoolsDirectory from '../site/SchoolsDirectory';
import SchoolPublicPage from '../site/SchoolPublicPage';
import VerifyLetter from '../site/VerifyLetter';
import NotFound from '../site/NotFound';

export default function SiteArea() {
    return (
        <Routes>
            <Route path="/" element={<ProductHome />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/trial" element={<TrialRequest />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/track" element={<TrackRequest />} />
            <Route path="/verify" element={<VerifyLetter />} />
            <Route path="/schools" element={<SchoolsDirectory />} />
            <Route path="/s/:slug" element={<SchoolPublicPage />} />
            <Route path="*" element={<NotFound />} />
        </Routes>
    );
}
