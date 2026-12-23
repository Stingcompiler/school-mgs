/**
 * A key for one attempt to record money. The same key is sent again after a
 * lost reply, so the server finds what it recorded instead of repeating it.
 */
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
        (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)));
