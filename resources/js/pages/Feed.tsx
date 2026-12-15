import { AppShell } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getJson } from '@/lib/json';
import { hasThumbnail, recordView, streamUrl, thumbnailUrl } from '@/lib/media';
import type { Folder, Media } from '@/types/vault';
import { Link, router } from '@inertiajs/react';
import {
    ArrowUpRightIcon,
    FilmIcon,
    FolderIcon,
    ImageIcon,
    PlayIcon,
    SparklesIcon,
    Volume2Icon,
    VolumeXIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

type FeedKind = 'video' | 'image' | null;

interface Props {
    items: Media[];
    kind: FeedKind;
    /** Every folder, to name the one each item is in. */
    folders?: Folder[];
}

/** How close to the end the next batch is fetched. */
const PREFETCH_AT = 3;
/** Leaving sooner than this counts as a skip, which the recommender reads as "less of this". */
const SKIP_UNDER = 1.5;
/** Items further than this from the one on screen render as empty slides. */
const MOUNTED_WITHIN = 3;

export default function Feed({ items: initial, kind, folders = [] }: Props) {
    const [items, setItems] = useState(initial);
    const [active, setActive] = useState(0);
    const [muted, setMuted] = useState(true);
    const [loading, setLoading] = useState(false);
    const [exhausted, setExhausted] = useState(false);
    const scroller = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setItems(initial);
        setActive(0);
        setExhausted(false);
        scroller.current?.scrollTo({ top: 0 });
    }, [initial]);

    const loadMore = useCallback(async () => {
        if (loading || exhausted) return;
        setLoading(true);
        try {
            const params = new URLSearchParams({ exclude: items.map((item) => item.id).join(',') });
            if (kind) params.set('kind', kind);
            const next = await getJson<Media[]>(`/feed/more?${params}`);
            if (next.length)
                setItems((current) => [
                    ...current,
                    ...next.filter((item) => !current.some((seen) => seen.id === item.id)),
                ]);
            else setExhausted(true);
        } catch {
            setExhausted(true);
        } finally {
            setLoading(false);
        }
    }, [items, kind, loading, exhausted]);

    useEffect(() => {
        if (items.length && active >= items.length - PREFETCH_AT) void loadMore();
    }, [active, items.length, loadMore]);

    // The item more than half on screen is the one playing...
    useEffect(() => {
        const root = scroller.current;
        if (!root) return;
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) setActive(Number((entry.target as HTMLElement).dataset.index));
                }
            },
            { root, threshold: 0.6 },
        );
        root.querySelectorAll('[data-index]').forEach((element) => observer.observe(element));
        return () => observer.disconnect();
    }, [items]);

    const scrollTo = useCallback((index: number) => {
        const target = scroller.current?.querySelector(`[data-index="${index}"]`);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, []);

    useEffect(() => {
        const key = (event: KeyboardEvent) => {
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
            if (event.key === 'ArrowDown' || event.key === 'j') {
                event.preventDefault();
                scrollTo(Math.min(active + 1, items.length - 1));
            }
            if (event.key === 'ArrowUp' || event.key === 'k') {
                event.preventDefault();
                scrollTo(Math.max(active - 1, 0));
            }
            if (event.key === 'm') setMuted((value) => !value);
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [active, items.length, scrollTo]);

    const switchKind = (value: string) => {
        router.get('/feed', value === 'all' ? {} : { kind: value }, { preserveState: false });
    };

    return (
        <AppShell title="For you" folders={folders} fill>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 items-baseline gap-3">
                    <h1 className="text-xl font-semibold tracking-tight">For you</h1>
                    <p className="hidden text-sm text-muted-foreground md:block">
                        Picked from what you watch and keep. Scroll, or use ↑ ↓ and M to mute.
                    </p>
                </div>
                <Tabs value={kind ?? 'all'} onValueChange={(value) => switchKind(String(value))}>
                    <TabsList>
                        <TabsTrigger value="all">All</TabsTrigger>
                        <TabsTrigger value="video">
                            <FilmIcon /> Videos
                        </TabsTrigger>
                        <TabsTrigger value="image">
                            <ImageIcon /> Photos
                        </TabsTrigger>
                    </TabsList>
                </Tabs>
            </div>
            {items.length ? (
                <div
                    ref={scroller}
                    className="mx-auto h-[calc(100svh-9rem)] w-full max-w-[min(100%,calc((100svh-9rem)*9/16+8rem))] snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-2xl bg-black shadow-xl [scrollbar-width:none] md:h-[calc(100svh-10rem)]"
                    aria-label="Feed"
                >
                    {items.map((item, index) => (
                        <FeedItem
                            key={item.id}
                            media={item}
                            folder={folders.find((folder) => folder.id === item.folder_id)}
                            index={index}
                            distance={index - active}
                            muted={muted}
                            onToggleMute={() => setMuted((value) => !value)}
                        />
                    ))}
                    <div className="flex h-24 snap-end items-center justify-center text-sm text-white/60">
                        {loading ? (
                            <Spinner />
                        ) : exhausted ? (
                            'That’s everything for now. Add more and come back.'
                        ) : null}
                    </div>
                </div>
            ) : (
                <Empty className="rounded-2xl border border-dashed py-16">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <SparklesIcon />
                        </EmptyMedia>
                        <EmptyTitle>Nothing to scroll yet</EmptyTitle>
                        <EmptyDescription>
                            Your feed mixes photos and videos from your vault. Add a few to get going.
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                        <Button render={<Link href="/" />} nativeButton={false}>
                            Go to the library
                        </Button>
                    </EmptyContent>
                </Empty>
            )}
        </AppShell>
    );
}

Feed.layout = AppLayout;

interface FeedItemProps {
    media: Media;
    folder: Folder | undefined;
    index: number;
    /** How many slides away from the one on screen: 0 is playing, 1 is next, -1 the one before. */
    distance: number;
    muted: boolean;
    onToggleMute: () => void;
}

/** Keeps the slide's place in the scroller, so snapping and the observer still work without its content. */
const FeedItem = (props: FeedItemProps) =>
    Math.abs(props.distance) <= MOUNTED_WITHIN ? (
        <FeedSlide {...props} />
    ) : (
        <section
            data-index={props.index}
            aria-label={props.media.title}
            className="h-full w-full snap-start snap-always"
        />
    );

const FeedSlide = ({ media, folder, index, distance, muted, onToggleMute }: FeedItemProps) => {
    const active = distance === 0;
    /** Neighbours load early so scrolling feels instant. */
    const near = Math.abs(distance) <= 1;
    const poster = hasThumbnail(media) ? thumbnailUrl(media) : undefined;
    const video = useRef<HTMLVideoElement>(null);
    const [paused, setPaused] = useState(false);
    const shownAt = useRef<number | null>(null);

    // Play when on screen, rewind and stop when scrolled away...
    useEffect(() => {
        const element = video.current;
        if (!element) return;
        if (active) {
            setPaused(false);
            void element.play().catch(() => setPaused(true));
        } else {
            element.pause();
            element.currentTime = 0;
        }
    }, [active]);

    // Out of reach: drop the source and stop any download still in flight.
    useEffect(() => {
        const element = video.current;
        // React has already dropped the attribute; `currentSrc` says a resource is still attached.
        if (!element || near || !element.currentSrc) return;
        element.removeAttribute('src');
        element.load();
    }, [near]);

    useEffect(() => {
        const element = video.current;
        return () => {
            if (!element?.currentSrc) return;
            element.removeAttribute('src');
            element.load();
        };
    }, []);

    // ...and tell the recommender how long it held attention.
    useEffect(() => {
        if (!active) return;
        shownAt.current = Date.now();
        const report = () => {
            if (shownAt.current === null) return;
            const seconds = (Date.now() - shownAt.current) / 1000;
            recordView(media, { seconds, duration: media.duration, skipped: seconds < SKIP_UNDER, surface: 'feed' });
            shownAt.current = null;
        };
        window.addEventListener('pagehide', report);
        return () => {
            window.removeEventListener('pagehide', report);
            report();
        };
    }, [active, media]);

    const togglePlay = () => {
        const element = video.current;
        if (!element) return;
        if (element.paused) {
            void element.play();
            setPaused(false);
        } else {
            element.pause();
            setPaused(true);
        }
    };

    return (
        <section
            data-index={index}
            className="relative flex h-full w-full snap-start snap-always items-center justify-center overflow-hidden"
        >
            {near && poster ? (
                <img
                    src={poster}
                    alt=""
                    aria-hidden
                    loading="lazy"
                    decoding="async"
                    className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl"
                />
            ) : null}

            {media.kind === 'video' ? (
                <video
                    ref={video}
                    src={near ? streamUrl(media) : undefined}
                    poster={near ? poster : undefined}
                    muted={muted}
                    loop
                    playsInline
                    // The next one buffers ahead so it starts the moment it snaps in.
                    preload={active || distance === 1 ? 'auto' : near ? 'metadata' : 'none'}
                    onClick={togglePlay}
                    className="relative z-10 max-h-full max-w-full cursor-pointer object-contain"
                />
            ) : near ? (
                <img
                    src={streamUrl(media)}
                    alt={media.title}
                    decoding="async"
                    fetchPriority={active ? 'high' : 'low'}
                    className="relative z-10 max-h-full max-w-full object-contain"
                />
            ) : null}

            {media.kind === 'video' && paused ? (
                <button
                    type="button"
                    onClick={togglePlay}
                    aria-label="Play"
                    className="absolute inset-0 z-20 flex items-center justify-center bg-black/20"
                >
                    <span className="flex size-16 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur">
                        <PlayIcon className="size-7 translate-x-0.5 fill-current" />
                    </span>
                </button>
            ) : null}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end gap-3 bg-linear-to-t from-black/80 via-black/30 to-transparent p-4 pt-24 text-white">
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <p className="line-clamp-2 font-medium text-balance">{media.title}</p>
                    {media.tags.length ? (
                        <div className="flex flex-wrap gap-1">
                            {media.tags.slice(0, 5).map((tag) => (
                                <span key={tag} className="text-xs text-white/80">
                                    #{tag}
                                </span>
                            ))}
                        </div>
                    ) : null}
                </div>
                <div className="pointer-events-auto flex flex-col items-center gap-2">
                    {media.kind === 'video' ? (
                        <Button
                            variant="secondary"
                            size="icon"
                            className="bg-white/15 text-white backdrop-blur hover:bg-white/25"
                            aria-label={muted ? 'Turn sound on' : 'Mute'}
                            onClick={onToggleMute}
                        >
                            {muted ? <VolumeXIcon /> : <Volume2Icon />}
                        </Button>
                    ) : null}
                    <Button
                        variant="secondary"
                        size="icon"
                        className="bg-white/15 text-white backdrop-blur hover:bg-white/25"
                        aria-label="Open details"
                        render={<Link href={`/media/${media.id}`} prefetch />}
                        nativeButton={false}
                    >
                        <ArrowUpRightIcon />
                    </Button>
                </div>
            </div>

            {folder ? (
                <Badge
                    variant="secondary"
                    className="absolute top-4 left-4 z-30 h-7 gap-1.5 bg-black/40 px-2.5 text-white backdrop-blur hover:bg-black/60"
                    render={<Link href={`/?folder=${folder.id}`} prefetch />}
                >
                    <FolderIcon /> {folder.name}
                </Badge>
            ) : null}
        </section>
    );
};
