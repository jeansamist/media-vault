import { AppShell, LinkButton } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { LiveBadge, PageHeader } from '@/components/blocks/page-header/page-header';
import { MediaForm } from '@/components/forms/media.form';
import { MoveForm } from '@/components/forms/move.form';
import { JustifiedGallery } from '@/components/blocks/gallery/media-bento';
import { MediaThumb } from '@/components/media-thumb';
import { VaultPlayer } from '@/components/vault-player';
import { MomentsBar } from '@/components/moments-bar';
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
import { KIND_ICONS, fileUrl, hasThumbnail, hostOf, recordView, streamUrl, thumbnailUrl } from '@/lib/media';
import { relativeTime } from '@/lib/time';
import { useLiveReload } from '@/hooks/use-live-reload';
import type { Folder, Media, Moment } from '@/types/vault';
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
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
    media: Media;
    related: Media[];
    trail: Folder[];
    folders: Folder[];
    /** The newer and older photo around this one, for the arrows. */
    previous?: Media | null;
    next?: Media | null;
    /** Up to 10 items on each side, nearest first, loaded ahead of time. */
    before?: Media[];
    after?: Media[];
    /** Saved loops of this video. */
    moments?: Moment[];
}

export default function Show({
    media,
    related,
    trail,
    folders,
    previous = null,
    next = null,
    before = [],
    after = [],
    moments = [],
}: Props) {
    useLookahead(before, after);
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
                <SwipeStage media={media} previous={previous} next={next}>
                    <Viewer media={media} previous={previous?.id ?? null} next={next?.id ?? null} />
                </SwipeStage>
                {media.kind === 'video' && media.status === 'ready' ? (
                    <MomentsBar media={media} moments={moments} video={mainVideo} />
                ) : null}
                {before.length || after.length ? <Filmstrip media={media} before={before} after={after} /> : null}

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

/** The video the media page is playing, for the moment controls. */
const mainVideo = () => document.querySelector<HTMLVideoElement>('[data-main-player] video');

/** The right way to show each kind: a player, the picture, an audio bar, a PDF, or a download. */
const Viewer = ({ media, previous, next }: { media: Media; previous: number | null; next: number | null }) => {
    switch (media.kind) {
        case 'video':
            return (
                <div data-main-player className="contents">
                    <VaultPlayer media={media} autoPlay className="aspect-video rounded-2xl" />
                </div>
            );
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
    const slide = useContext(SlideContext);
    // ← and → step through photos, unless typing in a field.
    useEffect(() => {
        const keyboard = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const direction =
                event.key === 'ArrowLeft' && previous !== null
                    ? 'previous'
                    : event.key === 'ArrowRight' && next !== null
                      ? 'next'
                      : null;
            if (!direction) return;
            event.preventDefault();
            slide?.(direction);
        };
        window.addEventListener('keydown', keyboard);
        return () => window.removeEventListener('keydown', keyboard);
    }, [previous, next, slide]);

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
            {/* The same element for every photo, decoded at once (it was preloaded), so a step
                swaps the picture instead of blanking it. */}
            <img
                src={streamUrl(media)}
                alt={media.title}
                decoding="sync"
                fetchPriority="high"
                className="size-full object-contain"
            />
        </div>
    );
};

/** Moving between photos keeps "More like this" as it is instead of recomputing it. */
const STEP: { only: string[]; preserveScroll: boolean; preserveState: boolean } = {
    only: ['media', 'previous', 'next', 'before', 'after', 'trail'],
    preserveScroll: true,
    preserveState: true,
};

/**
 * Warms the browser cache with the items on both sides, nearest first, so stepping through
 * them shows each one at once. Photos load in full; other kinds load their thumbnail.
 */
