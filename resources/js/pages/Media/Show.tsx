import { AppShell, LinkButton } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { LiveBadge, PageHeader } from '@/components/blocks/page-header/page-header';
import { MediaForm } from '@/components/forms/media.form';
import { MoveForm } from '@/components/forms/move.form';
import { JustifiedGallery } from '@/components/blocks/gallery/media-bento';
import { MediaThumb } from '@/components/media-thumb';
import { VaultPlayer } from '@/components/vault-player';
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
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { formatBytes, formatDuration } from '@/lib/format';
import { KIND_ICONS, fileUrl, hostOf, recordView, streamUrl } from '@/lib/media';
import { relativeTime } from '@/lib/time';
import { useLiveReload } from '@/hooks/use-live-reload';
import type { Folder, Media } from '@/types/vault';
import { cn } from '@/lib/utils';
import { Link, router } from '@inertiajs/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    DownloadIcon,
    ExternalLinkIcon,
    FileIcon,
    FolderInputIcon,
    MoreHorizontalIcon,
    PencilIcon,
    SparklesIcon,
    Trash2Icon,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
    media: Media;
    related: Media[];
    trail: Folder[];
    folders: Folder[];
    /** The newer and older photo around this one, for the arrows. */
    previous?: Media | null;
    next?: Media | null;
}

export default function Show({ media, related, trail, folders, previous = null, next = null }: Props) {
    const [editing, setEditing] = useState(false);
    const [moving, setMoving] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const analyzing = media.analysis === 'pending' || media.analysis === 'running';
    const analysisStalled =
        media.status === 'ready' &&
        media.analysis === 'pending' &&
        Date.now() - new Date(media.updated_at).getTime() > 2 * 60 * 1000;
    useLiveReload(`/events/media/${media.id}`, ['media', 'related'], analyzing);

    const KindIcon = KIND_ICONS[media.kind];

    const source = hostOf(media.source_url);
    const added = relativeTime(media.created_at);
    const facts = [
        formatBytes(media.size),
        media.width && media.height ? `${media.width}×${media.height}` : null,
        formatDuration(media.duration),
        media.mime,
    ].filter(Boolean);

    return (
        <AppShell title={media.title} folders={folders} currentFolder={media.folder_id}>
            <PageHeader
                crumbs={[
                    { label: 'Library', href: '/' },
                    ...trail.map((folder) => ({
                        label: folder.name,
                        href: `/?folder=${folder.id}`,
                    })),
                    { label: media.title },
                ]}
                title={media.title}
                badge={
                    analyzing ? (
                        <LiveBadge>Analyzing</LiveBadge>
                    ) : (
                        <Badge variant="outline" className="gap-1 font-normal">
                            <KindIcon /> {KIND_NAMES[media.kind]}
                        </Badge>
                    )
                }
                description={facts.join(' · ')}
                meta={
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {added ? <span>Added {added}</span> : null}
                        {source ? (
                            <a
                                href={media.source_url!}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="inline-flex items-center gap-1 hover:text-foreground"
                            >
                                <ExternalLinkIcon className="size-3" /> From {source}
                            </a>
                        ) : null}
                    </span>
                }
                actions={
                    <>
                        <Button size="sm" variant="outline" render={<a href={fileUrl(media)} />} nativeButton={false}>
                            <DownloadIcon data-icon="inline-start" /> Download
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                            <PencilIcon data-icon="inline-start" /> Edit
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setMoving(true)}>
                            <FolderInputIcon data-icon="inline-start" /> Move
                        </Button>
                        {media.status === 'ready' && (media.analysis === 'failed' || analysisStalled) ? (
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => router.post(`/media/${media.id}/elements`)}
                            >
                                <SparklesIcon data-icon="inline-start" /> Generate elements
                            </Button>
                        ) : null}
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
                            >
                                <MoreHorizontalIcon />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
                                    <Trash2Icon /> Move to trash
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </>
                }
            />

            <div className="flex min-w-0 flex-col gap-4">
                <SwipeArea previous={previous?.id ?? null} next={next?.id ?? null}>
                    <Viewer media={media} previous={previous?.id ?? null} next={next?.id ?? null} />
                </SwipeArea>
                {previous || next ? <Neighbours previous={previous} next={next} /> : null}

                <div className="flex flex-wrap items-center gap-1.5">
                    {media.tags.map((tag) => (
                        <Badge
                            key={tag}
                            variant="secondary"
                            className="h-7 px-2.5 font-normal"
                            render={<Link href={`/?tag=${encodeURIComponent(tag)}`} prefetch />}
                        >
                            #{tag}
                        </Badge>
                    ))}
                    {analyzing ? (
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Spinner className="size-3" /> Tags and a thumbnail are on the way
                        </span>
                    ) : null}
                    {!media.tags.length && !analyzing ? (
                        <Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
                            <PencilIcon data-icon="inline-start" /> Add tags
                        </Button>
                    ) : null}
                </div>
            </div>

            <section className="flex flex-col gap-5 border-t pt-8" aria-labelledby="related-heading">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex flex-col gap-1">
                        <h2
                            id="related-heading"
                            className="flex items-center gap-2 text-xl font-semibold tracking-tight"
                        >
                            More like this
                            {related.length ? (
                                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                                    {related.length}
                                </span>
                            ) : null}
                        </h2>
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <SparklesIcon className="size-3.5" />
                            {related.length
                                ? 'Picked by look, tags and folder'
                                : 'Suggestions show up as your vault grows.'}
                        </p>
                    </div>
                    {related.length ? (
                        <LinkButton href="/feed" variant="outline" size="sm">
                            Open feed
                        </LinkButton>
                    ) : null}
                </div>
                {related.length ? <JustifiedGallery media={related} size="medium" /> : null}
            </section>

            <Dialog open={editing} onOpenChange={setEditing}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Edit details</DialogTitle>
                        <DialogDescription>Change the title and tags. The file stays as it is.</DialogDescription>
                    </DialogHeader>
                    {editing ? <MediaForm media={media} onDone={() => setEditing(false)} /> : null}
                </DialogContent>
            </Dialog>

            <Dialog open={moving} onOpenChange={setMoving}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Move to a folder</DialogTitle>
                        <DialogDescription>Choose where “{media.title}” lives.</DialogDescription>
                    </DialogHeader>
                    {moving ? <MoveForm media={media} folders={folders} onDone={() => setMoving(false)} /> : null}
                </DialogContent>
            </Dialog>

            <AlertDialog open={deleting} onOpenChange={setDeleting}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Move “{media.title}” to trash?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This media will stay in trash for 30 days. You can restore it at any time before its
                            encrypted files are permanently deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Keep it</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => router.delete(`/media/${media.id}`)}>
                            Move to trash
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppShell>
    );
}

