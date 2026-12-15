import { router } from '@inertiajs/react';
import { useEffect } from 'react';

export function useLiveReload(url: string, only: string[], enabled: boolean) {
    const fields = only.join(',');

    useEffect(() => {
        if (!enabled) return;
        const stream = new EventSource(url);
        let refreshing = false;
        let queued = false;

        const refresh = () => {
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
                        refresh();
                    }
                },
            });
        };

        stream.addEventListener('refresh', refresh);
        return () => stream.close();
    }, [url, fields, enabled]);
}
