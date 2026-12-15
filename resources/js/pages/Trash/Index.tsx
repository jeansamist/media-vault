import { AppShell } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { MediaThumb } from '@/components/media-thumb';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { KIND_ICONS } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Folder, Media } from '@/types/vault';
import { Head, Link, router } from '@inertiajs/react';
import { RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Props {
    media: Media[];
    folders: Folder[];
}

/** What a bulk action covers: the picked items, or everything in the trash. */
type Scope = { all: true } | { ids: number[] };

const daysLeft = (trashedAt: string) =>
    Math.max(0, 30 - Math.floor((Date.now() - new Date(trashedAt).getTime()) / 86_400_000));

const items = (count: number) => (count === 1 ? '1 item' : `${count} items`);

export default function Trash({ media, folders }: Props) {
    const [selected, setSelected] = useState<Set<number>>(() => new Set());
    const [deleting, setDeleting] = useState<Scope | null>(null);
    const [busy, setBusy] = useState(false);

    // Drop picks that left the trash (restored or deleted).
    useEffect(() => {
        setSelected((current) => {
            const present = new Set(media.map((item) => item.id));
            const next = new Set([...current].filter((id) => present.has(id)));
            return next.size === current.size ? current : next;
        });
    }, [media]);

    const picking = selected.size > 0;
    const everything = media.length > 0 && selected.size === media.length;
    const scope = (): Scope => (picking && !everything ? { ids: [...selected] } : { all: true });
    const count = (target: Scope) => ('all' in target ? media.length : target.ids.length);

    const toggle = (id: number) =>
        setSelected((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const send = (method: 'patch' | 'delete', target: Scope) => {
        const data = 'all' in target ? { all: true, ids: [] } : { ids: target.ids };
        router.visit('/trash/selection', {
            method,
            data,
            preserveScroll: true,
            onStart: () => setBusy(true),
            onFinish: () => setBusy(false),
            onSuccess: () => {
                setSelected(new Set());
                setDeleting(null);
            },
        });
    };

    return (
        <AppShell title="Trash" folders={folders}>
            <Head title="Trash" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
                <header className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-semibold tracking-tight">Trash</h1>
                        <p className="mt-2 text-muted-foreground">
                            Items stay here for 30 days, then their encrypted files are permanently deleted.
                        </p>
                    </div>
                    {media.length ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" size="sm" disabled={busy} onClick={() => send('patch', scope())}>
                                <RotateCcwIcon data-icon="inline-start" />
                                {picking && !everything ? `Restore ${items(selected.size)}` : 'Restore all'}
                            </Button>
                            <Button
                                variant="destructive"
                                size="sm"
                                disabled={busy}
                                onClick={() => setDeleting(scope())}
                            >
                                <Trash2Icon data-icon="inline-start" />
                                {picking && !everything ? `Delete ${items(selected.size)}` : 'Empty trash'}
                            </Button>
                        </div>
                    ) : null}
                </header>

                {media.length ? (
                    <>
                        <div className="flex items-center gap-3 text-sm">
                            <label className="flex cursor-pointer items-center gap-2">
                                <Checkbox
                                    checked={everything}
                                    indeterminate={picking && !everything}
                                    onCheckedChange={(checked) =>
                                        setSelected(checked ? new Set(media.map((item) => item.id)) : new Set())
                                    }
                                    aria-label="Select all"
                                />
                                {picking ? `${selected.size} of ${media.length} selected` : 'Select all'}
                            </label>
                            {picking ? (
                                <Button variant="ghost" size="xs" onClick={() => setSelected(new Set())}>
                                    Clear
                                </Button>
                            ) : null}
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                            {media.map((item) => {
                                const Icon = KIND_ICONS[item.kind];
                                const remaining = item.trashed_at ? daysLeft(item.trashed_at) : 30;
                                const checked = selected.has(item.id);
                                return (
                                    <Card
                                        key={item.id}
                                        className={cn(
                                            'relative overflow-hidden rounded-2xl',
                                            checked && 'ring-2 ring-primary',
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => toggle(item.id)}
                                            aria-pressed={checked}
                                            aria-label={`${checked ? 'Deselect' : 'Select'} ${item.title}`}
                                            className="relative block text-left"
                                        >
                                            <MediaThumb media={item} preview={false} className="aspect-video" />
                                            <span className="absolute top-3 left-3 rounded-md bg-background/90 p-1 shadow">
                                                <Checkbox
                                                    checked={checked}
                                                    tabIndex={-1}
                                                    className="pointer-events-none"
                                                />
                                            </span>
                                        </button>
                                        <CardContent className="flex flex-col gap-4 p-4">
                                            <div className="min-w-0">
                                                <p className="truncate font-medium">{item.title}</p>
                                                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                                                    <Icon className="size-3.5" />
                                                    {item.kind} · {remaining === 1 ? '1 day' : `${remaining} days`}{' '}
                                                    until permanent deletion
                                                </p>
                                            </div>
                                            <div className="flex gap-2">
                                                <Button
                                                    className="flex-1"
                                                    variant="outline"
                                                    disabled={busy}
                                                    onClick={() => send('patch', { ids: [item.id] })}
                                                >
                                                    <RotateCcwIcon data-icon="inline-start" /> Restore
                                                </Button>
                                                <Button
                                                    variant="destructive"
                                                    disabled={busy}
                                                    onClick={() => setDeleting({ ids: [item.id] })}
                                                >
                                                    <Trash2Icon data-icon="inline-start" /> Delete now
                                                </Button>
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    </>
                ) : (
                    <div className="rounded-3xl border border-dashed px-6 py-16 text-center">
                        <Trash2Icon className="mx-auto size-8 text-muted-foreground" />
                        <h2 className="mt-4 text-lg font-semibold">Trash is empty</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                            Deleted media will stay here for 30 days so you can restore it.
                        </p>
                        <Button className="mt-5" variant="outline" render={<Link href="/" />}>
                            Back to library
                        </Button>
                    </div>
                )}
            </div>

            <AlertDialog open={deleting !== null} onOpenChange={(open) => (open ? null : setDeleting(null))}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {deleting && 'all' in deleting
                                ? 'Empty the trash?'
                                : `Permanently delete ${items(deleting ? count(deleting) : 0)}?`}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {deleting && 'all' in deleting
                                ? `All ${items(media.length)} and their encrypted files will be deleted. This cannot be undone.`
                                : 'Their encrypted files will be deleted. This cannot be undone.'}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            disabled={busy}
                            onClick={() => deleting && send('delete', deleting)}
                        >
                            Delete permanently
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppShell>
    );
}

Trash.layout = AppLayout;
