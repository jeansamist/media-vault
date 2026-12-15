import { AppShell } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { MediaThumb } from '@/components/media-thumb';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { KIND_ICONS } from '@/lib/media';
import type { Folder, Media } from '@/types/vault';
import { Head, Link, router } from '@inertiajs/react';
import { RotateCcwIcon, Trash2Icon } from 'lucide-react';

interface Props {
    media: Media[];
    folders: Folder[];
}

const daysLeft = (trashedAt: string) =>
    Math.max(0, 30 - Math.floor((Date.now() - new Date(trashedAt).getTime()) / 86_400_000));

export default function Trash({ media, folders }: Props) {
    return (
        <AppShell title="Trash" folders={folders}>
            <Head title="Trash" />
            <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
                <header>
                    <h1 className="text-3xl font-semibold tracking-tight">Trash</h1>
                    <p className="mt-2 text-muted-foreground">
                        Items stay here for 30 days, then their encrypted files are permanently deleted.
                    </p>
                </header>

                {media.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {media.map((item) => {
                            const Icon = KIND_ICONS[item.kind];
                            const remaining = item.trashed_at ? daysLeft(item.trashed_at) : 30;
                            return (
                                <Card key={item.id} className="overflow-hidden rounded-2xl">
                                    <MediaThumb media={item} className="aspect-video" />
                                    <CardContent className="flex flex-col gap-4 p-4">
                                        <div className="min-w-0">
                                            <p className="truncate font-medium">{item.title}</p>
                                            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                                                <Icon className="size-3.5" />
                                                {item.kind} · {remaining === 1 ? '1 day' : `${remaining} days`} until
                                                permanent deletion
                                            </p>
                                        </div>
                                        <div className="flex gap-2">
                                            <Button
                                                className="flex-1"
                                                variant="outline"
                                                onClick={() => router.post(`/trash/${item.id}/restore`)}
                                            >
                                                <RotateCcwIcon data-icon="inline-start" /> Restore
                                            </Button>
                                            <Button
                                                variant="destructive"
                                                onClick={() => {
                                                    if (
                                                        window.confirm(
                                                            `Permanently delete “${item.title}”? This cannot be undone.`,
                                                        )
                                                    ) {
                                                        router.delete(`/trash/${item.id}`);
                                                    }
                                                }}
                                            >
                                                <Trash2Icon data-icon="inline-start" /> Delete now
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            );
                        })}
                    </div>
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
        </AppShell>
    );
}

Trash.layout = AppLayout;
