import { formatDuration } from '@/lib/format';
import { KIND_ICONS, isPending, previewUrl, thumbnailUrl } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { useState } from 'react';

interface MediaThumbProps {
    media: Media;
    className?: string;
    /** Show the length in a corner badge. */
    showDuration?: boolean;
}

/**
 * A decrypted thumbnail, served by the vault once analysis has cut one. Falls
 * back to the kind's icon when there is none (documents, or analysis pending).
 */
const MediaThumb = ({ media, className, showDuration = true }: MediaThumbProps) => {
    const [failed, setFailed] = useState(false);
    const [previewFailed, setPreviewFailed] = useState(false);
    const [previewing, setPreviewing] = useState(false);
    const Icon = KIND_ICONS[media.kind];
    const length = showDuration ? formatDuration(media.duration) : null;
    const canShow = !isPending(media) && media.analysis === 'done' && !failed;

    return (
        <div
            className={cn('relative overflow-hidden bg-muted', className)}
            onMouseEnter={() => {
                if (media.kind !== 'video' || !canShow || previewFailed) return;
                setPreviewing(true);
            }}
            onMouseLeave={() => setPreviewing(false)}
        >
            {canShow ? (
                <img
                    src={thumbnailUrl(media)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={() => setFailed(true)}
                    className="size-full object-cover"
                />
            ) : (
                <div className="flex size-full items-center justify-center text-muted-foreground">
                    <Icon className="size-7" />
                </div>
            )}
            {media.kind === 'video' && canShow && previewing && !previewFailed ? (
                <img
                    src={previewUrl(media)}
                    alt=""
                    aria-hidden="true"
                    onError={() => setPreviewFailed(true)}
                    className="absolute inset-0 size-full object-cover"
                />
            ) : null}
            {length ? (
                <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                    {length}
                </span>
            ) : null}
        </div>
    );
};

export { MediaThumb };
