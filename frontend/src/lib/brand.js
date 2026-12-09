/** The platform's own brand. Each school keeps its own name inside its dashboard. */
export const PLATFORM_NAME = 'سبورة المقرن';
export const PLATFORM_NAME_EN = 'Saboura Mogran';
export const PLATFORM_TAGLINE = 'حيث تلتقي إدارة مدرستك';
export const TRIAL_DAYS = 30;

// Contact channels shown on the website; leave one empty to hide it.
// whatsapp: international digits only, e.g. '249912345678'.
export const PLATFORM_CONTACT = {
    whatsapp: '249902929451',
    phone: '0902929451',
    email: 'sabouramogran@stingdev.pro',
};

// Domains that serve a school's own public website instead of the platform's.
export const SCHOOL_SITE_HOSTS = ['stingacademy.stingdev.pro'];

export const isSchoolSiteHost = () => SCHOOL_SITE_HOSTS.includes(window.location.hostname);
