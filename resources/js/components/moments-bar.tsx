import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { formatClock } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Media, Moment } from '@/types/vault';
import { router } from '@inertiajs/react';
import { BookmarkPlusIcon, RepeatIcon, SquareIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface MomentsBarProps {
    media: Media;
    moments: Moment[];
    /** The main player's `<video>`, found when needed (the player mounts it late). */
    video: () => HTMLVideoElement | null;
}

interface Loop {
    start: number;
    end: number;
    /** The saved moment being looped, if it is one. */
    id: number | null;
}

/**
 * Loop a moment: mark a start and an end on the playing video and it replays just that stretch.
 * Save it to find it again under Moments. `[` and `]` mark, `L` toggles the loop.
 */
const MomentsBar = ({ media, moments, video }: MomentsBarProps) => {
    const [start, setStart] = useState<number | null>(null);
    const [end, setEnd] = useState<number | null>(null);
    const [loop, setLoop] = useState<Loop | null>(null);
    const [title, setTitle] = useState('');
    const [saving, setSaving] = useState(false);
    const loopRef = useRef<Loop | null>(null);
    loopRef.current = loop;

    // A frame loop rather than `timeupdate`, which fires too rarely to cut cleanly.
    useEffect(() => {
        if (!loop) return;
        let frame = 0;
        const tick = () => {
            const element = video();
            const current = loopRef.current;
            if (element && current) {
                if (element.currentTime >= current.end || element.currentTime < current.start - 0.5) {
                    element.currentTime = current.start;
                    if (element.paused) element.play().catch(() => undefined);
                }
                if (element.ended) {
                    element.currentTime = current.start;
                    element.play().catch(() => undefined);
                }
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [loop, video]);

    const play = useCallback(
        (next: Loop) => {
            setLoop(next);
            const element = video();
            if (!element) return;
            element.currentTime = next.start;
            element.play().catch(() => undefined);
        },
        [video],
    );

    // Opened from the Moments page: start that loop once the video can seek.
    useEffect(() => {
        const wanted = Number(new URLSearchParams(window.location.search).get('moment'));
        const moment = moments.find((candidate) => candidate.id === wanted);
        if (!moment) return;
        let tries = 0;
        const timer = window.setInterval(() => {
            const element = video();
            tries++;
            if (element && element.readyState >= 1) {
                window.clearInterval(timer);
                play({ start: moment.start_time, end: moment.end_time, id: moment.id });
            } else if (tries > 100) window.clearInterval(timer);
        }, 100);
        return () => window.clearInterval(timer);
        // Only when the page opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [media.id]);

    const markStart = useCallback(() => {
        const at = video()?.currentTime ?? 0;
        setStart(at);
        setEnd((current) => (current !== null && current <= at ? null : current));
    }, [video]);
    const markEnd = useCallback(() => {
        const at = video()?.currentTime ?? 0;
        setEnd(at);
        setStart((current) => (current !== null && current >= at ? null : current));
    }, [video]);

    const marked = start !== null && end !== null && end - start >= 0.5;
    const draft = marked ? { start: start!, end: end!, id: null } : null;

    const clear = () => {
        setStart(null);
        setEnd(null);
        setTitle('');
        if (loop?.id === null) setLoop(null);
    };

    const save = () => {
        if (!draft) return;
        router.post(
            `/media/${media.id}/moments`,
            { start_time: draft.start, end_time: draft.end, title },
            {
                preserveScroll: true,
                preserveState: true,
                only: ['moments'],
                onStart: () => setSaving(true),
                onFinish: () => setSaving(false),
                onSuccess: () => {
                    setStart(null);
                    setEnd(null);
                    setTitle('');
                },
            },
        );
    };

    useEffect(() => {
        const keyboard = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable]')) return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (event.key === '[') markStart();
            else if (event.key === ']') markEnd();
            else if (event.key === 'l' || event.key === 'L') {
                if (loopRef.current) setLoop(null);
                else if (draft) play(draft);
                else return;
            } else return;
            event.preventDefault();
        };
        window.addEventListener('keydown', keyboard);
        return () => window.removeEventListener('keydown', keyboard);
    }, [markStart, markEnd, play, draft]);

    const looping = (moment: Moment) => loop?.id === moment.id;

    return (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-3" aria-label="Moments">
            <div className="flex flex-wrap items-center gap-2">
                <RepeatIcon className="size-4 text-muted-foreground" />
                <span className="text-sm font-medium">Loop a moment</span>
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    <Button size="sm" variant={start !== null ? 'secondary' : 'outline'} onClick={markStart}>
                        Start {start !== null ? <span className="tabular-nums">{formatClock(start, true)}</span> : null}
                        <Kbd className="ml-1 hidden sm:inline-flex">[</Kbd>
                    </Button>
                    <Button size="sm" variant={end !== null ? 'secondary' : 'outline'} onClick={markEnd}>
                        End {end !== null ? <span className="tabular-nums">{formatClock(end, true)}</span> : null}
                        <Kbd className="ml-1 hidden sm:inline-flex">]</Kbd>
                    </Button>
                    {loop ? (
                        <Button size="sm" onClick={() => setLoop(null)}>
                            <SquareIcon data-icon="inline-start" /> Stop loop
                        </Button>
                    ) : (
                        <Button size="sm" disabled={!draft} onClick={() => draft && play(draft)}>
                            <RepeatIcon data-icon="inline-start" /> Loop
                        </Button>
                    )}
                    {start !== null || end !== null ? (
                        <Button size="icon-sm" variant="ghost" onClick={clear} aria-label="Clear the marks">
                            <XIcon />
                        </Button>
                    ) : null}
                </div>
            </div>

            {draft ? (
                <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        save();
                    }}
                >
                    <Input
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        placeholder={`Name it (optional) · ${formatClock(draft.start)}–${formatClock(draft.end)}, ${(draft.end - draft.start).toFixed(1)}s`}
                        maxLength={200}
                        className="h-8 min-w-48 flex-1"
                    />
                    <Button size="sm" type="submit" disabled={saving}>
                        <BookmarkPlusIcon data-icon="inline-start" /> Save moment
                    </Button>
                </form>
            ) : start === null && end === null && !moments.length ? (
                <p className="text-xs text-muted-foreground">
                    Play the video, press Start where it should begin and End where it should stop. It replays just that
                    part.
                </p>
            ) : null}

            {moments.length ? (
                <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                    {moments.map((moment) => (
                        <div
                            key={moment.id}
                            className={cn(
                                'group/moment flex shrink-0 items-center rounded-full border text-xs transition-colors',
                                looping(moment)
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'bg-background hover:bg-muted',
                            )}
                        >
                            <button
                                type="button"
                                className="flex items-center gap-1.5 py-1 pr-1 pl-2.5"
                                onClick={() =>
                                    looping(moment)
                                        ? setLoop(null)
                                        : play({ start: moment.start_time, end: moment.end_time, id: moment.id })
                                }
                            >
                                <RepeatIcon className="size-3" />
                                <span className="max-w-40 truncate">{moment.title || 'Moment'}</span>
                                <span className="tabular-nums opacity-70">
                                    {formatClock(moment.start_time)}–{formatClock(moment.end_time)}
                                </span>
                            </button>
                            <button
                                type="button"
                                className="mr-1 flex size-5 items-center justify-center rounded-full opacity-60 hover:opacity-100"
                                aria-label={`Delete ${moment.title || 'this moment'}`}
                                onClick={() => {
                                    if (looping(moment)) setLoop(null);
                                    router.delete(`/moments/${moment.id}`, {
                                        preserveScroll: true,
                                        preserveState: true,
                                        only: ['moments'],
                                    });
                                }}
                            >
                                <XIcon className="size-3" />
                            </button>
                        </div>
                    ))}
                </div>
            ) : null}
        </section>
    );
};

export { MomentsBar };
