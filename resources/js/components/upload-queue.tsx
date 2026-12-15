import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { router, usePage } from '@inertiajs/react';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, RotateCcwIcon, UploadIcon, XIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

type UploadState = 'waiting' | 'sending' | 'done' | 'failed' | 'cancelled';

interface Upload {
    id: number;
    file: File;
    /** Captured when queued, so changing the destination later doesn't move files already waiting. */
    folderId: string;
    state: UploadState;
    percent: number;
    error?: string;
}

interface UploadQueue {
    uploads: Upload[];
    parallel: number;
    setParallel: (value: number) => void;
    add: (files: File[], folderId: string) => void;
    cancel: (id: number) => void;
    retry: (id: number) => void;
    /** Forgets finished, failed and cancelled uploads. */
    clear: () => void;
    busy: boolean;
}

const UploadContext = createContext<UploadQueue | null>(null);

/** The upload queue, which outlives page visits because it lives in the persistent layout. */
const useUploads = () => {
    const queue = useContext(UploadContext);
    if (!queue) throw new Error('useUploads must be used inside <UploadProvider>.');
    return queue;
};

const isActive = (upload: Upload) => upload.state === 'waiting' || upload.state === 'sending';

/** Props of the library that change when a file lands. */
const LIBRARY_PROPS = ['media', 'has_more', 'subfolders', 'tags', 'total', 'used'];

const UploadProvider = ({ children }: { children: ReactNode }) => {
    const [uploads, setUploads] = useState<Upload[]>([]);
    const [parallel, setParallel] = useState(3);
    const requests = useRef(new Map<number, XMLHttpRequest>());
    const nextId = useRef(0);
    const pendingProgress = useRef(new Map<number, number>());
    const frame = useRef<number | null>(null);
    const refreshTimer = useRef<number | null>(null);
    const component = useRef('');
    component.current = usePage().component;

    const patch = useCallback((id: number, change: Partial<Upload>) => {
        setUploads((current) => current.map((upload) => (upload.id === id ? { ...upload, ...change } : upload)));
    }, []);

    /** Progress events arrive many times a second: apply them at most once per frame. */
    const flushProgress = useCallback(() => {
        frame.current = null;
        const changes = pendingProgress.current;
        if (!changes.size) return;
        pendingProgress.current = new Map();
        setUploads((current) =>
            current.map((upload) => {
                const percent = changes.get(upload.id);
                return percent === undefined || upload.state !== 'sending' ? upload : { ...upload, percent };
            }),
        );
    }, []);

    /** New items show up in the library without waiting for the next visit. */
    const refreshLibrary = useCallback(() => {
        if (refreshTimer.current !== null) return;
        refreshTimer.current = window.setTimeout(() => {
            refreshTimer.current = null;
            if (component.current === 'Library/Index') router.reload({ only: LIBRARY_PROPS });
        }, 800);
    }, []);

    const start = useCallback(
        (upload: Upload) => {
            const data = new FormData();
            data.append('file', upload.file);
            if (upload.folderId) data.append('folder_id', upload.folderId);
            const request = new XMLHttpRequest();
            requests.current.set(upload.id, request);
            const xsrf = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1];
            request.open('POST', '/media');
            request.setRequestHeader('Accept', 'application/json');
            request.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
            request.setRequestHeader('X-Vault-Upload', '1');
            if (xsrf) request.setRequestHeader('X-XSRF-TOKEN', decodeURIComponent(xsrf));

            let lastPercent = -1;
            request.upload.onprogress = (event) => {
                if (!event.lengthComputable) return;
                const percent = Math.floor((event.loaded / event.total) * 100);
                if (percent === lastPercent) return;
                lastPercent = percent;
                pendingProgress.current.set(upload.id, percent);
                frame.current ??= requestAnimationFrame(flushProgress);
            };
            const finish = (change: Partial<Upload>) => {
                requests.current.delete(upload.id);
                pendingProgress.current.delete(upload.id);
                patch(upload.id, change);
            };
            request.onload = () => {
                if (request.status >= 200 && request.status < 300) {
                    finish({ state: 'done', percent: 100, error: undefined });
                    refreshLibrary();
                } else {
                    finish({
                        state: 'failed',
                        error:
                            request.status === 413
                                ? 'This file is larger than the vault accepts.'
                                : `Upload failed (${request.status}). Check the file and try again.`,
                    });
                }
            };
            request.onerror = () => finish({ state: 'failed', error: 'Connection dropped. Try this file again.' });
            // Cancelling sets the state itself; this only catches aborts from elsewhere.
            request.onabort = () => {
                if (requests.current.has(upload.id)) finish({ state: 'cancelled', error: undefined });
            };
            request.send(data);
        },
        [flushProgress, patch, refreshLibrary],
    );

    // Keeps `parallel` uploads running while any are waiting.
    useEffect(() => {
        let running = uploads.filter((upload) => upload.state === 'sending').length;
        const starting: Upload[] = [];
        for (const upload of uploads) {
            if (running >= parallel) break;
            if (upload.state !== 'waiting' || requests.current.has(upload.id)) continue;
            starting.push(upload);
            running++;
        }
        if (!starting.length) return;
        const ids = new Set(starting.map((upload) => upload.id));
        setUploads((current) =>
            current.map((upload) => (ids.has(upload.id) ? { ...upload, state: 'sending', percent: 0 } : upload)),
        );
        starting.forEach(start);
    }, [uploads, parallel, start]);

    const busy = uploads.some(isActive);

    useEffect(() => {
        if (!busy) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [busy]);

    useEffect(
        () => () => {
            if (frame.current !== null) cancelAnimationFrame(frame.current);
            if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
        },
        [],
    );

    const add = useCallback((files: File[], folderId: string) => {
        if (!files.length) return;
        setUploads((current) => [
            ...current,
            ...files.map((file) => ({ id: ++nextId.current, file, folderId, state: 'waiting' as const, percent: 0 })),
        ]);
    }, []);

    const cancel = useCallback((id: number) => {
        const request = requests.current.get(id);
        requests.current.delete(id);
        pendingProgress.current.delete(id);
        request?.abort();
        setUploads((current) =>
            current.map((upload) =>
                upload.id === id && isActive(upload) ? { ...upload, state: 'cancelled', error: undefined } : upload,
            ),
        );
    }, []);

    const retry = useCallback((id: number) => patch(id, { state: 'waiting', percent: 0, error: undefined }), [patch]);

    const clear = useCallback(() => setUploads((current) => current.filter(isActive)), []);

    const queue = useMemo(
        () => ({ uploads, parallel, setParallel, add, cancel, retry, clear, busy }),
        [uploads, parallel, add, cancel, retry, clear, busy],
    );

    return <UploadContext.Provider value={queue}>{children}</UploadContext.Provider>;
};

