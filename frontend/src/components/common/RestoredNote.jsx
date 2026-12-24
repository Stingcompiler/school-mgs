/** Above a form that opened with what was typed before and never saved (useFormDraft). */
export default function RestoredNote({ draft }) {
    if (!draft.restored) return null;
    return (
        <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
            أعدنا ما كتبته هنا ولم تحفظه.{' '}
            <button type="button" onClick={draft.discard} className="py-1 font-bold underline">تجاهله</button>
        </p>
    );
}
