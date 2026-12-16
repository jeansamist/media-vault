import { AppShell } from '@/components/app-shell';
import { PageHeader } from '@/components/blocks/page-header/page-header';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { AppLayout } from '@/layouts/app-layout';
import { formatBytes, formatDuration } from '@/lib/format';
import type { Folder, Media } from '@/types/vault';
import { Link, router } from '@inertiajs/react';
import {
    CopyIcon,
    FileWarningIcon,
    ShieldCheckIcon,
    SkipForwardIcon,
    SparklesIcon,
    Trash2Icon,
    type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

type Reason = 'skipped' | 'broken' | 'duplicate';

interface Props {
    skipped: { media: Media; views: number; skips: number }[];
    broken: { media: Media; reason: string }[];
    duplicates: Media[][];
    folders: Folder[];
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const VISIT = { preserveScroll: true, preserveState: true } as const;

const trash = (ids: number[]) => router.post('/trash/bulk', { ids }, VISIT);
const keep = (ids: number[], reason: Reason) => router.post('/clean/kept', { ids, reason }, VISIT);

const describe = (media: Media) =>
    [
        formatDuration(media.duration),
        media.width && media.height ? `${media.width}×${media.height}` : null,
        formatBytes(media.size),
    ]
        .filter(Boolean)
        .join(' · ');

export default function Clean({ skipped, broken, duplicates, folders }: Props) {
    const [tab, setTab] = useState<string>(() =>
        duplicates.length ? 'duplicates' : skipped.length ? 'skipped' : broken.length ? 'broken' : 'duplicates',
    );
    const [confirm, setConfirm] = useState<{ ids: number[]; label: string } | null>(null);

    const spare = duplicates.flatMap((group) => group.slice(1));
    const spareBytes = spare.reduce((sum, media) => sum + media.size, 0);
    const total = skipped.length + broken.length + duplicates.length;

    return (
        <AppShell title="Clean up" folders={folders}>
            <PageHeader
                crumbs={[{ label: 'Library', href: '/' }, { label: 'Clean up' }]}
                icon={SparklesIcon}
                title="Clean up"
                description={
                    total
                        ? `${plural(total, 'suggestion')}. Nothing is deleted outright: trashed items can be restored for 30 days.`
                        : 'Suggestions for what to clear out of the vault.'
                }
                tabs={[
                    { value: 'duplicates', label: 'Near-duplicates', icon: CopyIcon, count: duplicates.length },
                    { value: 'skipped', label: 'Always skipped', icon: SkipForwardIcon, count: skipped.length },
                    { value: 'broken', label: 'Looks broken', icon: FileWarningIcon, count: broken.length },
                ]}
                tab={tab}
                onTabChange={setTab}
            />

            {tab === 'duplicates' ? (
                duplicates.length ? (
                    <Section
                        summary={`${plural(duplicates.length, 'group')} of items that look the same. The first in each is the sharpest copy. Trashing the others frees ${formatBytes(spareBytes)}.`}
                        action={
                            <Button
                                size="sm"
                                variant="destructive"
                                onClick={() =>
                                    setConfirm({
                                        ids: spare.map((media) => media.id),
                                        label: `${spare.length} extra ${spare.length === 1 ? 'copy' : 'copies'}`,
                                    })
                                }
                            >
                                <Trash2Icon data-icon="inline-start" /> Keep the best of each
                            </Button>
                        }
                    >
                        {duplicates.map((group) => (
                            <DuplicateGroup key={group.map((media) => media.id).join('-')} group={group} />
                        ))}
                    </Section>
                ) : (
                    <Clear icon={CopyIcon} title="No near-duplicates">
                        Nothing in the vault looks like a copy of something else.
                    </Clear>
                )
            ) : null}

            {tab === 'skipped' ? (
                skipped.length ? (
                    <Section
                        summary="Opened at least twice and every time scrolled past or left in the first seconds."
                        action={
                            <Button
                                size="sm"
                                variant="destructive"
                                onClick={() =>
                                    setConfirm({
                                        ids: skipped.map(({ media }) => media.id),
                                        label: plural(skipped.length, 'item'),
                                    })
                                }
                            >
                                <Trash2Icon data-icon="inline-start" /> Trash all
                            </Button>
                        }
                    >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {skipped.map(({ media, views, skips }) => (
                                <Row
                                    key={media.id}
                                    media={media}
                                    reason="skipped"
                                    note={`Seen ${plural(views, 'time')}, skipped ${skips === views ? 'every time' : plural(skips, 'time')}`}
                                />
                            ))}
                        </div>
                    </Section>
                ) : (
                    <Clear icon={SkipForwardIcon} title="Nothing you always skip">
                        Items you scroll past every time they come up will show here.
                    </Clear>
                )
            ) : null}

            {tab === 'broken' ? (
                broken.length ? (
                    <Section
                        summary="Failed imports, empty files and videos that likely won't play."
                        action={
                            <Button
                                size="sm"
                                variant="destructive"
                                onClick={() =>
                                    setConfirm({
                                        ids: broken.map(({ media }) => media.id),
                                        label: plural(broken.length, 'item'),
                                    })
                                }
                            >
                                <Trash2Icon data-icon="inline-start" /> Trash all
                            </Button>
                        }
                    >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            {broken.map(({ media, reason }) => (
                                <Row key={media.id} media={media} reason="broken" note={reason} />
                            ))}
                        </div>
                    </Section>
                ) : (
                    <Clear icon={FileWarningIcon} title="Nothing looks broken">
                        Every item imported, encrypted and opens fine.
                    </Clear>
                )
            ) : null}

            <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Move {confirm?.label} to the trash?</AlertDialogTitle>
                        <AlertDialogDescription>
                            You can restore them from the trash for 30 days.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => {
                                if (confirm) trash(confirm.ids);
                                setConfirm(null);
                            }}
                        >
                            Move to trash
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppShell>
    );
}

const Section = ({ summary, action, children }: { summary: string; action: ReactNode; children: ReactNode }) => (
    <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-sm text-muted-foreground">{summary}</p>
            {action}
        </div>
        {children}
    </section>
);

const Clear = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) => (
    <Empty className="border">
        <EmptyHeader>
            <EmptyMedia variant="icon">
                <Icon />
            </EmptyMedia>
            <EmptyTitle>{title}</EmptyTitle>
            <EmptyDescription>{children}</EmptyDescription>
        </EmptyHeader>
    </Empty>
);

