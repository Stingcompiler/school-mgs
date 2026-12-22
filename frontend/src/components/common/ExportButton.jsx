import { useState } from 'react';
import { Download } from 'lucide-react';
import { errorText } from '../../lib/format';

/**
 * Downloads the list beside it as an Excel file. `load` returns the file and
 * its name (api.exportStudents and the like) for the filters on screen.
 */
export default function ExportButton({ load, disabled = false, title, label = 'تنزيل Excel' }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    const download = async () => {
        setBusy(true);
        setError('');
        try {
            const { blob, filename } = await load();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = filename;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (err) {
            setError(errorText(err, 'تعذر تنزيل الملف. أعد المحاولة.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <span className="inline-flex flex-wrap items-center gap-2 print:hidden">
            <button type="button" onClick={download} disabled={busy || disabled} title={title}
                className="inline-flex items-center gap-2 rounded-xl bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50">
                <Download className="w-4 h-4" aria-hidden /> {busy ? 'جارٍ التجهيز…' : label}
            </button>
            {error && <span role="alert" className="text-sm text-red-700">{error}</span>}
        </span>
    );
}
