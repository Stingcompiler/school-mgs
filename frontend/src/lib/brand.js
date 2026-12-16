/** The platform's own brand. Each school keeps its own name inside its dashboard. */
export const PLATFORM_NAME = 'سبورة المقرن';
export const PLATFORM_NAME_EN = 'Saboura Mogran';
// Must equal TRIAL_DAYS in backend/school/subscriptions.py (a backend test checks).
export const TRIAL_DAYS = 30;
// The company behind the platform, credited in the site footer.
export const MAKER = { name: 'ستينج سيستمز', url: 'https://stingdev.pro/' };

// Contact channels shown on the website; leave one empty to hide it.
// whatsapp: international digits only, e.g. '249912345678'.
export const PLATFORM_CONTACT = {
    whatsapp: '249902929451',
    phone: '0902929451',
    email: 'sabouramogran@stingdev.pro',
};