/** Counts and a size-weighted overall percentage. */
const summarize = (uploads: Upload[]) => {
    let total = 0;
    let sent = 0;
    const counts = { waiting: 0, sending: 0, done: 0, failed: 0, cancelled: 0 } satisfies Record<UploadState, number>;
    for (const upload of uploads) {
        counts[upload.state]++;
        if (upload.state === 'cancelled') continue;
        total += upload.file.size;
        sent += upload.state === 'done' ? upload.file.size : (upload.file.size * upload.percent) / 100;
    }
    return { counts, percent: total ? (sent / total) * 100 : 0 };
};

const statusOf = (upload: Upload) => {
    switch (upload.state) {
        case 'done':
            return 'Uploaded · encrypting in background';
        case 'failed':
            return 'Failed';
        case 'cancelled':
            return 'Cancelled';
        case 'waiting':
            return `${formatBytes(upload.file.size)} · waiting`;
        default:
            return `${formatBytes(upload.file.size)} · ${upload.percent}%`;
    }
};

/** One row of the queue: name, state, progress and the action that fits. */
const UploadRow = ({ upload, compact = false }: { upload: Upload; compact?: boolean }) => {
    const { cancel, retry } = useUploads();

    return (
        <li className={cn('flex items-center gap-3', compact ? 'py-2' : 'py-4 first:pt-0 last:pb-0')}>
            <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3 text-sm">
                    <span className={cn('truncate', compact ? 'text-xs font-medium' : 'font-medium')}>
                        {upload.file.name}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{statusOf(upload)}</span>
                </div>
                {upload.state === 'sending' ? (
                    <Progress
                        value={upload.percent}
                        className={compact ? 'mt-1.5 [&_[data-slot=progress-track]]:h-1.5' : 'mt-2'}
                    />
                ) : null}
                {upload.error ? <p className="mt-1 text-xs text-destructive">{upload.error}</p> : null}
            </div>
            {upload.state === 'done' ? <CheckIcon className="size-4 shrink-0 text-primary" /> : null}
            {isActive(upload) ? (
                <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Cancel ${upload.file.name}`}
                    onClick={() => cancel(upload.id)}
                >
                    <XIcon />
                </Button>
            ) : null}
            {upload.state === 'failed' || upload.state === 'cancelled' ? (
                <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Retry ${upload.file.name}`}
                    onClick={() => retry(upload.id)}
                >
                    <RotateCcwIcon />
                </Button>
            ) : null}
        </li>
    );
};

/** A small floating panel that follows you around the app while files upload. */
const UploadTray = ({ hidden = false }: { hidden?: boolean }) => {
    const { uploads, busy, clear } = useUploads();
    const [open, setOpen] = useState(true);
    if (hidden || !uploads.length) return null;
    const { counts, percent } = summarize(uploads);
    const title = busy
        ? `Uploading ${counts.sending + counts.waiting} ${counts.sending + counts.waiting === 1 ? 'file' : 'files'}`
        : counts.failed
          ? `${counts.failed} ${counts.failed === 1 ? 'upload' : 'uploads'} failed`
          : 'Uploads finished';

    return (
        <div
            role="region"
            aria-label="Uploads"
            className="fixed right-4 bottom-4 z-40 flex w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl"
        >
            <div className="flex items-center gap-2 p-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <UploadIcon className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-sm font-medium">{title}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {counts.done} of {uploads.length - counts.cancelled} done · {Math.floor(percent)}%
                    </span>
                </div>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={open ? 'Collapse uploads' : 'Expand uploads'}
                    aria-expanded={open}
                    onClick={() => setOpen((value) => !value)}
                >
                    {open ? <ChevronDownIcon /> : <ChevronUpIcon />}
                </Button>
                {!busy ? (
                    <Button variant="ghost" size="icon-sm" aria-label="Dismiss uploads" onClick={clear}>
                        <XIcon />
                    </Button>
                ) : null}
            </div>
            {busy ? <Progress value={percent} className="px-3 pb-3 [&_[data-slot=progress-track]]:h-1.5" /> : null}
            {open ? (
                <ul className="max-h-64 divide-y overflow-y-auto border-t px-3">
                    {uploads.map((upload) => (
                        <UploadRow key={upload.id} upload={upload} compact />
                    ))}
                </ul>
            ) : null}
        </div>
    );
};

export { UploadProvider, UploadRow, UploadTray, summarize, useUploads };
export type { Upload };
