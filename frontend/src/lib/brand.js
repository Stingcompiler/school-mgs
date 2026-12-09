/** The platform's own brand. Each school keeps its own name inside its dashboard. */
export const PLATFORM_NAME = 'سبورة المقرن';
export const PLATFORM_NAME_EN = 'Saboura Mogran';
export const PLATFORM_TAGLINE = 'حيث تلتقي إدارة مدرستك';

// Domains that belong to the platform itself (not a school's public website):
// their home page goes straight to sign-in.
export const PLATFORM_HOSTS = ['sabouramogran.stingdev.pro', 'sabouramogran.com', 'www.sabouramogran.com'];

export const isPlatformHost = () => PLATFORM_HOSTS.includes(window.location.hostname);
