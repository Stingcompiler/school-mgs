/**
 * What is typed in a form and not saved yet. Kept for this tab and account
 * only, and gone when the tab closes: these forms hold students' details, and
 * computers in a school office are shared. See components/common/useFormDraft.
 */
const PREFIX = 'formDraft:';

export const draftKey = (user, school, name) => `${PREFIX}${user}:${school}:${name}`;

export const readDraft = (key) => {
    try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
};
export const writeDraft = (key, values) => {
    try {
        if (Object.keys(values).length) sessionStorage.setItem(key, JSON.stringify(values));
        else sessionStorage.removeItem(key);
    } catch { /* storage full or blocked: the form works without a draft */ }
};

/** Remove what was typed here, at sign-out or when someone else signs in; `keep` is the account whose drafts stay. */
export function dropDrafts(keep = null) {
    try {
        Object.keys(sessionStorage)
            .filter((key) => key.startsWith(PREFIX) && !(keep && key.startsWith(`${PREFIX}${keep}:`)))
            .forEach((key) => sessionStorage.removeItem(key));
    } catch { /* storage blocked: nothing was kept */ }
}