const useLookahead = (before: Media[], after: Media[]) => {
    useEffect(() => {
        const order: Media[] = [];
        for (let i = 0; i < Math.max(before.length, after.length); i++) {
            if (after[i]) order.push(after[i]);
            if (before[i]) order.push(before[i]);
        }
        const images: HTMLImageElement[] = [];
        let cancelled = false;
        let index = 0;
        // Two at a time, so the photo on screen keeps the bandwidth it needs.
        const pump = () => {
            if (cancelled || index >= order.length) return;
            const item = order[index++];
            const src = item.kind === 'image' ? streamUrl(item) : hasThumbnail(item) ? thumbnailUrl(item) : null;
            if (!src) return pump();
            const image = new Image();
            image.decoding = 'async';
            image.onload = image.onerror = pump;
            image.src = src;
            images.push(image);
        };
        pump();
        pump();
        return () => {
            cancelled = true;
            images.forEach((image) => (image.onload = image.onerror = null));
        };
    }, [before, after]);
};

/** How much slower each picture moves than its frame while dragging. */
const PARALLAX = 0.25;

/**
 * The loaded neighbourhood as a strip of thumbnails, newer on the left, the current one
 * highlighted and kept in the middle. Any of them is one click away.
 */
const Filmstrip = ({ media, before, after }: { media: Media; before: Media[]; after: Media[] }) => {
    const strip = useRef<HTMLDivElement>(null);
    const current = useRef<HTMLDivElement>(null);
    const items = [...[...before].reverse(), media, ...after];

    useEffect(() => {
        const box = strip.current;
        const tile = current.current;
        if (!box || !tile) return;
        // Scroll the strip itself, never the page.
        box.scrollTo({ left: tile.offsetLeft - (box.clientWidth - tile.clientWidth) / 2, behavior: 'smooth' });
    }, [media.id]);

    return (
        <div
            ref={strip}
            className="relative -mx-1 flex items-end gap-2 overflow-x-auto px-1 pt-5 pb-1 [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
            {items.map((item) =>
                item.id === media.id ? (
                    <div
                        key={item.id}
                        ref={current}
                        aria-current="true"
                        className="shrink-0 overflow-hidden rounded-lg ring-2 ring-primary ring-offset-2 ring-offset-background"
                    >
                        <MediaThumb media={item} preview={false} showDuration={false} className="aspect-video h-16" />
                    </div>
                ) : (
                    <Link
                        key={item.id}
                        href={`/media/${item.id}`}
                        {...STEP}
                        title={item.title}
                        className="shrink-0 origin-bottom overflow-hidden rounded-lg opacity-55 transition duration-200 ease-out hover:z-10 hover:scale-[1.3] hover:opacity-100 has-[+:hover]:scale-[1.12] has-[+:hover]:opacity-80 [:hover+&]:scale-[1.12] [:hover+&]:opacity-80 focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                        <MediaThumb media={item} preview={false} showDuration={false} className="aspect-video h-14" />
                    </Link>
                ),
            )}
        </div>
    );
};
const GAP = 16;

/** Lets the photo arrows and keys ask the stage to slide instead of jumping. */
const SlideContext = createContext<((direction: 'previous' | 'next' | null) => void) | null>(null);

/** Width of the middle slot: wide on phones, leaving the neighbours a visible strip either side. */
const slotOf = (width: number) => (width < 640 ? width * 0.84 : width * 0.74);

/**
 * A carousel around the viewer: the previous and next items peek in, dimmed, either side.
 * Drag (touch) or swipe (trackpad) and everything slides, the pictures a little slower than
 * their frames; the item nearing the middle brightens and grows. Past a third of a step it
 * goes there, otherwise it springs back.
 */
