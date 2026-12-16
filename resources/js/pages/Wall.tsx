import { AppShell } from '@/components/app-shell';
import { PageHeader } from '@/components/blocks/page-header/page-header';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AppLayout } from '@/layouts/app-layout';
import { formatDuration } from '@/lib/format';
import { hasElements, hasThumbnail, previewUrl, streamUrl, thumbnailUrl } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Folder, Media } from '@/types/vault';
import { Link, router } from '@inertiajs/react';
import {
    ChevronLeftIcon,
    ChevronRightIcon,
    ExternalLinkIcon,
    FastForwardIcon,
    LayoutGridIcon,
    RefreshCwIcon,
    ShuffleIcon,
    XIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface Props {
    media: Media[];
    folders: Folder[];
    filters: { folder: number | null; tag: string | null };
}

type Size = 4 | 9 | 16;

const COLUMNS: Record<Size, string> = {
    4: 'grid-cols-1 sm:grid-cols-2',
    9: 'grid-cols-2 sm:grid-cols-3',
    16: 'grid-cols-2 sm:grid-cols-4',
};

/** In skim mode every tile jumps this far ahead, this often. */
const SKIM_EVERY_MS = 6000;
const SKIM_STEP = 0.12;

const shuffled = <T,>(items: T[]) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
};

