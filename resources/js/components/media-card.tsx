import { MediaThumb } from '@/components/media-thumb';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { formatBytes, percentOf } from '@/lib/format';
import { KIND_ICONS, isPending } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { Link } from '@inertiajs/react';
import { CircleAlertIcon } from 'lucide-react';

/** One item in the library grid. Pending items show progress instead of linking. */
const MediaCard = ({ media, className }: { media: Media; className?: string }) => {
    const Icon = KIND_ICONS[media.kind];
    const pending = isPending(media);
    const failed = media.status === 'failed';

    const body = (
        <>
            <MediaThumb media={media} className="aspect-video w-full rounded-2xl" />
            <div className="flex min-w-0 flex-col gap-1.5 px-1">
                <div className="flex items-start gap-2">
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="line-clamp-2 text-sm leading-snug font-medium">
                        {media.title || media.file_name}
                    </span>
                </div>
                {pending ? <Pending media={media} /> : null}
                {failed ? (
                    <p className="flex items-start gap-1.5 text-xs text-destructive">
                        <CircleAlertIcon className="mt-px size-3.5 shrink-0" />
                        <span className="line-clamp-2">{media.error ?? 'This import failed.'}</span>
                    </p>
                ) : null}
                {!pending && !failed && media.tags.length ? (
                    <div className="flex flex-wrap gap-1">
                        {media.tags.slice(0, 3).map((tag) => (
                            <Badge key={tag} variant="secondary" className="font-normal">
                                {tag}
                            </Badge>
                        ))}
                        {media.tags.length > 3 ? (
                            <Badge variant="outline" className="font-normal">
                                +{media.tags.length - 3}
                            </Badge>
                        ) : null}
                    </div>
                ) : null}
            </div>
        </>
    );

    const classes = cn(
        'group flex min-w-0 flex-col gap-2.5 rounded-3xl p-1.5 outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50',
        !pending && !failed && 'hover:bg-muted/60',
        className,
    );

    return pending || failed ? (
        <div className={classes}>{body}</div>
    ) : (
        <Link href={`/media/${media.id}`} className={classes} prefetch>
            {body}
        </Link>
    );
};

const Pending = ({ media }: { media: Media }) => {
    const importing = media.status === 'importing';
    const percent = importing ? percentOf(media.progress_bytes, media.progress_total) : null;

    return (
        <div className="flex flex-col gap-1.5">
            <Progress value={percent} />
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <Spinner className="size-3" />
                {importing
                    ? media.progress_bytes
                        ? `Downloading · ${formatBytes(media.progress_bytes)}${media.progress_total ? ` of ${formatBytes(media.progress_total)}` : ''}`
                        : 'Waiting for the downloader…'
                    : 'Encrypting…'}
            </span>
        </div>
    );
};

export { MediaCard };