Show.layout = AppLayout;

const KIND_NAMES: Record<Media['kind'], string> = {
    video: 'Video',
    image: 'Photo',
    audio: 'Audio',
    document: 'Document',
    file: 'File',
};

/** The right way to show each kind: a player, the picture, an audio bar, a PDF, or a download. */
const Viewer = ({ media, previous, next }: { media: Media; previous: number | null; next: number | null }) => {
    switch (media.kind) {
        case 'video':
            return <VaultPlayer media={media} autoPlay className="aspect-video rounded-2xl" />;
        case 'image':
            return <ImageViewer media={media} previous={previous} next={next} />;
        case 'audio':
            return (
                <div className="flex flex-col items-center gap-4 rounded-2xl border bg-card p-6">
                    <MediaThumb media={media} showDuration={false} className="aspect-square w-48 rounded-2xl" />
                    <AudioViewer media={media} />
                </div>
            );
        default:
            return media.mime === 'application/pdf' || media.mime.startsWith('text/') ? (
                <iframe
                    src={streamUrl(media)}
                    title={media.title}
                    className="h-[75svh] w-full rounded-2xl border bg-card"
                    sandbox="allow-same-origin allow-scripts"
                />
            ) : (
                <Empty className="border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <FileIcon />
                        </EmptyMedia>
                        <EmptyTitle>{media.file_name}</EmptyTitle>
                        <EmptyDescription>
                            This kind of file can't be previewed here. Download it to open it on your computer.
                        </EmptyDescription>
                    </EmptyHeader>
                    <Button render={<a href={fileUrl(media)} />} nativeButton={false}>
                        <DownloadIcon data-icon="inline-start" /> Download
                    </Button>
                </Empty>
            );
    }
};

/** Looking at a photo counts as a view after a few seconds. */
const ImageViewer = ({ media, previous, next }: { media: Media; previous: number | null; next: number | null }) => {
    // ← and → step through photos, unless typing in a field.
    useEffect(() => {
        const keyboard = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const to = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : null;
            if (to === null) return;
            event.preventDefault();
            router.visit(`/media/${to}`, STEP);
        };
        window.addEventListener('keydown', keyboard);
        return () => window.removeEventListener('keydown', keyboard);
    }, [previous, next]);

    useEffect(() => {
        const opened = Date.now();
        return () => {
            const seconds = (Date.now() - opened) / 1000;
            if (seconds >= 1)
                recordView(media, {
                    seconds,
                    duration: null,
                    skipped: false,
                    surface: 'player',
                });
        };
    }, [media]);

    return (
        // A fixed stage, so stepping between tall and wide photos doesn't resize the page.
        <div className="group relative flex h-[min(78svh,52rem)] items-center justify-center overflow-hidden rounded-2xl bg-black">
            <img
                key={media.id}
                src={streamUrl(media)}
                alt={media.title}
                decoding="async"
                fetchPriority="high"
                className="size-full object-contain"
            />
            <PhotoArrow to={previous} side="left" />
            <PhotoArrow to={next} side="right" />
        </div>
    );
};