const SwipeStage = ({
    media,
    previous,
    next,
    children,
}: {
    media: Media;
    previous?: Media | null;
    next?: Media | null;
    children: ReactNode;
}) => {
    const stage = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const [offset, setOffset] = useState(0);
    const [animating, setAnimating] = useState(false);
    const drag = useRef<{
        x: number;
        y: number;
        locked: boolean | null;
        lastX: number;
        lastT: number;
        speed: number;
    } | null>(null);
    const wheel = useRef<number | null>(null);

    useEffect(() => {
        const element = stage.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setWidth(element.clientWidth));
        observer.observe(element);
        setWidth(element.clientWidth);
        return () => observer.disconnect();
    }, []);

    // The new item is now the middle one: put everything back in place, without sliding, and
    // before the browser paints, or the new item would flash one step off for a frame.
    useLayoutEffect(() => {
        setAnimating(false);
        setOffset(0);
    }, [media.id]);

    // Nothing on either side: nothing to peek at, so the item keeps the full width.
    const slot = previous || next ? slotOf(width || 1) : width || 1;
    const step = slot + GAP;
    const centre = ((width || slot) - slot) / 2;

    const clamp = (value: number) => {
        if (value > 0 && !previous) return value * 0.25;
        if (value < 0 && !next) return value * 0.25;
        return Math.max(-step, Math.min(step, value));
    };

    const slide = (direction: 'previous' | 'next' | null) => {
        setAnimating(true);
        const target = direction === 'next' ? next : direction === 'previous' ? previous : null;
        if (!target) return setOffset(0);
        setOffset(direction === 'next' ? -step : step);
        window.setTimeout(() => router.visit(`/media/${target.id}`, STEP), 280);
    };

    const settle = (value: number) => slide(value > step / 3 ? 'previous' : value < -step / 3 ? 'next' : null);

    /** 0 in the middle, 1 one step away. */
    const distance = (position: number) => Math.min(1, Math.abs(position + offset) / step);
    const motion = cn(animating && 'transition-[transform,opacity] duration-[280ms] ease-out');
    /** Cover flow: turned towards the middle when away from it, flat in it. */
    const pose = (position: number) => {
        const away = distance(position);
        const towards = position + offset < 0 ? 1 : -1;
        return `translateX(${position + offset}px) translateZ(${-140 * away}px) rotateY(${towards * 32 * away}deg)`;
    };

    const side = (item: Media, which: 'previous' | 'next') => {
        const position = which === 'previous' ? -step : step;
        const away = distance(position);
        return (
            <div
                key={item.id}
                aria-hidden
                onClick={() => slide(which)}
                className={cn(
                    'absolute inset-y-3 cursor-pointer overflow-hidden rounded-2xl bg-black shadow-xl',
                    motion,
                )}
                style={{
                    left: centre,
                    width: slot,
                    opacity: 1 - 0.55 * away,
                    transform: pose(position),
                    transformOrigin: position < 0 ? 'right center' : 'left center',
                }}
            >
                <div
                    className={cn('size-full', motion)}
                    style={{ transform: `translateX(${-(position + offset) * PARALLAX}px)` }}
                >
                    {item.kind === 'image' ? (
                        <img src={streamUrl(item)} alt="" decoding="sync" className="size-full object-contain" />
                    ) : (
                        <MediaThumb
                            media={item}
                            fit="contain"
                            preview={false}
                            showDuration={false}
                            className="size-full"
                        />
                    )}
                </div>
                <div
                    className={cn(
                        'pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-0.5 bg-gradient-to-t from-black/80 to-transparent p-4 pt-12 text-white',
                        which === 'next' && 'items-end text-right',
                    )}
                >
                    <span className="text-[11px] font-medium tracking-wider text-white/60 uppercase">
                        {which === 'previous' ? 'Previous' : 'Next'}
                    </span>
                    <span className="max-w-full truncate text-sm font-medium">{item.title}</span>
                </div>
            </div>
        );
    };

    /** A round button over the visible strip of a neighbour; it fades while dragging. */
    const arrow = (which: 'previous' | 'next') => {
        const Icon = which === 'previous' ? ChevronLeftIcon : ChevronRightIcon;
        const strip = centre - GAP;
        return (
            <button
                type="button"
                aria-label={which === 'previous' ? 'Previous' : 'Next'}
                onClick={() => slide(which)}
                className="absolute top-1/2 z-20 hidden size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white shadow-xl backdrop-blur-md transition hover:scale-105 hover:bg-black/70 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:flex"
                style={{
                    left: which === 'previous' ? strip / 2 : (width || 0) - strip / 2,
                    opacity: 1 - Math.min(1, Math.abs(offset) / (step / 3)),
                }}
            >
                <Icon className="size-5" />
            </button>
        );
    };

    const away = distance(0);

    return (
        <SlideContext.Provider value={slide}>
            <div
                ref={stage}
                className="relative isolate touch-pan-y overflow-hidden rounded-3xl py-3 [perspective:1400px] [transform-style:preserve-3d]"
                onPointerDown={(event) => {
                    if (event.pointerType === 'mouse') return;
                    drag.current = {
                        x: event.clientX,
                        y: event.clientY,
                        locked: null,
                        lastX: event.clientX,
                        lastT: event.timeStamp,
                        speed: 0,
                    };
                    setAnimating(false);
                }}
                onPointerMove={(event) => {
                    const from = drag.current;
                    if (!from) return;
                    const dx = event.clientX - from.x;
                    const dy = event.clientY - from.y;
                    // Decide once whether this is a sideways swipe or a page scroll.
                    if (from.locked === null && Math.hypot(dx, dy) > 8) from.locked = Math.abs(dx) > Math.abs(dy);
                    if (from.locked) setOffset(clamp(dx));
                    const elapsed = event.timeStamp - from.lastT;
                    if (elapsed > 0) from.speed = (event.clientX - from.lastX) / elapsed;
                    from.lastX = event.clientX;
                    from.lastT = event.timeStamp;
                }}
                onPointerUp={() => {
                    const from = drag.current;
                    drag.current = null;
                    if (!from?.locked) return;
                    // A quick flick goes on even when it travelled only a little.
                    if (Math.abs(from.speed) > 0.6) slide(from.speed > 0 ? 'previous' : 'next');
                    else settle(offset);
                }}
                onPointerCancel={() => {
                    drag.current = null;
                    slide(null);
                }}
                onWheel={(event) => {
                    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
                    setAnimating(false);
                    const moved = clamp(offset - event.deltaX);
                    setOffset(moved);
                    // The gesture ends when the wheel events stop.
                    if (wheel.current) window.clearTimeout(wheel.current);
                    wheel.current = window.setTimeout(() => settle(moved), 120);
                }}
            >
                {/* Ambient light: the current picture, blurred, behind everything. */}
                {/* It follows the drag, blending into the colours of where you are heading. */}
                {[
                    { item: media, weight: 1 - distance(0) },
                    { item: previous, weight: Math.max(0, offset) / step },
                    { item: next, weight: Math.max(0, -offset) / step },
                ].map(({ item, weight }) =>
                    item && hasThumbnail(item) ? (
                        <img
                            key={item.id}
                            aria-hidden
                            src={thumbnailUrl(item)}
                            alt=""
                            className="pointer-events-none absolute inset-0 -z-10 size-full scale-125 animate-in object-cover blur-3xl saturate-150 duration-700 fade-in"
                            style={{ opacity: 0.45 * weight }}
                        />
                    ) : null,
                )}
                {previous ? side(previous, 'previous') : null}
                {next ? side(next, 'next') : null}
                {previous && width ? arrow('previous') : null}
                {next && width ? arrow('next') : null}
                <div
                    className={cn('relative z-10 mx-auto overflow-hidden rounded-2xl shadow-2xl', motion)}
                    style={{
                        width: width ? slot : undefined,
                        opacity: 1 - 0.55 * away,
                        transform: pose(0),
                    }}
                >
                    <div className={motion} style={{ transform: `translateX(${-offset * PARALLAX}px)` }}>
                        {children}
                    </div>
                </div>
            </div>
        </SlideContext.Provider>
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