export default function Wall({ media, folders, filters }: Props) {
    const [size, setSize] = useState<Size>(() => {
        const saved = Number(localStorage.getItem('wall-size'));
        return saved === 4 || saved === 9 || saved === 16 ? saved : 9;
    });
    const [order, setOrder] = useState(() => shuffled(media));
    const [page, setPage] = useState(0);
    /** Tiles swapped out by hand: slot index → replacement. */
    const [swaps, setSwaps] = useState<Record<number, Media>>({});
    const [skim, setSkim] = useState(true);
    const [focused, setFocused] = useState<Media | null>(null);

    useEffect(() => {
        setOrder(shuffled(media));
        setPage(0);
        setSwaps({});
    }, [media]);

    useEffect(() => localStorage.setItem('wall-size', String(size)), [size]);

    const pages = Math.max(1, Math.ceil(order.length / size));
    const visible = useMemo(
        () => order.slice(page * size, page * size + size).map((item, slot) => swaps[slot] ?? item),
        [order, page, size, swaps],
    );

    const step = useCallback(
        (direction: 1 | -1) => {
            setSwaps({});
            setPage((current) => (current + direction + pages) % pages);
        },
        [pages],
    );

    const reshuffle = () => {
        setOrder(shuffled(media));
        setPage(0);
        setSwaps({});
    };

    /** Replaces one tile with a video not on screen. */
    const swap = (slot: number) => {
        const showing = new Set(visible.map((item) => item.id));
        const spare = order.filter((item) => !showing.has(item.id));
        if (!spare.length) return;
        const pick = spare[Math.floor(Math.random() * spare.length)];
        setSwaps((current) => ({ ...current, [slot]: pick }));
    };

    useEffect(() => {
        const keyboard = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable]')) return;
            if (focused) {
                if (event.key === 'Escape') setFocused(null);
                return;
            }
            if (event.key === 'ArrowRight' || event.key === 'n') step(1);
            else if (event.key === 'ArrowLeft' || event.key === 'p') step(-1);
            else if (event.key === 's') setSkim((current) => !current);
            else return;
            event.preventDefault();
        };
        window.addEventListener('keydown', keyboard);
        return () => window.removeEventListener('keydown', keyboard);
    }, [focused, step]);

    const filter = (folder: string) =>
        router.get('/wall', {
            ...(folder ? { folder } : {}),
            ...(filters.tag ? { tag: filters.tag } : {}),
        });

    return (
        <AppShell title="Mosaic wall" folders={folders} currentFolder={filters.folder}>
            <PageHeader
                crumbs={[{ label: 'Library', href: '/' }, { label: 'Mosaic wall' }]}
                icon={LayoutGridIcon}
                title="Mosaic wall"
                description={
                    media.length
                        ? `${media.length} videos as short muted previews, ${size} at a time. Click one to watch it with sound.`
                        : 'Many videos at once, for skimming fast.'
                }
                actions={
                    <>
                        <NativeSelect
                            size="sm"
                            value={filters.folder ?? ''}
                            onChange={(event) => filter(event.target.value)}
                            aria-label="Folder"
                        >
                            <NativeSelectOption value="">Every folder</NativeSelectOption>
                            {folders.map((folder) => (
                                <NativeSelectOption key={folder.id} value={folder.id}>
                                    {folder.name}
                                </NativeSelectOption>
                            ))}
                        </NativeSelect>
                        <ToggleGroup
                            variant="outline"
                            size="sm"
                            value={[String(size)]}
                            onValueChange={(value) => {
                                if (!value[0]) return;
                                setSize(Number(value[0]) as Size);
                                setPage(0);
                                setSwaps({});
                            }}
                            aria-label="Videos at once"
                        >
                            <ToggleGroupItem value="4">4</ToggleGroupItem>
                            <ToggleGroupItem value="9">9</ToggleGroupItem>
                            <ToggleGroupItem value="16">16</ToggleGroupItem>
                        </ToggleGroup>
                        {media.some((item) => !hasElements(item)) ? (
                            <Button
                                size="sm"
                                variant={skim ? 'secondary' : 'outline'}
                                aria-pressed={skim}
                                onClick={() => setSkim((current) => !current)}
                                title="Jump ahead every few seconds (S)"
                            >
                                <FastForwardIcon data-icon="inline-start" /> Skim
                            </Button>
                        ) : null}
                        <Button size="sm" variant="outline" onClick={reshuffle}>
                            <ShuffleIcon data-icon="inline-start" /> Shuffle
                        </Button>
                    </>
                }
            />

            {media.length ? (
                <>
                    <div className={cn('grid gap-2', COLUMNS[size])}>
                        {visible.map((item, slot) => (
                            <Tile
                                key={`${slot}-${item.id}`}
                                media={item}
                                skim={skim}
                                paused={focused !== null}
                                onOpen={() => setFocused(item)}
                                onSwap={() => swap(slot)}
                            />
                        ))}
                    </div>
                    <div className="flex items-center justify-center gap-3">
                        <Button variant="outline" size="sm" onClick={() => step(-1)} disabled={pages < 2}>
                            <ChevronLeftIcon data-icon="inline-start" /> Previous set
                        </Button>
                        <span className="text-sm text-muted-foreground tabular-nums">
                            {page + 1} / {pages}
                        </span>
                        <Button variant="outline" size="sm" onClick={() => step(1)} disabled={pages < 2}>
                            Next set <ChevronRightIcon data-icon="inline-end" />
                        </Button>
                    </div>
                </>
            ) : (
                <Empty className="border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <LayoutGridIcon />
                        </EmptyMedia>
                        <EmptyTitle>No videos here</EmptyTitle>
                        <EmptyDescription>Pick another folder, or import some videos first.</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            )}

            {focused ? <Focus media={focused} onClose={() => setFocused(null)} /> : null}
        </AppShell>
    );
}

/**
 * What a tile plays: the short hover preview the vault already cut; an older animated-image
 * preview; or, with no preview at all, the video itself from somewhere in its middle.
 */
type Source = 'preview' | 'image' | 'stream' | 'none';

