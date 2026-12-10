import { useEffect, useRef, useState } from 'react';

/**
 * Lets a block settle into place the first time it scrolls into view
 * (index.css `.reveal`). Shown at once where the browser cannot tell.
 */
export default function Reveal({ as: Tag = 'div', className = '', children, ...rest }) {
    const ref = useRef(null);
    const [shown, setShown] = useState(() => typeof IntersectionObserver === 'undefined');
    useEffect(() => {
        if (shown || !ref.current) return undefined;
        const io = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) { setShown(true); io.disconnect(); }
            // The watched area reaches far above the screen, so a block the
            // reader jumped past (e.g. straight to the end) counts as seen too.
        }, { rootMargin: '100000px 0px -10% 0px' });
        io.observe(ref.current);
        return () => io.disconnect();
    }, [shown]);
    return <Tag ref={ref} className={`reveal ${shown ? 'is-visible' : ''} ${className}`} {...rest}>{children}</Tag>;
}
