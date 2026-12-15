import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import { router } from '@inertiajs/react';
import { CheckIcon, UploadIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

interface Upload {
    name: string;
    size: number;
    percent: number;
    state: 'waiting' | 'sending' | 'done' | 'failed';
}

/**
 * Picks files and sends them one at a time. Each file is encrypted by the server
 * as soon as it arrives; thumbnails and tags follow in the background.
 */
const UploadButton = ({ folderId }: { folderId: number | null }) => {
    const input = useRef<HTMLInputElement>(null);
    const [uploads, setUploads] = useState<Upload[]>([]);
    const busy = uploads.some((upload) => upload.state === 'waiting' || upload.state === 'sending');

    const update = (index: number, change: Partial<Upload>) =>
        setUploads((current) => current.map((upload, at) => (at === index ? { ...upload, ...change } : upload)));

    const send = (file: File, index: number) =>
        new Promise<void>((resolve) => {
            const data = new FormData();
            data.append('file', file);
            if (folderId) data.append('folder_id', String(folderId));

            update(index, { state: 'sending' });
            router.post('/media', data, {
                preserveScroll: true,
                preserveState: true,
                onProgress: (progress) => update(index, { percent: progress?.percentage ?? 0 }),
                onSuccess: () => update(index, { state: 'done', percent: 100 }),
                onError: (errors) => {
                    update(index, { state: 'failed' });
                    toast.error(`${file.name}: ${Object.values(errors)[0] ?? 'The upload failed.'}`);
                },
                onNetworkError: () => {
                    update(index, { state: 'failed' });
                    toast.error(`${file.name}: the connection dropped.`);
                    return false;
                },
                onFinish: () => resolve(),
            });
        });

    const start = async (files: FileList | null) => {
        if (!files?.length) return;
        const list = Array.from(files);
        setUploads(list.map((file) => ({ name: file.name, size: file.size, percent: 0, state: 'waiting' })));

        for (const [index, file] of list.entries()) {
            await send(file, index);
        }
        if (input.current) input.current.value = '';
    };

    return (
        <>
            <input ref={input} type="file" multiple hidden onChange={(event) => void start(event.target.files)} />
            <Button size="sm" onClick={() => input.current?.click()} disabled={busy} aria-label="Upload files">
                <UploadIcon data-icon="inline-start" />
                <span className="hidden sm:inline">Upload</span>
            </Button>
            {uploads.length ? (
                <Card
                    className="fixed right-4 bottom-4 z-40 w-80 animate-in rounded-2xl shadow-xl fade-in slide-in-from-bottom-2"
                    size="sm"
                >
                    <CardContent className="flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                            <span className="text-sm font-medium">
                                {busy
                                    ? `Uploading ${uploads.filter((upload) => upload.state === 'done').length + 1} of ${uploads.length}`
                                    : 'Uploads finished'}
                            </span>
                            {!busy ? (
                                <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    aria-label="Close"
                                    onClick={() => setUploads([])}
                                >
                                    <XIcon />
                                </Button>
                            ) : null}
                        </div>
                        <ul className="flex max-h-56 flex-col gap-2.5 overflow-y-auto">
                            {uploads.map((upload, index) => (
                                <li key={`${upload.name}-${index}`} className="flex flex-col gap-1">
                                    <div className="flex items-center gap-2 text-xs">
                                        <span className="min-w-0 flex-1 truncate">{upload.name}</span>
                                        {upload.state === 'done' ? (
                                            <CheckIcon className="size-3.5 text-primary" />
                                        ) : (
                                            <span className="text-muted-foreground tabular-nums">
                                                {upload.state === 'failed' ? 'Failed' : formatBytes(upload.size)}
                                            </span>
                                        )}
                                    </div>
                                    {upload.state === 'sending' ? <Progress value={upload.percent} /> : null}
                                </li>
                            ))}
                        </ul>
                    </CardContent>
                </Card>
            ) : null}
        </>
    );
};

export { UploadButton };
