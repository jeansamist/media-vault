import { AppShell } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { LiveBadge, PageHeader } from '@/components/blocks/page-header/page-header';
import { MediaForm } from '@/components/forms/media.form';
import { MoveForm } from '@/components/forms/move.form';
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { useIsMobile } from '@/hooks/use-mobile';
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
    XIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface Props {
    media: Media;
    related: Media[];
    trail: Folder[];
    folders: Folder[];
    /** The newer and older photo around this one, for the arrows. */
    previous?: number | null;
    next?: number | null;
}

export default function Show({ media, related, trail, folders, previous = null, next = null }: Props) {
    const [editing, setEditing] = useState(false);
    const [moving, setMoving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [aside, setAside] = useState<number | null>(null);

    const images = related.filter((item) => item.kind === 'image');
    const opened = aside === null ? null : (images[aside] ?? null);

    const analyzing = media.analysis === 'pending' || media.analysis === 'running';
    const analysisStalled =
        media.status === 'ready' &&
        media.analysis === 'pending' &&
        Date.now() - new Date(media.updated_at).getTime() > 2 * 60 * 1000;
    useLiveReload(`/events/media/${media.id}`, ['media', 'related'], analyzing);

    useEffect(() => setAside(null), [media.id]);

    const KindIcon = KIND_ICONS[media.kind];

    const openRelated = (item: Media) => {
        const index = images.findIndex((image) => image.id === item.id);
        // Photos open beside what's playing; everything else gets its own page...
        if (item.kind === 'image' && media.kind === 'video' && index >= 0) setAside(index);
        else router.visit(`/media/${item.id}`);
    };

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

            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                <div className="flex min-w-0 flex-col gap-4">
                    <div className={opened ? 'grid gap-3 xl:grid-cols-2' : undefined}>
                        <Viewer media={media} previous={previous} next={next} />
                        {opened ? (
                            <ImageAside
                                image={opened}
                                position={aside!}
                                count={images.length}
                                onStep={(step) =>
                                    setAside((current) => ((current ?? 0) + step + images.length) % images.length)
                                }
                                onClose={() => setAside(null)}
                            />
                        ) : null}
                    </div>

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

                <Card className="h-fit rounded-2xl" size="sm">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <SparklesIcon className="size-4 text-muted-foreground" /> Related
                        </CardTitle>
                        <CardDescription>
                            {related.length
                                ? 'Similar look, tags and folder'
                                : 'Suggestions show up as your vault grows.'}
                        </CardDescription>
                    </CardHeader>
                    {related.length ? (
                        <CardContent className="px-2">
                            <ItemGroup className="gap-1">
                                {related.map((item) => (
                                    <RelatedItem
                                        key={item.id}
                                        media={item}
                                        active={opened?.id === item.id}
                                        onOpen={() => openRelated(item)}
                                    />
                                ))}
                            </ItemGroup>
                        </CardContent>
                    ) : null}
                </Card>
            </div>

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
            router.visit(`/media/${to}`, { preserveScroll: true });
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
        <div className="group relative flex items-center justify-center overflow-hidden rounded-2xl bg-muted">
            <img
                src={streamUrl(media)}
                alt={media.title}
                decoding="async"
                fetchPriority="high"
                className="max-h-[78svh] w-auto object-contain"
            />
            <PhotoArrow to={previous} side="left" />
            <PhotoArrow to={next} side="right" />
        </div>
    );
};

const PhotoArrow = ({ to, side }: { to: number | null; side: 'left' | 'right' }) => {
    if (to === null) return null;
    const Icon = side === 'left' ? ChevronLeftIcon : ChevronRightIcon;
    return (
        <Link
            href={`/media/${to}`}
            prefetch
            preserveScroll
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

/** A related photo, opened next to the video so playback keeps going. */
const ImageAside = ({
    image,
    position,
    count,
    onStep,
    onClose,
}: {
    image: Media;
    position: number;
    count: number;
    onStep: (step: number) => void;
    onClose: () => void;
}) => {
    const mobile = useIsMobile();

    useEffect(() => {
        const key = (event: KeyboardEvent) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
            if (event.key === 'ArrowRight') onStep(1);
            if (event.key === 'ArrowLeft') onStep(-1);
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [onStep, onClose]);

    const body = (
        <div className="flex h-full flex-col gap-2">
            <div className="relative flex min-h-64 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-muted">
                <img
                    key={image.id}
                    src={streamUrl(image)}
                    alt={image.title}
                    decoding="async"
                    className="max-h-[70svh] w-auto animate-in object-contain fade-in"
                />
                {count > 1 ? (
                    <>
                        <Button
                            variant="secondary"
                            size="icon-sm"
                            className="absolute top-1/2 left-2 -translate-y-1/2"
                            aria-label="Previous photo"
                            onClick={() => onStep(-1)}
                        >
                            <ChevronLeftIcon />
                        </Button>
                        <Button
                            variant="secondary"
                            size="icon-sm"
                            className="absolute top-1/2 right-2 -translate-y-1/2"
                            aria-label="Next photo"
                            onClick={() => onStep(1)}
                        >
                            <ChevronRightIcon />
                        </Button>
                    </>
                ) : null}
            </div>
            <div className="flex items-center gap-2 px-1">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{image.title}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                    {position + 1} / {count}
                </span>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Open photo"
                    render={<Link href={`/media/${image.id}`} />}
                    nativeButton={false}
                >
                    <ExternalLinkIcon />
                </Button>
                {!mobile ? (
                    <Button variant="ghost" size="icon-sm" aria-label="Close photo" onClick={onClose}>
                        <XIcon />
                    </Button>
                ) : null}
            </div>
        </div>
    );

    if (mobile) {
        return (
            <Sheet open onOpenChange={(open) => !open && onClose()}>
                <SheetContent side="bottom" className="h-[70svh] p-4">
                    <SheetHeader className="sr-only">
                        <SheetTitle>{image.title}</SheetTitle>
                    </SheetHeader>
                    {body}
                </SheetContent>
            </Sheet>
        );
    }

    return <div className="animate-in fade-in slide-in-from-right-4">{body}</div>;
};

const RelatedItem = ({ media, active, onOpen }: { media: Media; active: boolean; onOpen: () => void }) => {
    const Icon = KIND_ICONS[media.kind];

    return (
        <Item
            size="sm"
            variant={active ? 'muted' : 'default'}
            render={<button type="button" onClick={onOpen} className="w-full text-left" />}
            className="cursor-pointer hover:bg-muted/60"
        >
            <ItemMedia className="aspect-video h-auto w-28 shrink-0 overflow-hidden rounded-xl sm:w-36">
                <MediaThumb media={media} preview={false} className="size-full object-cover" />
            </ItemMedia>
            <ItemContent className="">
                <ItemTitle className="line-clamp-2 text-sm leading-snug">{media.title}</ItemTitle>
                <ItemDescription className="flex items-center gap-1 text-xs">
                    <Icon className="size-3" />
                    {media.tags
                        .slice(0, 2)
                        .map((tag) => `#${tag}`)
                        .join(' ') || formatBytes(media.size)}
                </ItemDescription>
            </ItemContent>
        </Item>
    );
};
