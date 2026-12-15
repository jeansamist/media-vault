import { AppShell } from '@/components/app-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/lib/format';
import type { Folder } from '@/types/vault';
import { Head, Link } from '@inertiajs/react';
import { CheckIcon, FileUpIcon, FolderOpenIcon, HardDriveIcon, ImagesIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';

type Upload = { file: File; state: 'waiting' | 'sending' | 'done' | 'failed'; percent: number; error?: string };

interface Props {
    folders: Folder[];
    current_folder: number | null;
}

export default function Uploads({ folders, current_folder }: Props) {
    const input = useRef<HTMLInputElement>(null);
    const [folderId, setFolderId] = useState(current_folder ? String(current_folder) : '');
    const [parallel, setParallel] = useState(3);
    const [uploads, setUploads] = useState<Upload[]>([]);
    const [dragging, setDragging] = useState(false);
    const active = uploads.filter((upload) => upload.state === 'sending').length;
    const waiting = uploads.filter((upload) => upload.state === 'waiting').length;
    const done = uploads.filter((upload) => upload.state === 'done').length;
    const busy = active > 0 || waiting > 0;

    const update = (index: number, change: Partial<Upload>) =>
        setUploads((current) => current.map((upload, at) => (at === index ? { ...upload, ...change } : upload)));

    const send = (file: File, index: number) => new Promise<void>((resolve) => {
        const data = new FormData();
        data.append('file', file);
        if (folderId) data.append('folder_id', folderId);
        update(index, { state: 'sending' });
        const request = new XMLHttpRequest();
        const xsrf = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1];
        request.open('POST', '/media');
        request.setRequestHeader('Accept', 'application/json');
        request.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        request.setRequestHeader('X-Vault-Upload', '1');
        if (xsrf) request.setRequestHeader('X-XSRF-TOKEN', decodeURIComponent(xsrf));
        request.upload.onprogress = (event) => {
            if (event.lengthComputable) update(index, { percent: Math.round((event.loaded / event.total) * 100) });
        };
        request.onload = () => {
            if (request.status >= 200 && request.status < 300) {
                update(index, { state: 'done', percent: 100 });
            } else {
                update(index, { state: 'failed', error: `Upload failed (${request.status}). Check the file and try again.` });
            }
            resolve();
        };
        request.onerror = () => {
            update(index, { state: 'failed', error: 'Connection dropped. Try this file again.' });
            resolve();
        };
        request.onabort = () => {
            update(index, { state: 'failed', error: 'Upload was interrupted.' });
            resolve();
        };
        request.send(data);
    });

    const addFiles = async (list: FileList | null) => {
        if (!list?.length) return;
        const selected = Array.from(list);
        const start = uploads.length;
        setUploads((current) => [...current, ...selected.map((file) => ({ file, state: 'waiting' as const, percent: 0 }))]);
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(parallel, selected.length) }, async () => {
            while (next < selected.length) {
                const offset = next++;
                await send(selected[offset]!, start + offset);
            }
        }));
        if (input.current) input.current.value = '';
    };

    return (
        <AppShell title="Upload" folders={folders} currentFolder={current_folder}>
            <Head title="Upload to your vault" />
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-7">
                <div>
                    <p className="text-sm font-medium text-primary">YOUR VAULT, YOUR FILES</p>
                    <h1 className="mt-2 text-3xl font-semibold tracking-tight">Bring your files in</h1>
                    <p className="mt-2 max-w-2xl text-muted-foreground">Files are encrypted on this computer. Thumbnails and video details are prepared in the background.</p>
                </div>

                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_17rem]">
                    <Card className="overflow-hidden rounded-3xl">
                        <CardContent className="p-0">
                            <button
                                type="button"
                                onClick={() => input.current?.click()}
                                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                                onDragLeave={() => setDragging(false)}
                                onDrop={(event) => { event.preventDefault(); setDragging(false); void addFiles(event.dataTransfer.files); }}
                                className={`flex min-h-72 w-full flex-col items-center justify-center gap-4 px-6 text-center transition-colors ${dragging ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
                            >
                                <span className="flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary"><FileUpIcon className="size-8" /></span>
                                <span className="text-xl font-semibold">Drop files to upload</span>
                                <span className="max-w-sm text-sm text-muted-foreground">Photos, videos, documents, and more. You can select multiple files, including large videos.</span>
                                <span className="mt-1 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Choose files</span>
                            </button>
                            <input ref={input} type="file" multiple hidden onChange={(event) => void addFiles(event.target.files)} />
                        </CardContent>
                    </Card>

                    <Card className="rounded-3xl">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2"><HardDriveIcon className="size-4" /> Upload settings</CardTitle>
                            <CardDescription>Adjust where files go and how quickly they send.</CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-5">
                            <label className="flex flex-col gap-2 text-sm font-medium">
                                Destination folder
                                <select value={folderId} onChange={(event) => setFolderId(event.target.value)} disabled={busy} className="h-10 rounded-xl border bg-background px-3 font-normal">
                                    <option value="">Library root</option>
                                    {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                                </select>
                            </label>
                            <label className="flex flex-col gap-2 text-sm font-medium">
                                Parallel uploads <span className="font-normal text-muted-foreground">{parallel} at a time</span>
                                <input type="range" min="1" max="5" value={parallel} onChange={(event) => setParallel(Number(event.target.value))} disabled={busy} className="accent-primary" />
                                <span className="flex justify-between text-xs text-muted-foreground"><span>Steady</span><span>Faster</span></span>
                            </label>
                            <div className="rounded-2xl bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                                Large uploads use a little more of your connection when you increase parallel uploads.
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {uploads.length ? (
                    <Card className="rounded-3xl">
                        <CardHeader className="flex-row items-center justify-between">
                            <div>
                                <CardTitle>Upload queue</CardTitle>
                                <CardDescription className="mt-1">{done} complete · {active} uploading · {waiting} waiting</CardDescription>
                            </div>
                            {!busy ? <Button variant="ghost" size="sm" onClick={() => setUploads([])}>Clear list <XIcon /></Button> : null}
                        </CardHeader>
                        <CardContent>
                            <ul className="divide-y">
                                {uploads.map((upload, index) => (
                                    <li key={`${upload.file.name}-${index}`} className="flex items-center gap-3 py-4 first:pt-0 last:pb-0">
                                        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"><ImagesIcon className="size-4 text-muted-foreground" /></span>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-3 text-sm">
                                                <span className="truncate font-medium">{upload.file.name}</span>
                                                <span className="shrink-0 text-xs text-muted-foreground">{upload.state === 'done' ? 'Uploaded · encrypting in background' : upload.state === 'failed' ? 'Failed' : `${formatBytes(upload.file.size)}${upload.state === 'sending' ? ` · ${Math.round(upload.percent)}%` : ''}`}</span>
                                            </div>
                                            {upload.state === 'sending' ? <Progress value={upload.percent} className="mt-2" /> : null}
                                            {upload.error ? <p className="mt-1 text-xs text-destructive">{upload.error}</p> : null}
                                        </div>
                                        {upload.state === 'done' ? <CheckIcon className="size-4 shrink-0 text-primary" /> : null}
                                        {upload.state === 'waiting' ? <span className="text-xs text-muted-foreground">Waiting</span> : null}
                                    </li>
                                ))}
                            </ul>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">
                        <span className="flex items-center gap-2"><FolderOpenIcon className="size-4" /> Your upload queue will appear here.</span>
                        <Link href="/" className="font-medium text-primary hover:underline">Back to library</Link>
                    </div>
                )}
            </div>
        </AppShell>
    );
}
