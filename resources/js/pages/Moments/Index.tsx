import { AppShell } from '@/components/app-shell';
import { PageHeader } from '@/components/blocks/page-header/page-header';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { AppLayout } from '@/layouts/app-layout';
import { formatClock } from '@/lib/format';
import { hasThumbnail, streamUrl, thumbnailUrl } from '@/lib/media';
import { relativeTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { Folder, Media, Moment } from '@/types/vault';
import { Link, router } from '@inertiajs/react';
import { RepeatIcon, Trash2Icon } from 'lucide-react';
import { useRef, useState } from 'react';

interface Props {
    moments: { moment: Moment; media: Media }[];
    folders: Folder[];
}

export default function Moments({ moments, folders }: Props) {
    return (
        <AppShell title="Moments" folders={folders}>
            <PageHeader
                crumbs={[{ label: 'Library', href: '/' }, { label: 'Moments' }]}
                icon={RepeatIcon}
                title="Moments"
                description={
                    moments.length
                        ? `${moments.length} saved ${moments.length === 1 ? 'loop' : 'loops'}. Hover to preview, click to replay.`
                        : 'Loops you cut from your videos.'
                }
            />
            {moments.length ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {moments.map(({ moment, media }) => (
                        <MomentCard key={moment.id} moment={moment} media={media} />
                    ))}
                </div>
            ) : (
                <Empty className="border">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <RepeatIcon />
                        </EmptyMedia>
                        <EmptyTitle>No moments yet</EmptyTitle>
                        <EmptyDescription>
                            Open a video, mark a start and an end under the player, and save it. It shows up here.
                        </EmptyDescription>
                    </EmptyHeader>
                </Empty>
            )}
        </AppShell>
    );
}

/** A saved loop: its poster, and on hover the loop itself, muted. */
const MomentCard = ({ moment, media }: { moment: Moment; media: Media }) => {
    const video = useRef<HTMLVideoElement>(null);
    const [hovered, setHovered] = useState(false);
    const [playing, setPlaying] = useState(false);
    const length = moment.end_time - moment.start_time;
    const added = relativeTime(moment.created_at);

    return (
        <div className="group flex flex-col gap-2">
            <div
                className="relative aspect-video overflow-hidden rounded-2xl bg-muted"
                onPointerEnter={() => setHovered(true)}
                onPointerLeave={() => {
                    setHovered(false);
                    setPlaying(false);
                }}
            >
                {hasThumbnail(media) ? (
                    <img src={thumbnailUrl(media)} alt="" loading="lazy" className="size-full object-cover" />
                ) : null}
                {hovered ? (
                    <video
                        ref={video}
                        src={`${streamUrl(media)}#t=${moment.start_time},${moment.end_time}`}
                        muted
                        autoPlay
                        playsInline
                        preload="auto"
                        onLoadedMetadata={(event) => {
                            event.currentTarget.currentTime = moment.start_time;
                        }}
                        onPlaying={() => setPlaying(true)}
                        onTimeUpdate={(event) => {
                            const element = event.currentTarget;
                            if (element.currentTime >= moment.end_time || element.currentTime < moment.start_time - 1) {
                                element.currentTime = moment.start_time;
                                element.play().catch(() => undefined);
                            }
                        }}
                        onPause={(event) => {
                            const element = event.currentTarget;
                            if (hovered && element.currentTime >= moment.end_time - 0.3) {
                                element.currentTime = moment.start_time;
                                element.play().catch(() => undefined);
                            }
                        }}
                        className={cn(
                            'absolute inset-0 size-full object-cover transition-opacity duration-200',
                            playing ? 'opacity-100' : 'opacity-0',
                        )}
                    />
                ) : null}
                <Link
                    href={`/media/${media.id}?moment=${moment.id}`}
                    className="absolute inset-0 z-10 rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                    aria-label={`Replay ${moment.title || media.title}`}
                />
                <span className="absolute bottom-2 left-2 z-20 flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                    <RepeatIcon className="size-3" />
                    {formatClock(moment.start_time)} – {formatClock(moment.end_time)} · {Math.round(length)}s
                </span>
                <Button
                    size="icon-sm"
                    variant="secondary"
                    className="absolute top-2 right-2 z-20 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label="Delete this moment"
                    onClick={() => router.delete(`/moments/${moment.id}`, { preserveScroll: true })}
                >
                    <Trash2Icon />
                </Button>
            </div>
            <div className="flex min-w-0 flex-col px-1">
                <span className="truncate text-sm font-medium">{moment.title || media.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                    {moment.title ? media.title : null}
                    {moment.title && added ? ' · ' : null}
                    {added ? `Saved ${added}` : null}
                </span>
            </div>
        </div>
    );
};

Moments.layout = AppLayout;
