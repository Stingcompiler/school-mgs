import { lazy } from 'react';
import LoadError from '../components/common/LoadError';

const KEY = 'areaReloadedAt';

function reloadedLately() {
    try {
        const lately = Date.now() - Number(sessionStorage.getItem(KEY)) < 60_000;
        sessionStorage.setItem(KEY, String(Date.now()));
        return lately;
    } catch {
        return true;  // cannot remember: never risk reloading forever
    }
}

const Failed = () => (
    <div className="min-h-screen p-4">
        <LoadError message="تعذر فتح الصفحة. تحقق من الاتصال ثم أعد المحاولة." onRetry={() => window.location.reload()} />
    </div>
);

/**
 * React.lazy for a part of the app. A tab left open through a release asks for
 * a file that is gone: one reload brings the new page and its files. Without a
 * connection, or if that did not help, a message with a retry is shown.
 */
export default function lazyArea(load) {
    return lazy(() => load().catch(() => {
        if (navigator.onLine && !reloadedLately()) {
            window.location.reload();
            return new Promise(() => {});
        }
        return { default: Failed };
    }));
}