/** Moving between photos keeps "More like this" as it is instead of recomputing it. */
const STEP: { only: string[]; preserveScroll: boolean; preserveState: boolean } = {
    only: ['media', 'previous', 'next', 'trail'],
    preserveScroll: true,
    preserveState: true,
};

const go = (id: number | null) => {
    if (id !== null) router.visit(`/media/${id}`, STEP);
};

/**
 * Swipe left for the next item and right for the previous one: by touch, or with a
 * horizontal two-finger swipe on a trackpad.
 */
const SwipeArea = ({
    previous,
    next,
    children,
}: {
    previous: number | null;
    next: number | null;
    children: ReactNode;
}) => {
    const start = useRef<{ x: number; y: number } | null>(null);
    const wheel = useRef({ total: 0, last: 0, fired: false });

    return (
        <div
            className="touch-pan-y"
            onPointerDown={(event) => {
                if (event.pointerType !== 'mouse') start.current = { x: event.clientX, y: event.clientY };
            }}
            onPointerUp={(event) => {
                const from = start.current;
                start.current = null;
                if (!from) return;
                const dx = event.clientX - from.x;
                const dy = event.clientY - from.y;
                if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
                go(dx < 0 ? next : previous);
            }}
            onPointerCancel={() => (start.current = null)}
            onWheel={(event) => {
                if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
                const state = wheel.current;
                const now = event.timeStamp;
                // One gesture is a burst of wheel events; act once per burst.
                if (now - state.last > 300) {
                    state.total = 0;
                    state.fired = false;
                }
                state.last = now;
                state.total += event.deltaX;
                if (state.fired || Math.abs(state.total) < 120) return;
                state.fired = true;
                go(state.total > 0 ? next : previous);
            }}
        >
            {children}
        </div>
    );
};

/** What comes before and after, as small cards under the viewer. */
const Neighbours = ({ previous, next }: { previous?: Media | null; next?: Media | null }) => (
    <div className="grid grid-cols-2 gap-3">
        {previous ? <NeighbourCard media={previous} side="previous" /> : <span />}
        {next ? <NeighbourCard media={next} side="next" /> : <span />}
    </div>
);

const NeighbourCard = ({ media, side }: { media: Media; side: 'previous' | 'next' }) => {
    const Icon = side === 'previous' ? ChevronLeftIcon : ChevronRightIcon;
    return (
        <Link
            href={`/media/${media.id}`}
            {...STEP}
            className={cn(
                'group flex min-w-0 items-center gap-3 rounded-2xl border bg-card p-2 transition hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
                side === 'next' && 'flex-row-reverse text-right',
            )}
        >
            <Icon className="size-5 shrink-0 text-muted-foreground transition group-hover:text-foreground" />
            <MediaThumb media={media} fit="contain" className="aspect-video w-24 shrink-0 rounded-lg sm:w-32" />
            <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">{side === 'previous' ? 'Previous' : 'Next'}</span>
                <span className="truncate text-sm font-medium">{media.title}</span>
            </span>
        </Link>
    );
};

const PhotoArrow = ({ to, side }: { to: number | null; side: 'left' | 'right' }) => {
    if (to === null) return null;
    const Icon = side === 'left' ? ChevronLeftIcon : ChevronRightIcon;
    return (
        <Link
            href={`/media/${to}`}
            {...STEP}
            aria-label={side === 'left' ? 'Previous photo' : 'Next photo'}
            className={cn(
                'absolute top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white shadow-lg backdrop-blur-sm transition hover:bg-black/65 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
                side === 'left' ? 'left-3' : 'right-3',
            )}
        >
            <Icon className="size-6" />
        </Link>
    );
};

const AudioViewer = ({ media }: { media: Media }) => {
    const audio = useRef<HTMLAudioElement>(null);

    useEffect(() => {
        const element = audio.current;
        return () => {
            if (element && element.currentTime > 1) {
                recordView(media, {
                    seconds: element.currentTime,
                    duration: element.duration || media.duration,
                    skipped: false,
                    surface: 'player',
                });
            }
        };
    }, [media]);

    return <audio ref={audio} controls src={streamUrl(media)} className="w-full max-w-lg" preload="metadata" />;
};
