import { formatDuration } from '@/lib/format';
import { KIND_ICONS, isPending, previewUrl, thumbnailUrl } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { useEffect, useRef, useState } from 'react';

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
    const container = useRef<HTMLDivElement>(null);
    const Icon = KIND_ICONS[media.kind];
    const length = showDuration ? formatDuration(media.duration) : null;
    const canShow = !isPending(media) && media.analysis === 'done' && !failed;

    useEffect(() => {
        const element = container.current;
        if (!element || media.kind !== 'video' || !canShow || previewFailed) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry?.isIntersecting) return;
            observer.disconnect();
            const image = new Image();
            image.onerror = () => setPreviewFailed(true);
            image.src = previewUrl(media);
        }, { rootMargin: '650px 0px' });
        observer.observe(element);
        return () => observer.disconnect();
    }, [media.id, media.updated_at, media.kind, canShow, previewFailed]);

    return (
        <div
            ref={container}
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
