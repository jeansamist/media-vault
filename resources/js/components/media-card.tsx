import { MediaThumb } from '@/components/media-thumb';
import { Badge } from '@/components/ui/badge';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { formatBytes, percentOf } from '@/lib/format';
import { KIND_ICONS, isPending } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { Link, router } from '@inertiajs/react';
import { CheckIcon, CircleAlertIcon, ExternalLinkIcon, Trash2Icon } from 'lucide-react';
import { memo } from 'react';

/** One item in the library grid. Pending items show progress instead of linking. */
interface MediaCardProps {
    media: Media;
    className?: string;
    selected?: boolean;
    onToggle?: (id: number, range: boolean) => void;
    onTrash?: (id: number) => void;
}

/**
 * Memoised: give it stable `onToggle`/`onTrash` callbacks and selecting one card
 * re-renders only that card, not the whole grid.
 */
const MediaCard = memo(function MediaCard({ media, className, selected = false, onToggle, onTrash }: MediaCardProps) {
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

    const card =
        pending || failed ? (
            <div className={classes}>{body}</div>
        ) : (
            <Link
                href={`/media/${media.id}`}
                className={cn(classes, selected && 'bg-primary/10 ring-2 ring-primary')}
                prefetch
                onClick={(event) => {
                    if ((event.metaKey || event.ctrlKey || event.shiftKey) && onToggle) {
                        event.preventDefault();
                        onToggle(media.id, event.shiftKey);
                    }
                }}
            >
                {body}
            </Link>
        );

    return (
        <ContextMenu>
            <ContextMenuTrigger className="group relative block rounded-3xl [contain-intrinsic-size:auto_16rem] [content-visibility:auto]">
                {card}
                {onToggle ? (
                    <button
                        type="button"
                        data-select-media={media.id}
                        aria-label={`${selected ? 'Deselect' : 'Select'} ${media.title}`}
                        aria-pressed={selected}
                        onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onToggle(media.id, event.shiftKey);
                        }}
                        className={cn(
                            'absolute top-3 left-3 z-20 flex size-7 items-center justify-center rounded-full border-2 shadow-md transition-opacity',
                            selected
                                ? 'border-primary bg-primary text-primary-foreground opacity-100'
                                : 'border-white/90 bg-black/35 text-transparent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                        )}
                    >
                        <CheckIcon className="size-4" />
                    </button>
                ) : null}
            </ContextMenuTrigger>
            <ContextMenuContent>
                <ContextMenuItem onClick={() => onToggle?.(media.id, false)}>
                    <CheckIcon /> {selected ? 'Deselect item' : 'Select item'}
                </ContextMenuItem>
                {!pending && !failed ? (
                    <ContextMenuItem onClick={() => router.visit(`/media/${media.id}`)}>
                        <ExternalLinkIcon /> Open item
                    </ContextMenuItem>
                ) : null}
                <ContextMenuSeparator />
                <ContextMenuItem variant="destructive" onClick={() => onTrash?.(media.id)}>
                    <Trash2Icon /> Move to trash
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    );
});

const Pending = ({ media }: { media: Media }) => {
    const importing = media.status === 'importing';
    const percent = percentOf(media.progress_bytes, media.progress_total);
    const label = importing
        ? media.progress_bytes
            ? `Downloading · ${formatBytes(media.progress_bytes)}${media.progress_total ? ` of ${formatBytes(media.progress_total)}` : ''}`
            : 'Waiting for the downloader…'
        : percent !== null && media.progress_bytes
          ? `Encrypting ${Math.round(percent)}%`
          : 'Encrypting…';

    return (
        <div className="flex flex-col gap-1.5">
            <Progress value={percent} />
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <Spinner className="size-3" />
                {label}
            </span>
        </div>
    );
};

export { MediaCard };
