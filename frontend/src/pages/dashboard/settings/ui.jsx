/** Card and button used by the settings tabs. */


export function Card({ title, children, actions }) {
    return (
        <div className="bg-white rounded-2xl ring-1 ring-gray-200 shadow-sm p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="font-bold text-gray-800">{title}</h2>
                {actions}
            </div>
            {children}
        </div>
    );
}

export function Button({ children, variant = 'primary', ...props }) {
    const styles = {
        primary: 'bg-primary-700 text-white',
        light: 'bg-gray-100 text-gray-700 hover:bg-gray-200',
        danger: 'bg-red-50 text-red-600 hover:bg-red-100',
    };
    return (
        <button
            data-write
            {...props}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium disabled:opacity-50 ${styles[variant]} ${props.className || ''}`}
        >
            {children}
        </button>
    );
}
