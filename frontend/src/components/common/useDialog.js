import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keyboard behaviour shared by the dashboard's dialogs: focus moves into the
 * dialog when it opens (a field marked autoFocus wins), Tab stays inside it,
 * Escape closes it unless it is busy, and focus returns to whatever opened it.
 * Returns the ref to put on the dialog element.
 */
export default function useDialog(isOpen, onClose, busy = false) {
    const ref = useRef(null);
    const close = useRef(onClose);
    close.current = onClose;
    const waiting = useRef(busy);
    waiting.current = busy;

    useEffect(() => {
        if (!isOpen) return undefined;
        const opener = document.activeElement;
        const dialog = ref.current;
        if (dialog && !dialog.contains(document.activeElement)) {
            (dialog.querySelector('[autofocus]') || dialog.querySelector(FOCUSABLE) || dialog).focus();
        }
        const onKey = (e) => {
            if (e.key === 'Escape') {
                if (!waiting.current) close.current?.();
                return;
            }
            if (e.key !== 'Tab' || !ref.current) return;
            const items = [...ref.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            if (e.shiftKey && (document.activeElement === first || !ref.current.contains(document.activeElement))) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (document.activeElement === last || !ref.current.contains(document.activeElement))) {
                e.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
        };
    }, [isOpen]);

    return ref;
}
