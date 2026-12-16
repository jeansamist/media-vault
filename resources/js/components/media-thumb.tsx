import { formatDuration } from '@/lib/format';
import { KIND_ICONS, hasElements, hasThumbnail, previewUrl, thumbnailUrl } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { useEffect, useRef, useState } from 'react';

interface MediaThumbProps {
    media: Media;
    className?: string;
    /** Show the length in a corner badge. */
    showDuration?: boolean;
    /** Play the short looping preview on hover. Off where a list is just for picking. */
    preview?: boolean;
    /** The picture people see first: fetched eagerly, ahead of everything else. */
    priority?: boolean;
    /** `contain` shows the whole picture at its own shape inside the frame; `cover` fills it. */
    fit?: 'cover' | 'contain';
    /** Drive the preview from outside, for tiles whose link overlay sits above the thumbnail. */
    hovered?: boolean;
}

/** How long the pointer rests before a hover preview is fetched, so sweeping across a grid fetches nothing. */
const HOVER_INTENT_MS = 150;

/** The `<img>` has already finished (from cache, or before React attached `onLoad`). */
const settled = (image: HTMLImageElement | null) => Boolean(image?.complete && image.naturalWidth);

/**
 * A decrypted thumbnail, once the vault has cut one. Shimmers until it arrives,
 * then fades in; falls back to the kind's icon when there is none (documents,
 * or analysis pending).
 */
const MediaThumb = ({
    media,
    className,
    showDuration = true,
    preview = true,
    priority = false,
    fit = 'cover',
    hovered,
}: MediaThumbProps) => {
    const fitClass = fit === 'contain' ? 'object-contain' : 'object-cover';
    const src = hasThumbnail(media) ? thumbnailUrl(media) : null;
    const [failed, setFailed] = useState<string | null>(null);
    const [loaded, setLoaded] = useState<string | null>(null);
    const [previewing, setPreviewing] = useState(false);
    const [previewReady, setPreviewReady] = useState(false);
    const [previewFailed, setPreviewFailed] = useState(false);
    const [previewAsImage, setPreviewAsImage] = useState(false);
    const intent = useRef<number | null>(null);
    const Icon = KIND_ICONS[media.kind];
    const length = showDuration ? formatDuration(media.duration) : null;
    const showImage = src !== null && failed !== src;
    const canPreview = preview && showImage && hasElements(media) && !previewFailed;

    useEffect(
        () => () => {
            if (intent.current !== null) window.clearTimeout(intent.current);
        },
        [],
    );

    useEffect(() => {
        if (hovered === undefined) return;
        if (hovered) startPreview();
        else stopPreview();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hovered, canPreview]);

    const startPreview = () => {
        if (!canPreview || intent.current !== null) return;
        intent.current = window.setTimeout(() => {
            intent.current = null;
            setPreviewing(true);
        }, HOVER_INTENT_MS);
    };

    const stopPreview = () => {
        if (intent.current !== null) window.clearTimeout(intent.current);
        intent.current = null;
        setPreviewing(false);
        setPreviewReady(false);
    };

    return (
        <div
            className={cn('relative overflow-hidden', fit === 'contain' ? 'bg-black' : 'bg-muted', className)}
            onPointerEnter={startPreview}
            onPointerLeave={stopPreview}
            onFocus={startPreview}
            onBlur={stopPreview}
        >
            {showImage ? (
                <>
                    {loaded !== src ? (
                        <div aria-hidden className="absolute inset-0 animate-pulse bg-muted-foreground/10" />
                    ) : null}
                    <img
                        key={src}
                        ref={(image) => {
                            if (settled(image)) setLoaded(src);
                        }}
                        src={src}
                        alt=""
                        loading={priority ? 'eager' : 'lazy'}
                        fetchPriority={priority ? 'high' : 'auto'}
                        decoding="async"
                        onLoad={() => setLoaded(src)}
                        onError={() => setFailed(src)}
                        className={cn(
                            'size-full transition-opacity duration-300 motion-reduce:transition-none',
                            fitClass,
                            loaded === src ? 'opacity-100' : 'opacity-0',
                        )}
                    />
                </>
            ) : (
                <div className="flex size-full items-center justify-center text-muted-foreground">
                    <Icon className="size-7" />
                </div>
            )}
            {canPreview && previewing ? (
                previewAsImage ? (
                    // Media analyzed before previews became videos has an animated WebP.
                    <img
                        src={previewUrl(media)}
                        alt=""
                        aria-hidden="true"
                        decoding="async"
                        onLoad={() => setPreviewReady(true)}
                        onError={() => setPreviewFailed(true)}
                        className={cn(
                            cn('absolute inset-0 size-full transition-opacity duration-200', fitClass),
                            previewReady ? 'opacity-100' : 'opacity-0',
                        )}
                    />
                ) : (
                    <video
                        src={previewUrl(media)}
                        aria-hidden="true"
                        muted
                        loop
                        autoPlay
                        playsInline
                        disablePictureInPicture
                        preload="auto"
                        onPlaying={() => setPreviewReady(true)}
                        onError={() => setPreviewAsImage(true)}
                        className={cn(
                            cn(
                                'pointer-events-none absolute inset-0 size-full transition-opacity duration-200',
                                fitClass,
                            ),
                            previewReady ? 'opacity-100' : 'opacity-0',
                        )}
                    />
                )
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