/** One suggestion: what it is, why it's here, and keep or trash. */
const Row = ({ media, reason, note }: { media: Media; reason: Reason; note: string }) => (
    <div className="flex gap-3 rounded-2xl border bg-card p-2.5">
        <Link href={`/media/${media.id}`} className="shrink-0">
            <MediaThumb media={media} className="aspect-video w-32 rounded-xl" />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Link href={`/media/${media.id}`} className="truncate text-sm font-medium hover:underline">
                {media.title || media.file_name}
            </Link>
            <span className="line-clamp-2 text-xs text-muted-foreground">{note}</span>
            <div className="mt-auto flex items-center gap-1.5 pt-1">
                <Button size="xs" variant="outline" onClick={() => keep([media.id], reason)}>
                    <ShieldCheckIcon data-icon="inline-start" /> Keep
                </Button>
                <Button size="xs" variant="ghost" className="text-destructive" onClick={() => trash([media.id])}>
                    <Trash2Icon data-icon="inline-start" /> Trash
                </Button>
            </div>
        </div>
    </div>
);

/** Items that look the same, side by side, best copy first. */
const DuplicateGroup = ({ group }: { group: Media[] }) => {
    const [best, ...rest] = group;
    return (
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-3">
            <div className="flex gap-3 overflow-x-auto pb-1">
                {group.map((media) => (
                    <div key={media.id} className="flex w-52 shrink-0 flex-col gap-1.5">
                        <Link href={`/media/${media.id}`} className="relative">
                            <MediaThumb media={media} className="aspect-video w-full rounded-xl" />
                            {media.id === best.id ? (
                                <Badge className="absolute top-1.5 left-1.5">Best copy</Badge>
                            ) : null}
                        </Link>
                        <span className="truncate text-xs font-medium">{media.title || media.file_name}</span>
                        <span className="truncate text-[11px] text-muted-foreground">{describe(media)}</span>
                        {media.id !== best.id ? (
                            <Button
                                size="xs"
                                variant="ghost"
                                className="self-start text-destructive"
                                onClick={() => trash([media.id])}
                            >
                                <Trash2Icon data-icon="inline-start" /> Trash this copy
                            </Button>
                        ) : null}
                    </div>
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                <Button size="sm" variant="destructive" onClick={() => trash(rest.map((media) => media.id))}>
                    <Trash2Icon data-icon="inline-start" /> Keep best, trash {plural(rest.length, 'other')}
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                        keep(
                            group.map((media) => media.id),
                            'duplicate',
                        )
                    }
                >
                    <ShieldCheckIcon data-icon="inline-start" /> They're different, keep all
                </Button>
            </div>
        </div>
    );
};

Clean.layout = AppLayout;
