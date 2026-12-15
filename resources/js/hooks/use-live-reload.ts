import { router } from '@inertiajs/react';
import { useEffect } from 'react';

/** Bursts of server events (a progress tick per chunk) collapse into one reload this often at most. */
const DEBOUNCE_MS = 1000;

/**
 * Reloads the given props when the server says something changed. Events are
 * debounced and a reload never overlaps another, so a busy queue costs about
 * one partial reload a second.
 */
export function useLiveReload(url: string, only: string[], enabled: boolean) {
    const fields = only.join(',');

    useEffect(() => {
        if (!enabled) return;
        const stream = new EventSource(url);
        let timer: number | null = null;
        let refreshing = false;
        let queued = false;
        let closed = false;

        const reload = () => {
            timer = null;
            if (closed) return;
            if (refreshing) {
                queued = true;
                return;
            }
            refreshing = true;
            router.reload({
                only: fields.split(','),
                onFinish: () => {
                    refreshing = false;
                    if (queued) {
                        queued = false;
                        schedule();
                    }
                },
            });
        };

        const schedule = () => {
            if (timer === null) timer = window.setTimeout(reload, DEBOUNCE_MS);
        };

        stream.addEventListener('refresh', schedule);
        return () => {
            closed = true;
            if (timer !== null) window.clearTimeout(timer);
            stream.close();
        };
    }, [url, fields, enabled]);
}
