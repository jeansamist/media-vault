import { Card } from '@/components/ui/card';
import { MediaThumb } from '@/components/media-thumb';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { formatDuration } from '@/lib/format';
import { KIND_ICONS, hasThumbnail, isPending } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { Link } from '@inertiajs/react';
import { CheckIcon, PlayIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';

/** Only items with a real thumbnail are worth a big tile. */
const hasPicture = (media: Media) =>
    !isPending(media) &&
    media.status === 'ready' &&
    hasThumbnail(media) &&
    (media.kind === 'video' || media.kind === 'image');

/** The items the gallery shows: the latest four with a real picture. */
const bentoPicks = (media: Media[]) => media.filter(hasPicture).slice(0, 4);

/** Where each tile sits, by how many there are (gallery-01 uses four). */
const LAYOUTS: Record<number, string[]> = {
    1: ['sm:col-span-4 sm:row-span-2'],
    2: ['sm:col-span-2 sm:row-span-2', 'sm:col-span-2 sm:row-span-2'],
    3: ['sm:col-span-2 sm:row-span-2', 'sm:col-span-2', 'sm:col-span-2'],
    4: ['sm:col-span-2 sm:row-span-2', 'sm:col-span-2', 'sm:col-span-1', 'sm:col-span-1'],
};

/**
 * gallery-01: a large tile on the left, a wide one top right and two small ones
 * under it, each a real thumbnail with the title over a dark fade.
 */
const MediaBento = ({
    media,
    className,
    selected = new Set(),
    onToggle,
    onTrash,
}: {
    media: Media[];
    className?: string;
    selected?: Set<number>;
    onToggle?: (id: number, range: boolean) => void;
    onTrash?: (id: number) => void;
}) => {
    const picks = bentoPicks(media);
    if (!picks.length) return null;
    const layout = LAYOUTS[picks.length]!;

    return (
        <div
            className={cn(
                'grid auto-rows-[11rem] grid-cols-1 gap-4 sm:auto-rows-[12rem] sm:grid-cols-4 lg:auto-rows-[14rem]',
                className,
            )}
        >
            {picks.map((item, index) => (
                <BentoTile
                    key={item.id}
                    media={item}
                    large={index === 0}
                    className={layout[index]}
                    selected={selected.has(item.id)}
                    onToggle={onToggle}
                    onTrash={onTrash}
                />
            ))}
        </div>
    );
};

/** Media as a photo gallery: same-size picture tiles, in order, newest first. */
const MediaGallery = ({
    media,
    className,
    selected = new Set(),
    onToggle,
    onTrash,
}: {
    media: Media[];
    className?: string;
    selected?: Set<number>;
    onToggle?: (id: number, range: boolean) => void;
    onTrash?: (id: number) => void;
}) => (
    <div
        className={cn(
            'grid auto-rows-[10rem] grid-cols-2 gap-3 sm:auto-rows-[12rem] sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
            className,
        )}
    >
        {media.map((item) => (
            <BentoTile
                key={item.id}
                media={item}
                large={false}
                selected={selected.has(item.id)}
                onToggle={onToggle}
                onTrash={onTrash}
            />
        ))}
    </div>
);

/** Row heights for the justified gallery's sizes, in pixels. */
const ROW_HEIGHTS = { small: 150, medium: 220, large: 320 } as const;
type GallerySize = keyof typeof ROW_HEIGHTS;

/** Width over height, kept sane for odd files and defaulted when unknown. */
const shapeOf = (media: Media) => {
    const ratio = media.width && media.height ? media.width / media.height : 4 / 3;
    return Math.min(3, Math.max(0.5, ratio));
};

/**
 * A justified photo wall: every picture keeps its shape, each row has one height and
 * fills the width, and the order is kept. The last row isn't stretched.
 */
const JustifiedGallery = ({
    media,
    size = 'medium',
    className,
    selected = new Set(),
    onToggle,
    onTrash,
}: {
    media: Media[];
    size?: GallerySize;
    className?: string;
    selected?: Set<number>;
    onToggle?: (id: number, range: boolean) => void;
    onTrash?: (id: number) => void;
}) => {
    const height = ROW_HEIGHTS[size];
    return (
        <div className={cn('flex flex-wrap gap-2 after:grow-[999]', className)}>
            {media.map((item) => {
                const ratio = shapeOf(item);
                return (
                    <div
                        key={item.id}
                        className="relative max-w-full"
                        style={{ flex: `${ratio} 1 ${Math.round(ratio * height)}px`, aspectRatio: ratio }}
                    >
                        <BentoTile
                            media={item}
                            large={false}
                            quiet
                            className="absolute inset-0"
                            selected={selected.has(item.id)}
                            onToggle={onToggle}
                            onTrash={onTrash}
                        />
                    </div>
                );
            })}
        </div>
    );
};

const BentoTile = ({
    media,
    large,
    quiet = false,
    className,
    selected,
    onToggle,
    onTrash,
}: {
    media: Media;
    large: boolean;
    /** Picture first: the title and details appear on hover, the length stays in a corner. */
    quiet?: boolean;
    className?: string;
    selected: boolean;
    onToggle?: (id: number, range: boolean) => void;
    onTrash?: (id: number) => void;
}) => {
    const Icon = KIND_ICONS[media.kind];
    const [hovered, setHovered] = useState(false);
    const length = formatDuration(media.duration);
    const subtitle = [media.kind === 'video' ? 'Video' : 'Photo', length, media.tags[0] ? `#${media.tags[0]}` : null]
        .filter(Boolean)
        .join(' · ');

    return (
        <ContextMenu>
            <ContextMenuTrigger
                className={cn('group relative block min-h-0 rounded-2xl', className)}
                onPointerEnter={() => setHovered(true)}
                onPointerLeave={() => setHovered(false)}
                onFocus={() => setHovered(true)}
                onBlur={() => setHovered(false)}
            >
                <Card
                    className={cn(
                        'group relative size-full gap-0 overflow-hidden rounded-2xl border-none p-0 ring-0',
                        'after:pointer-events-none after:absolute after:inset-0 after:bg-linear-to-b after:from-transparent after:from-60% after:to-gray-950',
                        large && 'after:from-40%',
                        quiet &&
                            'rounded-xl after:from-50% after:to-gray-950/90 after:opacity-0 after:transition-opacity after:duration-300 group-hover:after:opacity-100',
                        selected && 'ring-2 ring-primary',
                    )}
                >
                    <Link
                        href={`/media/${media.id}`}
                        prefetch
                        onClick={(event) => {
                            if ((event.metaKey || event.ctrlKey || event.shiftKey) && onToggle) {
                                event.preventDefault();
                                onToggle(media.id, event.shiftKey);
                            }
                        }}
                        className="absolute inset-0 z-10 rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                        aria-label={media.title}
                    />
                    <MediaThumb
                        media={media}
                        showDuration={false}
                        priority={large}
                        hovered={hovered}
                        className="size-full transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
                    />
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
                                'absolute top-3 left-3 z-20 flex size-8 items-center justify-center rounded-full border-2 shadow-md transition-opacity',
                                selected
                                    ? 'border-primary bg-primary text-primary-foreground opacity-100'
                                    : 'border-white/90 bg-black/35 text-transparent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
                            )}
                        >
                            <CheckIcon className="size-4" />
                        </button>
                    ) : null}
                    {media.kind === 'video' ? (
                        <span className="absolute top-3 right-3 z-10 flex size-8 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition-opacity group-hover:opacity-100 sm:opacity-0">
                            <PlayIcon className="size-3.5 translate-x-px fill-current" />
                        </span>
                    ) : null}
                    {quiet && length ? (
                        <span className="absolute right-2 bottom-2 z-10 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums transition-opacity group-hover:opacity-0">
                            {length}
                        </span>
                    ) : null}
                    <div
                        className={cn(
                            'pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col gap-0.5 p-4 text-white',
                            quiet &&
                                'translate-y-1 p-3 opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100',
                        )}
                    >
                        <span
                            className={cn(
                                'line-clamp-2 font-medium text-balance',
                                large ? 'text-lg sm:text-xl' : 'text-sm',
                            )}
                        >
                            {media.title}
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-white/70">
                            <Icon className="size-3.5" />
                            {subtitle}
                        </span>
                    </div>
                </Card>
            </ContextMenuTrigger>
            <ContextMenuContent>
                <ContextMenuItem onClick={() => onToggle?.(media.id, false)}>
                    <CheckIcon /> {selected ? 'Deselect item' : 'Select item'}
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem variant="destructive" onClick={() => onTrash?.(media.id)}>
                    <Trash2Icon /> Move to trash
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    );
};

export { JustifiedGallery, MediaBento, MediaGallery, ROW_HEIGHTS, bentoPicks };
export type { GallerySize };
