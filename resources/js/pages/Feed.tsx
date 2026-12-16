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
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
    ExpandIcon,
    FilmIcon,
    FolderIcon,
    ImageIcon,
    Maximize2Icon,
    Minimize2Icon,
    PlayIcon,
    RotateCcwIcon,
    RotateCwIcon,
    ShuffleIcon,
    SparklesIcon,
    Volume2Icon,
    VolumeXIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

type FeedKind = 'video' | 'image' | null;

interface Props {
    items: Media[];
    kind: FeedKind;
    /** Every folder, to name the one each item is in. */
    folders?: Folder[];
}

/** How close to the end the next batch is fetched. */
const PREFETCH_AT = 5;
/** Leaving sooner than this counts as a skip, which the recommender reads as "less of this". */
const SKIP_UNDER = 1.5;
/** Items further than this from the one on screen render as empty slides. */
const MOUNTED_WITHIN = 3;
/** A double tap on either side of a video jumps this far. */
const SEEK_SECONDS = 10;
/** Two taps closer than this are a double tap. */
const DOUBLE_TAP_MS = 280;

type WebkitDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };

const shownFullscreen = () =>
    document.fullscreenElement ?? (document as WebkitDocument).webkitFullscreenElement ?? null;

/**
 * Whether `element` fills the screen. Uses the browser's full screen where it allows it on an
 * element; iPhones only allow it on a `<video>`, so there the feed covers the page itself.
 */
const useFullscreen = (element: React.RefObject<HTMLElement | null>) => {
    const [native, setNative] = useState(false);
    const [covering, setCovering] = useState(false);

    useEffect(() => {
        const change = () => setNative(Boolean(element.current) && shownFullscreen() === element.current);
        document.addEventListener('fullscreenchange', change);
        document.addEventListener('webkitfullscreenchange', change);
        return () => {
            document.removeEventListener('fullscreenchange', change);
            document.removeEventListener('webkitfullscreenchange', change);
        };
    }, [element]);

    // Covering the page: no page scroll behind it, and Escape or the back gesture leaves it.
    useEffect(() => {
        if (!covering) return;
        const html = document.documentElement;
        const previous = html.style.overflow;
        html.style.overflow = 'hidden';
        window.history.pushState({ feedCover: true }, '');
        const back = () => setCovering(false);
        const escape = (event: KeyboardEvent) => event.key === 'Escape' && setCovering(false);
        window.addEventListener('popstate', back);
        window.addEventListener('keydown', escape);
        return () => {
            html.style.overflow = previous;
            window.removeEventListener('popstate', back);
            window.removeEventListener('keydown', escape);
            if (window.history.state?.feedCover) window.history.back();
        };
    }, [covering]);

    // Exiting returns to whatever was full screen before (the feed, when a slide went full screen
    // from inside it).
    const toggle = useCallback(() => {
        const target = element.current as WebkitElement | null;
        if (!target) return;
        if (covering) return setCovering(false);
        if (shownFullscreen() === target) {
            if (document.exitFullscreen) void document.exitFullscreen();
            else (document as WebkitDocument).webkitExitFullscreen?.();
            return;
        }
        if (document.fullscreenEnabled && target.requestFullscreen) {
            void target.requestFullscreen().catch(() => setCovering(true));
        } else if (target.webkitRequestFullscreen) {
            target.webkitRequestFullscreen();
            window.setTimeout(() => shownFullscreen() !== target && setCovering(true), 300);
        } else setCovering(true);
    }, [element, covering]);

    return { on: native || covering, covering, toggle };
};

