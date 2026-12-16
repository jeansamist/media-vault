/** Shapes the Rust handlers send. Keep in sync with `src/models`. */

export type MediaKind = 'video' | 'image' | 'audio' | 'document' | 'file';
export type MediaStatus = 'importing' | 'processing' | 'ready' | 'failed';
export type AnalysisStatus = 'pending' | 'running' | 'done' | 'failed';
export type RunStatus = 'idle' | 'queued' | 'running' | 'done' | 'failed';

export interface Media {
    id: number;
    folder_id: number | null;
    kind: MediaKind;
    status: MediaStatus;
    title: string;
    file_name: string;
    mime: string;
    size: number;
    duration: number | null;
    width: number | null;
    height: number | null;
    tags: string[];
    source_url: string | null;
    analysis: AnalysisStatus;
    progress_bytes: number;
    progress_total: number | null;
    error: string | null;
    trashed_at: string | null;
    /** When the thumbnail was cut; `null` until there is one. Versions its URL. */
    thumbnail_at: string | null;
    /** When the hover preview and storyboard were made; `null` until both exist. Versions their URLs. */
    elements_at: string | null;
    created_at: string;
    updated_at: string;
}

export interface Folder {
    id: number;
    name: string;
    parent_id: number | null;
    site: string | null;
}

export interface Subfolder {
    id: number;
    name: string;
    site: string | null;
    count: number;
    folders: number;
}

export interface TagCount {
    name: string;
    count: number;
}

export interface LibraryFilters {
    folder: number | null;
    kind: MediaKind | null;
    tag: string | null;
    q: string;
}

export interface ProbeFormat {
    id: string;
    kind: string;
    label: string;
    height: number | null;
    fps: number | null;
    ext: string;
    vcodec: string | null;
    acodec: string | null;
    filesize: number | null;
    filesize_estimated: boolean;
    engine: string | null;
}

export interface Probe {
    id: string;
    url: string;
    strategy: string;
    title: string;
    thumbnail: string | null;
    duration: number | null;
    uploader: string | null;
    extractor: string | null;
    tags: string[];
    formats: ProbeFormat[];
}

export interface Source {
    id: number;
    url: string;
    name: string;
    folder_id: number | null;
    active: boolean;
    max_pages: number;
    status: RunStatus;
    last_checked_at: string | null;
    last_found: number;
    last_error: string | null;
    created_at: string;
}

export interface InstagramImport {
    id: number;
    url: string;
    status: RunStatus;
    found: number;
    imported: number;
    folder_id: number | null;
    error: string | null;
    created_at: string;
}

/** A stretch of a video saved to replay on a loop. */
export interface Moment {
    id: number;
    media_id: number;
    start_time: number;
    end_time: number;
    title: string;
    created_at: string;
    updated_at: string;
}