/** One muted loop on the wall. */
const Tile = ({
    media,
    skim,
    paused,
    onOpen,
    onSwap,
}: {
    media: Media;
    skim: boolean;
    paused: boolean;
    onOpen: () => void;
    onSwap: () => void;
}) => {
    const video = useRef<HTMLVideoElement>(null);
    const [playing, setPlaying] = useState(false);
    const [source, setSource] = useState<Source>(() => (hasElements(media) ? 'preview' : 'stream'));

    useEffect(() => {
        const element = video.current;
        if (!element) return;
        if (paused) element.pause();
        else element.play().catch(() => undefined);
    }, [paused]);

    useEffect(() => {
        if (!skim || paused || source !== 'stream') return;
        const timer = window.setInterval(
            () => {
                const element = video.current;
                if (!element || !element.duration || !Number.isFinite(element.duration)) return;
                const next = element.currentTime + element.duration * SKIM_STEP;
                element.currentTime = next >= element.duration - 1 ? element.duration * 0.05 : next;
            },
            SKIM_EVERY_MS + Math.random() * 1500,
        );
        return () => window.clearInterval(timer);
    }, [skim, paused, source]);

    const length = formatDuration(media.duration);

    return (
        <div className="group relative aspect-video overflow-hidden rounded-xl bg-black">
            {hasThumbnail(media) && !playing ? (
                <img src={thumbnailUrl(media)} alt="" className="absolute inset-0 size-full object-cover" />
            ) : null}
            {source === 'image' ? (
                <img
                    src={previewUrl(media)}
                    alt=""
                    decoding="async"
                    onLoad={() => setPlaying(true)}
                    onError={() => setSource('stream')}
                    className={cn(
                        'absolute inset-0 size-full object-cover transition-opacity duration-300',
                        playing ? 'opacity-100' : 'opacity-0',
                    )}
                />
            ) : null}
            {source === 'preview' || source === 'stream' ? (
                <video
                    key={source}
                    ref={video}
                    src={source === 'preview' ? previewUrl(media) : streamUrl(media)}
                    muted
                    loop
                    autoPlay
                    playsInline
                    disablePictureInPicture
                    preload={source === 'preview' ? 'auto' : 'metadata'}
                    onLoadedMetadata={(event) => {
                        const element = event.currentTarget;
                        if (source === 'stream' && Number.isFinite(element.duration) && element.duration > 20) {
                            element.currentTime = element.duration * (0.1 + Math.random() * 0.4);
                        }
                    }}
                    onPlaying={() => setPlaying(true)}
                    onError={() => setSource(source === 'preview' ? 'image' : 'none')}
                    className={cn(
                        'absolute inset-0 size-full object-cover transition-opacity duration-300',
                        playing ? 'opacity-100' : 'opacity-0',
                    )}
                />
            ) : null}
            <button
                type="button"
                onClick={onOpen}
                className="absolute inset-0 z-10 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:ring-inset"
                aria-label={`Watch ${media.title} with sound`}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-between gap-2 bg-linear-to-t from-black/80 to-transparent p-2.5 pt-8 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                <span className="truncate text-xs font-medium">{media.title}</span>
                {length ? <span className="shrink-0 text-[11px] text-white/70 tabular-nums">{length}</span> : null}
            </div>
            <button
                type="button"
                onClick={onSwap}
                className="absolute top-2 right-2 z-20 flex size-7 items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-black/80 focus-visible:opacity-100"
                aria-label="Show another video here"
                title="Show another video here"
            >
                <RefreshCwIcon className="size-3.5" />
            </button>
        </div>
    );
};

/** The picked video, large and with sound, over the wall. */
const Focus = ({ media, onClose }: { media: Media; onClose: () => void }) => {
    useEffect(() => {
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = previous;
        };
    }, []);

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={media.title}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/90 p-4 backdrop-blur-sm sm:p-8"
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div className="flex w-full max-w-6xl items-center justify-between gap-3 text-white">
                <span className="truncate text-sm font-medium">{media.title}</span>
                <div className="flex shrink-0 items-center gap-2">
                    <Button
                        size="sm"
                        variant="secondary"
                        render={<Link href={`/media/${media.id}`} />}
                        nativeButton={false}
                    >
                        <ExternalLinkIcon data-icon="inline-start" /> Open
                    </Button>
                    <Button size="icon-sm" variant="secondary" onClick={onClose} aria-label="Back to the wall">
                        <XIcon />
                    </Button>
                </div>
            </div>
            <video
                src={streamUrl(media)}
                poster={hasThumbnail(media) ? thumbnailUrl(media) : undefined}
                controls
                autoPlay
                playsInline
                className="max-h-[80svh] w-full max-w-6xl rounded-xl bg-black"
            />
        </div>
    );
};

Wall.layout = AppLayout;
