import { AppShell } from '@/components/app-shell';
import { UploadRow, summarize, useUploads } from '@/components/upload-queue';
import { AppLayout } from '@/layouts/app-layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import type { Folder } from '@/types/vault';
import { Head, Link } from '@inertiajs/react';
import { FileUpIcon, FolderOpenIcon, HardDriveIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';

interface Props {
    folders: Folder[];
    current_folder: number | null;
}

export default function Uploads({ folders, current_folder }: Props) {
    const input = useRef<HTMLInputElement>(null);
    const [folderId, setFolderId] = useState(current_folder ? String(current_folder) : '');
    const [dragging, setDragging] = useState(false);
    const { uploads, parallel, setParallel, add, clear, busy } = useUploads();
    const { counts, percent } = summarize(uploads);

    const addFiles = (list: FileList | null) => {
        if (!list?.length) return;
        add(Array.from(list), folderId);
        if (input.current) input.current.value = '';
    };

    return (
        <AppShell title="Upload" folders={folders} currentFolder={current_folder}>
            <Head title="Upload to your vault" />
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-7">
                <div>
                    <p className="text-sm font-medium text-primary">YOUR VAULT, YOUR FILES</p>
                    <h1 className="mt-2 text-3xl font-semibold tracking-tight">Bring your files in</h1>
                    <p className="mt-2 max-w-2xl text-muted-foreground">
                        Files are encrypted on this computer. Thumbnails and video details are prepared in the
                        background.
                    </p>
                </div>

                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_17rem]">
                    <Card className="overflow-hidden rounded-3xl">
                        <CardContent className="p-0">
                            <button
                                type="button"
                                onClick={() => input.current?.click()}
                                onDragOver={(event) => {
                                    event.preventDefault();
                                    setDragging(true);
                                }}
                                onDragLeave={() => setDragging(false)}
                                onDrop={(event) => {
                                    event.preventDefault();
                                    setDragging(false);
                                    addFiles(event.dataTransfer.files);
                                }}
                                className={`flex min-h-72 w-full flex-col items-center justify-center gap-4 px-6 text-center transition-colors ${dragging ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
                            >
                                <span className="flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                                    <FileUpIcon className="size-8" />
                                </span>
                                <span className="text-xl font-semibold">Drop files to upload</span>
                                <span className="max-w-sm text-sm text-muted-foreground">
                                    Photos, videos, documents, and more. You can select multiple files, including large
                                    videos.
                                </span>
                                <span className="mt-1 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
                                    Choose files
                                </span>
                            </button>
                            <input
                                ref={input}
                                type="file"
                                multiple
                                hidden
                                onChange={(event) => addFiles(event.target.files)}
                            />
                        </CardContent>
                    </Card>

                    <Card className="rounded-3xl">
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">
                                <HardDriveIcon className="size-4" /> Upload settings
                            </CardTitle>
                            <CardDescription>Adjust where files go and how quickly they send.</CardDescription>
                        </CardHeader>
                        <CardContent className="flex flex-col gap-5">
                            <label className="flex flex-col gap-2 text-sm font-medium">
                                Destination folder
                                <select
                                    value={folderId}
                                    onChange={(event) => setFolderId(event.target.value)}
                                    className="h-10 rounded-xl border bg-background px-3 font-normal"
                                >
                                    <option value="">Library root</option>
                                    {folders.map((folder) => (
                                        <option key={folder.id} value={folder.id}>
                                            {folder.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="flex flex-col gap-2 text-sm font-medium">
                                Parallel uploads{' '}
                                <span className="font-normal text-muted-foreground">{parallel} at a time</span>
                                <input
                                    type="range"
                                    min="1"
                                    max="5"
                                    value={parallel}
                                    onChange={(event) => setParallel(Number(event.target.value))}
                                    className="accent-primary"
                                />
                                <span className="flex justify-between text-xs text-muted-foreground">
                                    <span>Steady</span>
                                    <span>Faster</span>
                                </span>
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
                                <CardDescription className="mt-1">
                                    {counts.done} complete · {counts.sending} uploading · {counts.waiting} waiting
                                    {counts.failed ? ` · ${counts.failed} failed` : ''}
                                </CardDescription>
                            </div>
                            {!busy ? (
                                <Button variant="ghost" size="sm" onClick={clear}>
                                    Clear list <XIcon />
                                </Button>
                            ) : null}
                        </CardHeader>
                        <CardContent className="flex flex-col gap-4">
                            {busy ? <Progress value={percent} aria-label="Overall upload progress" /> : null}
                            <ul className="divide-y">
                                {uploads.map((upload) => (
                                    <UploadRow key={upload.id} upload={upload} />
                                ))}
                            </ul>
                            <p className="text-xs text-muted-foreground">
                                Uploads keep going while you browse the rest of the vault.
                            </p>
                        </CardContent>
                    </Card>
                ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">
                        <span className="flex items-center gap-2">
                            <FolderOpenIcon className="size-4" /> Your upload queue will appear here.
                        </span>
                        <Link href="/" className="font-medium text-primary hover:underline">
                            Back to library
                        </Link>
                    </div>
                )}
            </div>
        </AppShell>
    );
}

Uploads.layout = AppLayout;
