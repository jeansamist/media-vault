import { AppShell, LinkButton } from '@/components/app-shell';
import { PageHeader } from '@/components/blocks/page-header/page-header';
import { ImportForm } from '@/components/forms/import.form';
import { ProbeForm } from '@/components/forms/probe.form';
import { MediaThumb } from '@/components/media-thumb';
import { Steps } from '@/components/steps';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { AppLayout } from '@/layouts/app-layout';
import { formatBytes, formatDuration, formatEta, percentOf } from '@/lib/format';
import { hasThumbnail } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Folder, Media, Probe } from '@/types/vault';
import { Link, router, usePoll } from '@inertiajs/react';
import { ArrowRightIcon, FilmIcon, Link2Icon, PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface Props {
    folders: Folder[];
    current_folder: number | null;
    /** The import just queued, followed live. */
    current: Media | null;
    recent: Media[];
}

const STEPS = ['Paste a link', 'Pick a quality', 'Import'];

/** How the extractor found the video. */
const STRATEGIES: Record<string, string> = {
    'yt-dlp': 'Site extractor',
    iframe: 'Embedded player',
    'page-sniffer': 'Found in the page',
    'headless-browser': 'Captured in a browser',
    direct: 'Direct link',
};

export default function Create({ folders, current_folder, current, recent }: Props) {
    const [probe, setProbe] = useState<Probe | null>(null);
    const [reading, setReading] = useState(false);

    const tracking = !probe && !reading ? current : null;
    const step = probe || reading ? 1 : tracking ? 2 : 0;
    const others = recent.filter((item) => item.id !== tracking?.id);

    const live = tracking ? stageOf(tracking).active : false;
    const { start, stop } = usePoll(1000, { only: ['current', 'recent'] }, { autoStart: false });
    useEffect(() => {
        if (live) start();
        else stop();
    }, [live, start, stop]);

    return (
        <AppShell title="Import a link" folders={folders} currentFolder={current_folder}>
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
                <PageHeader
                    icon={Link2Icon}
                    title="Import a link"
                    description="Paste a link to a video. The vault reads the page, downloads the quality you pick, and encrypts it the moment it lands."
                    crumbs={[{ label: 'Library', href: '/' }, { label: 'Import a link' }]}
                    badge={live ? <Badge variant="secondary">Importing</Badge> : null}
                />
                <div className="overflow-x-auto border-b [scrollbar-width:none]">
                    <Steps steps={STEPS} current={step} />
                </div>

                <Card className="rounded-2xl">
                    <CardContent>
                        <ProbeForm
                            onReading={(value) => {
                                setReading(value);
                                if (value) setProbe(null);
                            }}
                            onResult={setProbe}
                        />
                    </CardContent>
                </Card>

                {reading ? <ProbeSkeleton /> : null}
                {probe ? (
                    <ProbeCard
                        probe={probe}
                        folders={folders}
                        folder={current_folder}
                        onDismiss={() => setProbe(null)}
                    />
                ) : null}
                {tracking ? <Tracking media={tracking} /> : null}

                {others.length && !probe && !reading ? <Recent items={others} /> : null}
            </div>
        </AppShell>
    );
}

Create.layout = AppLayout;

/** Step two: what the vault found behind the link, with the choice of quality. */
const ProbeCard = ({
    probe,
    folders,
    folder,
    onDismiss,
}: {
    probe: Probe;
    folders: Folder[];
    folder: number | null;
    onDismiss: () => void;
}) => (
    <Card className="animate-in rounded-2xl py-0 duration-300 fade-in slide-in-from-bottom-2">
        <div className="flex flex-col gap-4 border-b p-4 sm:flex-row sm:p-5">
            <RemoteThumbnail src={probe.thumbnail} duration={probe.duration} />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex items-start justify-between gap-3">
                    <h2 className="line-clamp-2 text-lg leading-snug font-semibold">{probe.title}</h2>
                    <Button variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Start over">
                        <XIcon />
                    </Button>
                </div>
                <p className="truncate text-sm text-muted-foreground">
                    {[probe.uploader, probe.extractor, formatDuration(probe.duration)].filter(Boolean).join(' · ')}
                </p>
                <div className="mt-auto flex flex-wrap gap-1.5">
                    <Badge variant="outline">{STRATEGIES[probe.strategy] ?? probe.strategy}</Badge>
                    <Badge variant="outline" className="tabular-nums">
                        {probe.formats.length} {probe.formats.length === 1 ? 'quality' : 'qualities'}
                    </Badge>
                </div>
            </div>
        </div>
        <CardContent className="p-4 sm:p-5">
            <ImportForm key={probe.id} probe={probe} folders={folders} folder={folder} onDone={onDismiss} />
        </CardContent>
    </Card>
);

/** The site's own thumbnail, which lives on the site: it can fail, so an icon stands in. */
const RemoteThumbnail = ({ src, duration }: { src: string | null; duration: number | null }) => {
    const [failed, setFailed] = useState(false);
    const length = formatDuration(duration);

    return (
        <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-muted sm:w-48">
            {src && !failed ? (
                <img
                    src={src}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={() => setFailed(true)}
                    className="size-full object-cover"
                />
            ) : (
                <div className="flex size-full items-center justify-center text-muted-foreground">
                    <FilmIcon className="size-6" />
                </div>
            )}
            {length ? (
                <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                    {length}
                </span>
            ) : null}
        </div>
    );
};

/** Where an import stands, in words, and whether it's still moving. */
const stageOf = (media: Media) => {
    switch (media.status) {
        case 'importing':
            return { label: 'Downloading', active: true, tone: 'secondary' as const };
        case 'processing':
            return { label: 'Encrypting', active: true, tone: 'secondary' as const };
        case 'failed':
            return { label: 'Failed', active: false, tone: 'destructive' as const };
        default:
            return hasThumbnail(media)
                ? { label: 'Ready', active: false, tone: 'default' as const }
                : { label: 'Preparing', active: true, tone: 'secondary' as const };
    }
};

/** Bytes per second, smoothed across the page's polls. */
const useSpeed = (media: Media) => {
    const last = useRef<{ bytes: number; at: number; status: string } | null>(null);
    const [speed, setSpeed] = useState<number | null>(null);

    useEffect(() => {
        const now = Date.now();
        const previous = last.current;
        last.current = { bytes: media.progress_bytes, at: now, status: media.status };
        if (!previous || previous.status !== media.status) {
            setSpeed(null);
            return;
        }
        const seconds = (now - previous.at) / 1000;
        if (seconds <= 0) return;
        const instant = Math.max(0, media.progress_bytes - previous.bytes) / seconds;
        setSpeed((current) => (current === null ? instant : current * 0.6 + instant * 0.4));
    }, [media.progress_bytes, media.status]);

    return speed;
};

/** Step three: the import that was just queued, followed live until it's in the library. */
const Tracking = ({ media }: { media: Media }) => {
    const stage = stageOf(media);
    const moving = media.status === 'importing' || media.status === 'processing';
    const speed = useSpeed(media);
    const percent = moving ? percentOf(media.progress_bytes, media.progress_total) : null;
    const remaining = (media.progress_total ?? 0) - media.progress_bytes;

    return (
        <Card className="animate-in rounded-2xl py-0 duration-300 fade-in slide-in-from-bottom-2" aria-live="polite">
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
                <MediaThumb media={media} preview={false} className="aspect-video w-full shrink-0 rounded-xl sm:w-48" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div>
                        <Badge variant={stage.tone}>{stage.label}</Badge>
                    </div>
                    <h2 className="line-clamp-2 text-lg leading-snug font-semibold">{media.title}</h2>
                    <p className="truncate text-sm text-muted-foreground">{media.source_url}</p>
                </div>
            </div>

            {moving ? (
                <CardContent className="flex flex-col gap-4 border-t p-4 sm:p-5">
                    <div className="flex flex-col gap-2">
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-sm text-muted-foreground tabular-nums">
                                {media.progress_total
                                    ? `${formatBytes(media.progress_bytes)} of ${formatBytes(media.progress_total)}`
                                    : formatBytes(media.progress_bytes)}
                            </span>
                            {percent !== null ? (
                                <span className="text-2xl font-semibold tabular-nums">{percent.toFixed(0)}%</span>
                            ) : null}
                        </div>
                        <Progress value={percent} aria-label={`${stage.label} progress`} />
                    </div>
                    <dl className="grid grid-cols-3 gap-2">
                        <Stat label="Speed" value={speed ? `${formatBytes(speed)}/s` : '—'} />
                        <Stat label="Time left" value={formatEta(remaining, speed) ?? '—'} />
                        <Stat label="Step" value={stage.label} />
                    </dl>
                </CardContent>
            ) : null}

            {stage.label === 'Preparing' ? (
                <CardContent className="border-t p-4 text-sm text-muted-foreground sm:p-5">
                    Encrypted and in your library. The thumbnail and tags are on their way.
                </CardContent>
            ) : null}
            {stage.label === 'Ready' ? (
                <CardContent className="border-t p-4 text-sm text-muted-foreground sm:p-5">
                    Done. {formatBytes(media.size)}, encrypted and in your library.
                </CardContent>
            ) : null}
            {media.status === 'failed' ? (
                <CardContent className="border-t p-4 text-sm text-destructive sm:p-5">
                    {media.error ?? 'The import failed.'}
                </CardContent>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 p-4 sm:px-5">
                {media.status === 'ready' ? (
                    <LinkButton href={`/media/${media.id}`} size="lg">
                        Open <ArrowRightIcon data-icon="inline-end" />
                    </LinkButton>
                ) : null}
                <Button variant="outline" onClick={() => router.visit('/imports/new')}>
                    <PlusIcon data-icon="inline-start" /> Another link
                </Button>
            </div>
        </Card>
    );
};

const Stat = ({ label, value }: { label: string; value: string }) => (
    <div className="flex flex-col gap-0.5 rounded-xl border bg-muted/30 px-3 py-2">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate text-sm font-medium tabular-nums">{value}</dd>
    </div>
);

/** While the vault reads the link. */
const ProbeSkeleton = () => (
    <Card className="rounded-2xl">
        <CardContent className="flex flex-col gap-4 sm:flex-row">
            <Skeleton className="aspect-video w-full rounded-xl sm:w-48" />
            <div className="flex flex-1 flex-col gap-3">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-4 w-1/3" />
                <div className="mt-auto flex gap-1.5">
                    <Skeleton className="h-5 w-24 rounded-full" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                </div>
            </div>
        </CardContent>
    </Card>
);

const Recent = ({ items }: { items: Media[] }) => (
    <section className="flex flex-col gap-3" aria-labelledby="recent-heading">
        <div className="flex items-center justify-between">
            <h2 id="recent-heading" className="text-sm font-semibold">
                Recent imports
            </h2>
            <LinkButton href="/" variant="ghost" size="sm">
                Library <ArrowRightIcon data-icon="inline-end" />
            </LinkButton>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
            {items.map((item) => {
                const stage = stageOf(item);
                return (
                    <li key={item.id}>
                        <Link
                            href={item.status === 'ready' ? `/media/${item.id}` : `/imports/new?media=${item.id}`}
                            className={cn(
                                'flex items-center gap-3 rounded-2xl border bg-card p-2.5 transition-colors hover:bg-muted/50',
                                'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                            )}
                        >
                            <MediaThumb
                                media={item}
                                preview={false}
                                showDuration={false}
                                className="aspect-video w-24 shrink-0 rounded-lg"
                            />
                            <div className="flex min-w-0 flex-col gap-1">
                                <span className="line-clamp-1 text-sm font-medium">{item.title}</span>
                                <div>
                                    <Badge variant={stage.tone}>{stage.label}</Badge>
                                </div>
                            </div>
                        </Link>
                    </li>
                );
            })}
        </ul>
    </section>
);
