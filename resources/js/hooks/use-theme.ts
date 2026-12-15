import { useState } from 'react';

/** Light or dark, remembered in localStorage and read back by `app.html` before paint. */
export function useTheme() {
    const [dark, setDark] = useState(
        () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
    );

    const toggle = () => {
        const next = !dark;
        document.documentElement.classList.toggle('dark', next);
        localStorage.setItem('theme', next ? 'dark' : 'light');
        setDark(next);
    };

    return { dark, toggle };
}
