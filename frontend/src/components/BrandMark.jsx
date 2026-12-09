/**
 * The «سبورة المقرن» mark: a board with the two Niles meeting at al-Mogran.
 */
export default function BrandMark({ className = 'w-12 h-12' }) {
    return (
        <svg viewBox="0 0 48 48" className={className} role="img" aria-label="سبورة المقرن">
            <defs>
                <linearGradient id="brand-board" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#16a34a" />
                    <stop offset="1" stopColor="#166534" />
                </linearGradient>
            </defs>
            <rect x="2" y="2" width="44" height="44" rx="11" fill="url(#brand-board)" />
            <rect x="7" y="7" width="34" height="34" rx="7" fill="none" stroke="#ffffff" strokeOpacity=".22" strokeWidth="1.5" />
            {/* White Nile and Blue Nile meeting and flowing on as one */}
            <path d="M11 13c5 3 8 7 11 13" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M37 13c-5 3-8 7-11 13" fill="none" stroke="#7dd3fc" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M24 26c0 4-1 7 0 11" fill="none" stroke="#ffffff" strokeWidth="3.6" strokeLinecap="round" />
        </svg>
    );
}
