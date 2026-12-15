import '@videojs/react/video/skin.css';

import { recordView, storyboardUrl, streamUrl, thumbnailUrl } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media } from '@/types/vault';
import { Video, VideoPlayer, VideoSkin, usePlayer } from '@videojs/react/video';
import { useEffect, useRef, type CSSProperties } from 'react';

interface VaultPlayerProps {
    media: Media;
    autoPlay?: boolean;
    className?: string;
}

/** Matches the Video.js skin to the app's theme tokens. */
const SKIN_THEME = {
    '--media-accent-color': 'var(--primary)',
    '--media-accent-text-color': 'var(--primary-foreground)',
    '--media-border-radius': 'calc(var(--radius) * 2)',
    '--media-font-family': 'inherit',
    '--media-focus-ring-color': 'var(--ring)',
} as CSSProperties;

/**
 * The Video.js player, streaming the decrypted file from the vault. Range
 * requests let it seek without the browser downloading the whole video.
 */
const VaultPlayer = ({ media, autoPlay, className }: VaultPlayerProps) => (
    <VideoPlayer
        key={media.id}
        title={media.title}
        poster={media.analysis === 'done' ? thumbnailUrl(media) : undefined}
    >
        <VideoSkin
            className={cn('w-full overflow-hidden bg-black', className)}
            style={SKIN_THEME}
            renderThumbnail={<img alt="" loading="lazy" fetchPriority="low" />}
        >
            <Video src={streamUrl(media)} playsInline preload="metadata" autoPlay={autoPlay}>
                <track kind="metadata" label="thumbnails" src={storyboardUrl(media)} default />
            </Video>
        </VideoSkin>
        <WatchReporter media={media} />
    </VideoPlayer>
);

/**
 * Counts the seconds actually played (not seeked over) and reports them when
 * playback ends or the page goes away, so the recommender learns what was watched.
 */
const WatchReporter = ({ media }: { media: Media }) => {
    const currentTime = usePlayer((state) => state.currentTime);
    const duration = usePlayer((state) => state.duration);
    const paused = usePlayer((state) => state.paused);
    const ended = usePlayer((state) => state.ended);

    const watched = useRef(0);
    const last = useRef<number | null>(null);
    const latest = useRef({ duration });
    latest.current = { duration };

    useEffect(() => {
        if (paused || last.current === null) {
            last.current = currentTime;
            return;
        }
        const step = currentTime - last.current;
        // Small forward steps are playback; jumps are seeks...
        if (step > 0 && step < 2) watched.current += step;
        last.current = currentTime;
    }, [currentTime, paused]);

    useEffect(() => {
        const flush = () => {
            if (watched.current < 1) return;
            recordView(media, {
                seconds: watched.current,
                duration: latest.current.duration || media.duration,
                skipped: false,
                surface: 'player',
            });
            watched.current = 0;
        };

        window.addEventListener('pagehide', flush);
        return () => {
            window.removeEventListener('pagehide', flush);
            flush();
        };
    }, [media]);

    useEffect(() => {
        if (!ended || watched.current < 1) return;
        recordView(media, {
            seconds: watched.current,
            duration: duration || media.duration,
            skipped: false,
            surface: 'player',
        });
        watched.current = 0;
    }, [ended, duration, media]);

    return null;
};

export { VaultPlayer };
