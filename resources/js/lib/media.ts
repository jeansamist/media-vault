import { postQuietly } from '@/lib/json';
import type { Media, MediaKind } from '@/types/vault';
import { FileIcon, FileTextIcon, FilmIcon, ImageIcon, MusicIcon, type LucideIcon } from 'lucide-react';

export const KIND_ICONS: Record<MediaKind, LucideIcon> = {
    video: FilmIcon,
    image: ImageIcon,
    audio: MusicIcon,
    document: FileTextIcon,
    file: FileIcon,
};

export const KIND_LABELS: Record<MediaKind, string> = {
    video: 'Videos',
    image: 'Photos',
    audio: 'Audio',
    document: 'Documents',
    file: 'Files',
};

export const streamUrl = (media: Pick<Media, 'id'>) => `/media/${media.id}/stream`;
export const thumbnailUrl = (media: Pick<Media, 'id' | 'thumbnail_at'>) =>
    `/media/${media.id}/thumbnail?v=${encodeURIComponent(media.thumbnail_at ?? '')}`;
export const previewUrl = (media: Pick<Media, 'id' | 'elements_at'>) =>
    `/media/${media.id}/preview?v=${encodeURIComponent(media.elements_at ?? '')}`;
export const storyboardUrl = (media: Pick<Media, 'id' | 'elements_at'>) =>
    `/media/${media.id}/storyboard.vtt?v=${encodeURIComponent(media.elements_at ?? '')}`;
export const fileUrl = (media: Pick<Media, 'id'>) => `/media/${media.id}/file`;

/** A thumbnail exists, so asking for one won't 404. */
export const hasThumbnail = (media: Pick<Media, 'thumbnail_at'>) => Boolean(media.thumbnail_at);

/** The hover preview and storyboard exist. */
export const hasElements = (media: Pick<Media, 'kind' | 'elements_at'>) =>
    media.kind === 'video' && Boolean(media.elements_at);

/** Still being imported or encrypted: not playable yet. */
export const isPending = (media: Media) => media.status === 'importing' || media.status === 'processing';

/** Anything that will change without the owner doing something. */
export const isChanging = (media: Media) =>
    isPending(media) || (media.status === 'ready' && (media.analysis === 'pending' || media.analysis === 'running'));

/** Tells the recommender how long something was looked at. */
export const recordView = (
    media: Pick<Media, 'id'>,
    view: { seconds: number; duration: number | null; skipped: boolean; surface: 'player' | 'feed' },
) => {
    if (view.seconds <= 0 && !view.skipped) return;
    postQuietly(`/media/${media.id}/views`, {
        ...view,
        seconds: Math.round(view.seconds * 10) / 10,
        duration: view.duration && Number.isFinite(view.duration) ? view.duration : null,
    });
};

/** The page a crawled or imported item came from, shortened for display. */
export const hostOf = (url: string | null) => {
    if (!url) return null;
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch {
        return null;
    }
};
