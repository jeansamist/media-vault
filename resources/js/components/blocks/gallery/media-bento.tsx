import { Card } from '@/components/ui/card';
import { formatDuration } from '@/lib/format';
import { KIND_ICONS, isPending, thumbnailUrl } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { Link } from '@inertiajs/react';
import { PlayIcon } from 'lucide-react';

/** Only items with a real thumbnail are worth a big tile. */
const hasPicture = (media: Media) =>
    !isPending(media) &&
    media.status === 'ready' &&
    media.analysis === 'done' &&
    (media.kind === 'video' || media.kind === 'image');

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
const MediaBento = ({ media, className }: { media: Media[]; className?: string }) => {
    const picks = media.filter(hasPicture).slice(0, 4);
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
                <BentoTile key={item.id} media={item} large={index === 0} className={layout[index]} />
            ))}
        </div>
    );
};

const BentoTile = ({ media, large, className }: { media: Media; large: boolean; className?: string }) => {
    const Icon = KIND_ICONS[media.kind];
    const length = formatDuration(media.duration);
    const subtitle = [media.kind === 'video' ? 'Video' : 'Photo', length, media.tags[0] ? `#${media.tags[0]}` : null]
        .filter(Boolean)
        .join(' · ');

    return (
        <Card
            className={cn(
                'group relative gap-0 overflow-hidden rounded-2xl border-none p-0 ring-0',
                'after:pointer-events-none after:absolute after:inset-0 after:bg-linear-to-b after:from-transparent after:from-60% after:to-gray-950',
                large && 'after:from-40%',
                className,
            )}
        >
            <Link
                href={`/media/${media.id}`}
                prefetch
                className="absolute inset-0 z-10 rounded-2xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                aria-label={media.title}
            />
            <img
                src={thumbnailUrl(media)}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
            />
            {media.kind === 'video' ? (
                <span className="absolute top-3 right-3 z-10 flex size-8 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur-sm transition-opacity group-hover:opacity-100 sm:opacity-0">
                    <PlayIcon className="size-3.5 translate-x-px fill-current" />
                </span>
            ) : null}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col gap-0.5 p-4 text-white">
                <span className={cn('line-clamp-2 font-medium text-balance', large ? 'text-lg sm:text-xl' : 'text-sm')}>
                    {media.title}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-white/70">
                    <Icon className="size-3.5" />
                    {subtitle}
                </span>
            </div>
        </Card>
    );
};

export { MediaBento };
