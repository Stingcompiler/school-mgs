/**
 * Open a file fetched with credentials in a new tab. The tab is opened
 * before the download so mobile browsers do not treat it as a pop-up.
 */
export async function openBlob(load) {
    const tab = window.open('', '_blank');
    try {
        const blob = await load();
        const url = URL.createObjectURL(blob);
        if (tab) tab.location = url;
        else window.location.assign(url);
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
        if (tab) tab.close();
        window.alert(err.message || 'تعذر فتح المرفق');
    }
}

export const ATTACH_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
export const ATTACH_MAX = 3 * 1024 * 1024;