export default function Feed({ items: initial, kind, folders = [] }: Props) {
    const [items, setItems] = useState(initial);
    const [active, setActive] = useState(0);
    const [muted, setMuted] = useState(true);
    const [loading, setLoading] = useState(false);
    const [exhausted, setExhausted] = useState(false);
    const scroller = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const fullscreen = useFullscreen(stage);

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

    const current = useRef(active);
    current.current = active;

    // Going in or out of full screen resizes the feed (or lifts a slide out of it), which would
    // leave it scrolled to another item: put the one you were on back in place, at once.
    useEffect(() => {
        const root = scroller.current;
        if (!root) return;
        const align = () => {
            const target = root.querySelector<HTMLElement>(`[data-index="${current.current}"]`);
            if (target) root.scrollTop = target.offsetTop;
        };
        const resize = new ResizeObserver(align);
        resize.observe(root);
        const change = () => requestAnimationFrame(align);
        document.addEventListener('fullscreenchange', change);
        return () => {
            resize.disconnect();
            document.removeEventListener('fullscreenchange', change);
        };
    }, [items.length]);

    // The item more than half on screen is the one playing...
    useEffect(() => {
        const root = scroller.current;
        if (!root) return;
        const observer = new IntersectionObserver(
            (entries) => {
                // A slide shown full screen has left the scroller; what's behind it isn't playing.
                const shown = document.fullscreenElement;
                if (shown instanceof HTMLVideoElement || shown?.hasAttribute('data-index')) return;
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
            if (event.key === 'f') fullscreen.toggle();
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [active, items.length, scrollTo, fullscreen]);

    const switchKind = (value: string) => {
        router.get('/feed', value === 'all' ? {} : { kind: value }, { preserveState: false });
    };

    /** A whole new lineup: the recommender shuffles each time and holds back what you just saw. */
    const freshPicks = () => {
        router.get('/feed', kind ? { kind } : {}, { preserveState: false, preserveScroll: false });
    };

    return (
        <AppShell title="For you" folders={folders} fill>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 items-baseline gap-3">
                    <h1 className="text-xl font-semibold tracking-tight">For you</h1>
                    <p className="hidden text-sm text-muted-foreground md:block">
                        Picked from what you watch and keep. Scroll, or use ↑ ↓, M to mute and F for full screen.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {items.length ? (
                        <Button variant="ghost" size="sm" onClick={freshPicks}>
                            <ShuffleIcon data-icon="inline-start" /> New picks
                        </Button>
                    ) : null}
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
                    {items.length ? (
                        <Button variant="outline" size="sm" onClick={fullscreen.toggle}>
                            <Maximize2Icon data-icon="inline-start" /> Full screen
                        </Button>
                    ) : null}
                </div>
            </div>
            {items.length ? (
                <div
                    ref={stage}
                    className={cn(
                        'relative mx-auto w-full',
                        fullscreen.on && 'bg-black',
                        fullscreen.covering && 'fixed inset-0 z-[60] h-dvh',
                    )}
                >
                    {fullscreen.on ? (
                        <Button
                            variant="secondary"
                            size="icon"
                            onClick={fullscreen.toggle}
                            aria-label="Exit full screen"
                            className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 z-50 bg-white/15 text-white backdrop-blur hover:bg-white/25"
                        >
                            <Minimize2Icon />
                        </Button>
                    ) : null}
                    <div
                        ref={scroller}
                        className={cn(
                            'relative mx-auto w-full snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black [scrollbar-width:none]',
                            fullscreen.on
                                ? 'h-dvh'
                                : 'h-[calc(100svh-9rem)] max-w-[min(100%,calc((100svh-9rem)*9/16+8rem))] rounded-2xl shadow-xl md:h-[calc(100svh-10rem)]',
                        )}
                        aria-label="Feed"
                    >
                        {items.map((item, index) => (
                            <FeedSlide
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

/**
 * One item of the feed. Its section is always there, the same element whether or not its content
 * is, so the scroller's snapping and the observer that tracks what's on screen never lose it;
 * only items near the one on screen get their content.
 */
const FeedSlide = ({ media, folder, index, distance, muted, onToggleMute }: FeedItemProps) => {
    const active = distance === 0;
    const mounted = Math.abs(distance) <= MOUNTED_WITHIN;
    /** Neighbours load early so scrolling feels instant; photos are cheap, so two either side. */
    const near = Math.abs(distance) <= (media.kind === 'video' ? 1 : 2);
    const poster = hasThumbnail(media) ? thumbnailUrl(media) : undefined;
    const load = useMediaLoad(near);
    const source = load.url(streamUrl(media));
    const playing = useRef(active);
    playing.current = active;
    const video = useRef<HTMLVideoElement>(null);
    const [paused, setPaused] = useState(false);
    const [jump, setJump] = useState<{ side: 'back' | 'forward'; key: number } | null>(null);
    const taps = useRef<{ at: number; side: 'back' | 'forward' | null; timer?: number }>({ at: 0, side: null });
    const shownAt = useRef<number | null>(null);

    /**
     * Plays, and when the browser interrupts the start (a new source, data not there yet), tries
     * again as soon as it can play instead of leaving the play button up. Only a refusal (sound
     * without a gesture) leaves it paused.
     */
    const start = (element: HTMLVideoElement) => {
        element.play().catch((error: unknown) => {
            if (error instanceof DOMException && error.name === 'NotAllowedError') {
                setPaused(true);
                return;
            }
            element.addEventListener(
                'canplay',
                () => {
                    if (playing.current) void element.play().catch(() => setPaused(true));
                },
                { once: true },
            );
        });
    };

    // A retry swapped the source: carry on playing.
    useEffect(() => {
        const element = video.current;
        if (element && load.attempt && playing.current) start(element);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load.attempt]);

    // Play when on screen, rewind and stop when scrolled away...
    useEffect(() => {
        const element = video.current;
        if (!element) return;
        if (active) {
            setPaused(false);
            start(element);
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

    /** One tap plays or pauses; two quick taps on a side jump back or forward. */
    const tap = (side: 'back' | 'forward' | null) => {
        const now = Date.now();
        const last = taps.current;
        if (side && last.side === side && now - last.at < DOUBLE_TAP_MS) {
            window.clearTimeout(last.timer);
            taps.current = { at: 0, side: null };
            const element = video.current;
            if (!element) return;
            const length = Number.isFinite(element.duration) ? element.duration : Infinity;
            element.currentTime = Math.min(
                Math.max(0, element.currentTime + (side === 'back' ? -SEEK_SECONDS : SEEK_SECONDS)),
                length,
            );
            setJump({ side, key: now });
            return;
        }
        window.clearTimeout(last.timer);
        taps.current = { at: now, side, timer: window.setTimeout(togglePlay, side ? DOUBLE_TAP_MS : 0) };
    };

    useEffect(() => {
        if (!jump) return;
        const timer = window.setTimeout(() => setJump(null), 650);
        return () => window.clearTimeout(timer);
    }, [jump]);

    /**
     * The video full screen the device's own way, with its native controls; they hide again once
     * it's back in the feed. Leaving returns to the full screen feed when it came from there.
     */
    const playFullscreen = () => {
        const element = video.current as
            | (HTMLVideoElement & { webkitEnterFullscreen?: () => void; webkitDisplayingFullscreen?: boolean })
            | null;
        if (!element) return;

        element.controls = true;
        const back = () => {
            if (document.fullscreenElement === element || element.webkitDisplayingFullscreen) return;
            element.controls = false;
            document.removeEventListener('fullscreenchange', back);
            element.removeEventListener('webkitendfullscreen', back);
        };
        document.addEventListener('fullscreenchange', back);
        element.addEventListener('webkitendfullscreen', back);

        if (element.requestFullscreen) void element.requestFullscreen().catch(back);
        else element.webkitEnterFullscreen?.();
    };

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
            aria-label={media.title}
            className="relative flex h-full w-full snap-start snap-always items-center justify-center overflow-hidden bg-black"
        >
            {mounted ? (
                <>
                    {near && poster ? (
                        <img
                            src={poster}
                            alt=""
                            aria-hidden
                            decoding="async"
                            className="absolute inset-0 size-full scale-110 object-cover opacity-60 blur-2xl"
                        />
                    ) : null}

                    {media.kind === 'video' ? (
                        <video
                            ref={video}
                            src={near ? source : undefined}
                            poster={near ? poster : undefined}
                            muted={muted}
                            loop
                            playsInline
                            // The next one buffers ahead so it starts the moment it snaps in.
                            preload={active || distance === 1 ? 'auto' : near ? 'metadata' : 'none'}
                            onLoadStart={load.loading}
                            onWaiting={load.loading}
                            onCanPlay={load.ready}
                            onPlaying={load.ready}
                            onLoadedMetadata={(event) => load.resume(event.currentTarget)}
                            onError={(event) => load.failed(event.currentTarget)}
                            className="relative z-10 max-h-full max-w-full object-contain"
                        />
                    ) : near ? (
                        <div className="relative z-10 grid size-full place-items-center">
                            {/* The thumbnail at once, sharp, while the full photo arrives over it. */}
                            {poster && load.status !== 'ready' ? (
                                <img
                                    src={poster}
                                    alt=""
                                    aria-hidden
                                    className="col-start-1 row-start-1 max-h-full max-w-full object-contain"
                                />
                            ) : null}
                            <img
                                key={source}
                                src={source}
                                alt={media.title}
                                decoding="async"
                                fetchPriority={active ? 'high' : 'low'}
                                onLoad={load.ready}
                                onError={() => load.failed(null)}
                                className={cn(
                                    'col-start-1 row-start-1 max-h-full max-w-full object-contain transition-opacity duration-300',
                                    load.status === 'ready' ? 'opacity-100' : 'opacity-0',
                                )}
                            />
                        </div>
                    ) : null}

                    {active && load.slow ? (
                        <div
                            aria-hidden
                            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                        >
                            <span className="flex size-14 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur">
                                <Spinner className="size-6" />
                            </span>
                        </div>
                    ) : null}

                    {load.status === 'failed' ? (
                        <button
                            type="button"
                            onClick={load.retry}
                            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-black/50 text-sm text-white"
                        >
                            <RotateCwIcon className="size-6" />
                            Couldn’t load this. Tap to retry.
                        </button>
                    ) : null}

                    {media.kind === 'video' ? (
                        // Invisible tap zones: the sides jump on a double tap, the middle only plays and pauses.
                        <div className="absolute inset-0 z-20 grid grid-cols-[1fr_1.2fr_1fr]">
                            <button
                                type="button"
                                aria-label="Double tap to go back 10 seconds"
                                onClick={() => tap('back')}
                            />
                            <button type="button" aria-label={paused ? 'Play' : 'Pause'} onClick={() => tap(null)} />
                            <button
                                type="button"
                                aria-label="Double tap to go forward 10 seconds"
                                onClick={() => tap('forward')}
                            />
                        </div>
                    ) : null}

                    {jump ? (
                        <div
                            key={jump.key}
                            aria-hidden
                            className={cn(
                                'pointer-events-none absolute inset-y-0 z-20 flex w-2/5 animate-in items-center justify-center bg-white/10 duration-200 fade-in',
                                jump.side === 'back' ? 'left-0 rounded-r-[50%]' : 'right-0 rounded-l-[50%]',
                            )}
                        >
                            <span className="flex flex-col items-center gap-1 text-sm font-semibold text-white">
                                {jump.side === 'back' ? (
                                    <RotateCcwIcon className="size-7" />
                                ) : (
                                    <RotateCwIcon className="size-7" />
                                )}
                                {jump.side === 'back' ? `−${SEEK_SECONDS}s` : `+${SEEK_SECONDS}s`}
                            </span>
                        </div>
                    ) : null}

                    {media.kind === 'video' && paused ? (
                        <div
                            aria-hidden
                            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/20"
                        >
                            <span className="flex size-16 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur">
                                <PlayIcon className="size-7 translate-x-0.5 fill-current" />
                            </span>
                        </div>
                    ) : null}

                    <div
                        className={cn(
                            'pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end gap-3 bg-linear-to-t from-black/80 via-black/30 to-transparent p-4 pt-24 text-white',
                            media.kind === 'video' && 'pb-7',
                        )}
                    >
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                            <Link
                                href={`/media/${media.id}`}
                                prefetch
                                className="pointer-events-auto line-clamp-2 self-start font-medium text-balance hover:underline"
                            >
                                {media.title}
                            </Link>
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
                            {media.kind === 'video' ? (
                                <Button
                                    variant="secondary"
                                    size="icon"
                                    className="bg-white/15 text-white backdrop-blur hover:bg-white/25"
                                    aria-label="Play full screen"
                                    onClick={playFullscreen}
                                >
                                    <ExpandIcon />
                                </Button>
                            ) : null}
                        </div>
                    </div>

                    {media.kind === 'video' && near ? <Timeline video={video} active={active} /> : null}

                    {folder ? (
                        <Badge
                            variant="secondary"
                            className="absolute top-4 left-4 z-30 h-7 gap-1.5 bg-black/40 px-2.5 text-white backdrop-blur hover:bg-black/60"
                            render={<Link href={`/?folder=${folder.id}`} prefetch />}
                        >
                            <FolderIcon /> {folder.name}
                        </Badge>
                    ) : null}
                </>
            ) : null}
        </section>
    );
};

/**
 * The video's progress along the bottom of the slide: tap or drag anywhere on it to seek. It
 * thickens and shows the time while you're on it.
 */
const Timeline = ({ video, active }: { video: React.RefObject<HTMLVideoElement | null>; active: boolean }) => {
    const [time, setTime] = useState(0);
    const [length, setLength] = useState(0);
    const [buffered, setBuffered] = useState(0);
    const [scrubbing, setScrubbing] = useState(false);
    const bar = useRef<HTMLDivElement>(null);

    // Smooth while playing: read the position every frame, only while this slide is on screen.
    useEffect(() => {
        const element = video.current;
        if (!element || !active) return;
        let frame = 0;
        const read = () => {
            setTime(element.currentTime);
            if (Number.isFinite(element.duration)) setLength(element.duration);
            const ranges = element.buffered;
            if (ranges.length) setBuffered(ranges.end(ranges.length - 1));
            frame = requestAnimationFrame(read);
        };
        frame = requestAnimationFrame(read);
        return () => cancelAnimationFrame(frame);
    }, [video, active]);

    const seek = (event: ReactPointerEvent) => {
        const element = video.current;
        const box = bar.current?.getBoundingClientRect();
        if (!element || !box || !length) return;
        const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
        element.currentTime = ratio * length;
        setTime(element.currentTime);
    };

    const progress = length ? (time / length) * 100 : 0;
    const loaded = length ? (buffered / length) * 100 : 0;

    return (
        <div
            ref={bar}
            role="slider"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(length)}
            aria-valuenow={Math.round(time)}
            tabIndex={-1}
            className="group/timeline absolute inset-x-0 bottom-0 z-40 flex h-6 cursor-pointer touch-none items-end"
            onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setScrubbing(true);
                seek(event);
            }}
            onPointerMove={(event) => {
                if (scrubbing) seek(event);
            }}
            onPointerUp={() => setScrubbing(false)}
            onPointerCancel={() => setScrubbing(false)}
        >
            <span
                className={cn(
                    'pointer-events-none absolute bottom-3 left-3 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums opacity-0 transition-opacity group-hover/timeline:opacity-100',
                    scrubbing && 'opacity-100',
                )}
            >
                {formatDuration(time) ?? '0:00'} / {formatDuration(length) ?? '0:00'}
            </span>
            <div
                className={cn(
                    'relative h-1 w-full bg-white/20 transition-[height] group-hover/timeline:h-1.5',
                    scrubbing && 'h-1.5',
                )}
            >
                <div className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${loaded}%` }} />
                <div className="absolute inset-y-0 left-0 bg-white" style={{ width: `${progress}%` }} />
                <div
                    className={cn(
                        'absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover/timeline:opacity-100',
                        scrubbing && 'opacity-100',
                    )}
                    style={{ left: `${progress}%` }}
                />
            </div>
        </div>
    );
};

/** How many times a failed video or photo is fetched again before asking you to retry. */
const RETRIES = 3;

/**
 * Loading state of one slide's media: whether it's ready, slow (a spinner is worth showing) or
 * failed, with automatic retries that back off, and the spot to resume a video at.
 */
const useMediaLoad = (near: boolean) => {
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
    const [attempt, setAttempt] = useState(0);
    const [slow, setSlow] = useState(false);
    const resumeAt = useRef(0);
    const timer = useRef<number | undefined>(undefined);

    // Coming back into reach starts fresh.
    useEffect(() => {
        if (!near) return;
        setStatus('loading');
        setAttempt(0);
    }, [near]);

    // A spinner only when loading takes a moment, so quick loads don't flash one.
    useEffect(() => {
        if (status !== 'loading') {
            setSlow(false);
            return;
        }
        const wait = window.setTimeout(() => setSlow(true), 450);
        return () => window.clearTimeout(wait);
    }, [status, attempt]);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const loading = useCallback(() => setStatus((current) => (current === 'failed' ? current : 'loading')), []);
    const ready = useCallback(() => setStatus('ready'), []);

    const failed = useCallback(
        (element: HTMLVideoElement | null) => {
            if (element && element.currentTime > 0) resumeAt.current = element.currentTime;
            if (attempt >= RETRIES) {
                setStatus('failed');
                return;
            }
            setStatus('loading');
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setAttempt((value) => value + 1), 800 * 2 ** attempt);
        },
        [attempt],
    );

    const retry = useCallback(() => {
        setStatus('loading');
        setAttempt((value) => value + 1);
    }, []);

    /** After a retry, a video picks up where it stopped. */
    const resume = useCallback((element: HTMLVideoElement) => {
        if (resumeAt.current > 0) {
            element.currentTime = resumeAt.current;
            resumeAt.current = 0;
        }
    }, []);

    /** A retry asks again with a fresh address, so nothing half-cached is reused. */
    const url = (base: string) => (attempt ? `${base}${base.includes('?') ? '&' : '?'}retry=${attempt}` : base);

    return { status, slow, attempt, loading, ready, failed, retry, resume, url };
};
