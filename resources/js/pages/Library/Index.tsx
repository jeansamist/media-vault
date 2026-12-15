import { AppShell, LinkButton, useShell } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { JustifiedGallery, MediaBento, bentoPicks, type GallerySize } from '@/components/blocks/gallery/media-bento';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { LiveBadge, PageHeader, type Crumb, type PageTab } from '@/components/blocks/page-header/page-header';
import { StatCard } from '@/components/blocks/statistics/stat-card';
import { DeleteFolderDialog, FolderDialog } from '@/components/folder-dialogs';
import { MediaCard } from '@/components/media-card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { useLiveReload } from '@/hooks/use-live-reload';
import { formatBytes } from '@/lib/format';
import { getJson } from '@/lib/json';
import { KIND_LABELS, isChanging, isPending } from '@/lib/media';
import { relativeTime } from '@/lib/time';
import { cn } from '@/lib/utils';
import type { Folder, LibraryFilters, Media, MediaKind, Subfolder, TagCount } from '@/types/vault';
import { Link, router } from '@inertiajs/react';
import {
    ArrowDownUpIcon,
    CheckCheckIcon,
    FolderIcon,
    GalleryHorizontalEndIcon,
    LayoutGridIcon,
    FolderPlusIcon,
    FoldersIcon,
    GlobeIcon,
    HardDriveIcon,
    HashIcon,
    InboxIcon,
    LayersIcon,
    Link2Icon,
    MoreHorizontalIcon,
    PencilIcon,
    RadarIcon,
    SearchXIcon,
    Trash2Icon,
    XIcon,
} from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface Props {
    media: Media[];
    has_more: boolean;
    folder: Folder | null;
    trail: Folder[];
    subfolders: Subfolder[];
    folders: Folder[];
    tags: TagCount[];
    filters: LibraryFilters;
    total: number;
    used: number;
}

const KINDS: MediaKind[] = ['video', 'image', 'audio', 'document', 'file'];
const PAGE_SIZE = 60;
const WEEK = 7 * 24 * 60 * 60 * 1000;
/** How far below the screen the next page starts loading. */
const SENTINEL_MARGIN = 700;
/** What a kind, tag or search change inside the same folder can change. */
const FILTER_PROPS = ['media', 'has_more', 'filters', 'subfolders'];
const GRID = 'grid grid-cols-1 gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';

// recharts is heavy and only the home page draws charts: load it on its own.
const AddedChart = lazy(() =>
    import('@/components/blocks/charts/library-charts').then((module) => ({ default: module.AddedChart })),
);
const StorageDonut = lazy(() =>
    import('@/components/blocks/charts/library-charts').then((module) => ({ default: module.StorageDonut })),
);

type FolderView = 'gallery' | 'cards';
type SortOrder = 'newest' | 'oldest' | 'name' | 'size' | 'length';

const SORTS: { value: SortOrder; label: string }[] = [
    { value: 'newest', label: 'Newest first' },
    { value: 'oldest', label: 'Oldest first' },
    { value: 'name', label: 'Name' },
    { value: 'size', label: 'Largest first' },
    { value: 'length', label: 'Longest first' },
];

const sortMedia = (items: Media[], order: SortOrder) => {
    if (order === 'newest') return items;
    const sorted = [...items];
    switch (order) {
        case 'oldest':
            return sorted.reverse();
        case 'name':
            return sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
        case 'size':
            return sorted.sort((a, b) => b.size - a.size);
        case 'length':
            return sorted.sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0));
    }
};

/** A display choice remembered in this browser. */
function usePreference<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
    const [value, setValue] = useState<T>(() => {
        if (typeof window === 'undefined') return fallback;
        const stored = window.localStorage.getItem(key) as T | null;
        return stored && allowed.includes(stored) ? stored : fallback;
    });
    const update = useCallback(
        (next: T) => {
            setValue(next);
            window.localStorage.setItem(key, next);
        },
        [key],
    );
    return [value, update] as const;
}

export default function Index({
    media: initialMedia,
    has_more: initialHasMore,
    folder,
    trail,
    subfolders,
    folders,
    tags,
    filters,
    total,
    used,
}: Props) {
    const [media, setMedia] = useState(initialMedia);
    const [hasMore, setHasMore] = useState(initialHasMore);
    const [loadingMore, setLoadingMore] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const sentinel = useRef<HTMLDivElement>(null);
    const loadingRef = useRef(false);
    const requestId = useRef(0);
    const initialPage = useRef({ media: initialMedia, hasMore: initialHasMore });
    initialPage.current = { media: initialMedia, hasMore: initialHasMore };
    const { openImport } = useShell();
    const [creating, setCreating] = useState(false);
    const [editing, setEditing] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [selected, setSelected] = useState<Set<number>>(() => new Set());
    const selectionAnchor = useRef<number | null>(null);
    const [view, setView] = usePreference<FolderView>('vault.folder-view', 'gallery', ['gallery', 'cards']);
    const [size, setSize] = usePreference<GallerySize>('vault.gallery-size', 'medium', ['small', 'medium', 'large']);
    const [sort, setSort] = usePreference<SortOrder>(
        'vault.folder-sort',
        'newest',
        SORTS.map((option) => option.value),
    );

    // The observer, keyboard handler and callbacks read these instead of closing
    // over state, so they're created once instead of on every page of results.
    const latest = useRef({ media, hasMore, filters, selected });
    latest.current = { media, hasMore, filters, selected };

    const searching = Boolean(filters.kind || filters.tag || filters.q);
    const home = !folder && !searching;
    const changing = media.some(isChanging);
    const complete = !hasMore;

    // Outside search, imports and uploads still on their way get their own strip at the top.
    const inProgress = useMemo(
        () => (searching ? [] : media.filter((item) => isPending(item) || item.status === 'failed')),
        [media, searching],
    );
    // On the home page the gallery already shows the latest pictures, so the grid skips them.
    const grid = useMemo(() => {
        const rest = inProgress.length ? media.filter((item) => !inProgress.includes(item)) : media;
        if (!home) return rest;
        const featured = new Set(bentoPicks(rest).map((item) => item.id));
        return rest.filter((item) => !featured.has(item.id));
    }, [media, inProgress, home]);

    useEffect(() => {
        setMedia((current) => {
            const incoming = new Map(initialMedia.map((item) => [item.id, item]));
            return [...initialMedia, ...current.filter((item) => !incoming.has(item.id))];
        });
        setHasMore(initialHasMore);
    }, [initialMedia, initialHasMore]);

    useEffect(() => {
        setSelected(new Set());
        selectionAnchor.current = null;
        requestId.current++;
        loadingRef.current = false;
        setLoadingMore(false);
        setMedia(initialPage.current.media);
        setHasMore(initialPage.current.hasMore);
    }, [filters.folder, filters.kind, filters.tag, filters.q]);

    const loadMore = useCallback(async () => {
        const { media: current, hasMore: more, filters: active } = latest.current;
        if (!more || loadingRef.current || !current.length) return;
        loadingRef.current = true;
        const request = ++requestId.current;
        setLoadingMore(true);
        setLoadError(null);
        const params = new URLSearchParams({ cursor: String(current[current.length - 1]!.id) });
        if (active.folder) params.set('folder', String(active.folder));
        if (active.kind) params.set('kind', active.kind);
        if (active.tag) params.set('tag', active.tag);
        if (active.q) params.set('q', active.q);
        try {
            const page = await getJson<{ media: Media[]; has_more: boolean }>(`/library/more?${params}`);
            if (request !== requestId.current) return;
            setMedia((items) => {
                const ids = new Set(items.map((item) => item.id));
                return [...items, ...page.media.filter((item) => !ids.has(item.id))];
            });
            setHasMore(page.has_more);
        } catch (error) {
            if (request !== requestId.current) return;
            setLoadError(error instanceof Error ? error.message : 'Could not load more items.');
        } finally {
            if (request === requestId.current) {
                loadingRef.current = false;
                setLoadingMore(false);
            }
        }
    }, []);

    const showSentinel = media.length > 0;

    useEffect(() => {
        const element = sentinel.current;
        if (!element) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry?.isIntersecting) void loadMore();
            },
            { rootMargin: `${SENTINEL_MARGIN}px 0px` },
        );
        observer.observe(element);
        return () => observer.disconnect();
    }, [showSentinel, loadMore]);

    // The observer only fires when the sentinel crosses the edge. If a page of
    // results didn't push it out of view (a tall screen), fetch the next one.
    useEffect(() => {
        const element = sentinel.current;
        if (!element || !hasMore || loadingMore || loadError) return;
        if (element.getBoundingClientRect().top < window.innerHeight + SENTINEL_MARGIN) void loadMore();
    }, [media.length, hasMore, loadingMore, loadError, loadMore]);

    const toggleSelection = useCallback((id: number, range: boolean) => {
        const items = latest.current.media;
        setSelected((current) => {
            const next = new Set(current);
            if (range && selectionAnchor.current !== null) {
                const from = items.findIndex((item) => item.id === selectionAnchor.current);
                const to = items.findIndex((item) => item.id === id);
                if (from >= 0 && to >= 0) {
                    items.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((item) => next.add(item.id));
                    return next;
                }
            }
            if (next.has(id)) next.delete(id);
            else next.add(id);
            selectionAnchor.current = id;
            return next;
        });
    }, []);

    const trashSelected = useCallback(() => {
        const ids = [...latest.current.selected];
        if (!ids.length) return;
        router.post('/trash/bulk', { ids }, { preserveScroll: true, onSuccess: () => setSelected(new Set()) });
    }, []);

    const trashOne = useCallback((id: number) => {
        router.post('/trash/bulk', { ids: [id] }, { preserveScroll: true });
    }, []);

    useEffect(() => {
        const keyboard = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
            const { media: items, selected: chosen } = latest.current;
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
                event.preventDefault();
                setSelected(new Set(items.map((item) => item.id)));
                selectionAnchor.current = items[0]?.id ?? null;
            } else if (event.key === 'Escape') {
                setSelected((current) => (current.size ? new Set() : current));
                selectionAnchor.current = null;
            } else if ((event.key === 'Delete' || event.key === 'Backspace') && chosen.size) {
                event.preventDefault();
                trashSelected();
            } else if (event.shiftKey && ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(event.key)) {
                const active = document.activeElement?.closest<HTMLElement>('[data-select-media]');
                const current = Number(active?.dataset.selectMedia);
                const index = items.findIndex((item) => item.id === current);
                if (index < 0) return;
                event.preventDefault();
                const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
                const next = items[Math.max(0, Math.min(items.length - 1, index + step))];
                if (next) {
                    toggleSelection(next.id, true);
                    document.querySelector<HTMLElement>(`[data-select-media="${next.id}"]`)?.focus();
                }
            }
        };
        window.addEventListener('keydown', keyboard);
        return () => window.removeEventListener('keydown', keyboard);
    }, [toggleSelection, trashSelected]);

    useLiveReload('/events/library', ['media', 'subfolders', 'tags', 'total', 'used', 'has_more'], changing);

    /** Changes one filter, keeping the others and the open folder. */
    const filter = (change: Partial<LibraryFilters>) => {
        const next = { ...filters, ...change };
        const query: Record<string, string> = {};
        if (next.folder) query.folder = String(next.folder);
        if (next.kind) query.kind = next.kind;
        if (next.tag) query.tag = next.tag;
        if (next.q) query.q = next.q;
        router.get('/', query, {
            preserveState: true,
            preserveScroll: true,
            // Same folder: the folder, its trail, every folder and the totals stay as they are.
            only: next.folder === filters.folder ? FILTER_PROPS : undefined,
        });
    };

    // Folders, tags and searches all list items the same way; only home has its own layout.
    const browsing = !home;
    const shown = useMemo(() => (browsing ? sortMedia(grid, sort) : grid), [browsing, grid, sort]);

    const title = folder?.name ?? (filters.q ? `“${filters.q}”` : 'Library');
    const crumbs: Crumb[] = [
        { label: 'Library', href: '/' },
        ...trail.map((item) => ({ label: item.name, href: `/?folder=${item.id}` })),
        ...(searching && !folder ? [{ label: 'Search' }] : []),
    ];

    // Counts per kind are only honest when the list isn't already cut down to one kind, or truncated.
    const tabs: PageTab[] = [
        { value: 'all', label: 'All', count: !filters.kind && complete ? media.length : null },
        ...KINDS.map((kind) => ({
            value: kind,
            label: KIND_LABELS[kind],
            count:
                filters.kind === kind
                    ? complete
                        ? media.length
                        : null
                    : !filters.kind && complete
                      ? media.filter((item) => item.kind === kind).length
                      : null,
        })),
    ];

    const lastAdded = !searching ? relativeTime(media[0]?.created_at) : null;
    const description = folder
        ? folder.site
            ? `Everything collected from ${folder.site} lands here.`
            : `${media.length}${complete ? '' : '+'} ${media.length === 1 ? 'item' : 'items'}${
                  subfolders.length ? ` and ${subfolders.length} ${subfolders.length === 1 ? 'folder' : 'folders'}` : ''
              }`
        : searching
          ? `${media.length}${complete ? '' : '+'} ${media.length === 1 ? 'match' : 'matches'} across your vault`
          : 'Your photos, videos and files, encrypted on this computer.';

    return (
        <AppShell
            title={folder?.name ?? (filters.q ? `Search: ${filters.q}` : 'Library')}
            folders={folders}
            currentFolder={folder?.id ?? null}
            storage={{ items: total, bytes: used }}
        >
            <PageHeader
                crumbs={folder || searching ? crumbs : undefined}
                title={title}
                icon={folder?.site ? GlobeIcon : undefined}
                badge={
                    changing ? (
                        <LiveBadge />
                    ) : folder?.site ? (
                        <Badge variant="outline" className="font-normal">
                            Website
                        </Badge>
                    ) : null
                }
                description={description}
                meta={lastAdded ? `Last added ${lastAdded}` : null}
                actions={
                    <>
                        {openImport ? (
                            <Button variant="outline" size="sm" onClick={openImport}>
                                <Link2Icon data-icon="inline-start" /> Import a link
                            </Button>
                        ) : null}
                        <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
                            <FolderPlusIcon data-icon="inline-start" /> New folder
                        </Button>
                        {folder ? (
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={<Button variant="ghost" size="icon-sm" aria-label="Folder options" />}
                                >
                                    <MoreHorizontalIcon />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => setEditing(true)}>
                                        <PencilIcon /> Rename or move
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                                        <Trash2Icon /> Remove folder
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        ) : null}
                    </>
                }
                tabs={total ? tabs : undefined}
                tab={filters.kind ?? 'all'}
                onTabChange={(value) => filter({ kind: value === 'all' ? null : (value as MediaKind) })}
            />

            {inProgress.length ? (
                <section className="flex flex-col gap-3" aria-labelledby="progress-heading">
                    <h2
                        id="progress-heading"
                        className="flex items-center gap-2 text-sm font-medium text-muted-foreground"
                    >
                        <Spinner className="size-3.5" /> In progress
                        <span className="tabular-nums">{inProgress.length}</span>
                    </h2>
                    <div className={GRID}>
                        {inProgress.map((item) => (
                            <MediaCard
                                key={item.id}
                                media={item}
                                selected={selected.has(item.id)}
                                onToggle={toggleSelection}
                                onTrash={trashOne}
                            />
                        ))}
                    </div>
                </section>
            ) : null}

            {home && total ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <StatCard
                        label="Items"
                        value={total}
                        icon={LayersIcon}
                        badge={addedThisWeek(media, complete)}
                        hint="Photos, videos and files"
                        action={
                            <LinkButton href="/feed" variant="outline" size="xs">
                                Open feed
                            </LinkButton>
                        }
                    />
                    <StatCard
                        label="Storage used"
                        value={formatBytes(used)}
                        icon={HardDriveIcon}
                        hint={`About ${formatBytes(used / total)} per item`}
                        action={
                            <LinkButton href="/settings" variant="outline" size="xs">
                                Details
                            </LinkButton>
                        }
                    />
                    <StatCard
                        label="Folders"
                        value={folders.length}
                        icon={FoldersIcon}
                        badge={siteFolders(folders)}
                        hint={folders.length ? `${subfolders.length} at the top level` : 'None yet'}
                        action={
                            <Button variant="outline" size="xs" onClick={() => setCreating(true)}>
                                New folder
                            </Button>
                        }
                    />
                    <StatCard
                        label="Tags"
                        value={tags.length >= 30 ? '30+' : tags.length}
                        icon={HashIcon}
                        hint={tags[0] ? `Most used: #${tags[0].name}` : 'Tags appear as items are analyzed'}
                    />
                </div>
            ) : null}

            {home ? (
                <MediaBento
                    media={inProgress.length ? media.filter((item) => !inProgress.includes(item)) : media}
                    selected={selected}
                    onToggle={toggleSelection}
                    onTrash={trashOne}
                />
            ) : null}

            {home && media.length ? (
                <div className="grid grid-cols-12 gap-4">
                    <Suspense fallback={<Skeleton className="col-span-12 h-80 rounded-2xl lg:col-span-6" />}>
                        <AddedChart
                            media={media}
                            note={complete ? undefined : `from your latest ${media.length}`}
                            className="col-span-12 lg:col-span-6"
                        />
                    </Suspense>
                    <Suspense
                        fallback={<Skeleton className="col-span-12 h-80 rounded-2xl sm:col-span-6 lg:col-span-3" />}
                    >
                        <StorageDonut
                            media={media}
                            note={complete ? undefined : `Your latest ${media.length} items`}
                            className="col-span-12 sm:col-span-6 lg:col-span-3"
                        />
                    </Suspense>
                    <TopTags
                        tags={tags}
                        onPick={(tag) => filter({ tag })}
                        className="col-span-12 sm:col-span-6 lg:col-span-3"
                    />
                </div>
            ) : null}

            {subfolders.length ? (
                <section className="flex flex-col gap-3" aria-labelledby="folders-heading">
                    <h2 id="folders-heading" className="text-sm font-medium text-muted-foreground">
                        Folders
                    </h2>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                        {subfolders.map((subfolder) => (
                            <FolderTile key={subfolder.id} folder={subfolder} />
                        ))}
                    </div>
                </section>
            ) : null}

            <section className="flex flex-col gap-4" aria-labelledby="media-heading">
                {grid.length || searching ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 id="media-heading" className="text-sm font-medium text-muted-foreground">
                            {searching ? 'Results' : home ? 'Recently added' : 'In this folder'}
                        </h2>
                        {searching ? (
                            <Button variant="ghost" size="xs" onClick={() => filter({ kind: null, tag: null, q: '' })}>
                                <XIcon data-icon="inline-start" /> Clear search
                            </Button>
                        ) : null}
                        {browsing && grid.length ? (
                            <FolderToolbar
                                view={view}
                                onView={setView}
                                size={size}
                                onSize={setSize}
                                sort={sort}
                                onSort={setSort}
                                allSelected={selected.size > 0 && selected.size === grid.length}
                                onSelectAll={() =>
                                    setSelected((current) =>
                                        current.size === grid.length ? new Set() : new Set(grid.map((item) => item.id)),
                                    )
                                }
                            />
                        ) : null}
                    </div>
                ) : null}

                {!home && (tags.length || filters.tag) ? (
                    <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1 [mask-image:linear-gradient(to_right,black_92%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
                        {filters.tag && !tags.some((tag) => tag.name === filters.tag) ? (
                            <TagChip name={filters.tag} active onClick={() => filter({ tag: null })} />
                        ) : null}
                        {tags.map((tag) => (
                            <TagChip
                                key={tag.name}
                                name={tag.name}
                                count={tag.count}
                                active={filters.tag === tag.name}
                                onClick={() => filter({ tag: filters.tag === tag.name ? null : tag.name })}
                            />
                        ))}
                    </div>
                ) : null}

                {grid.length && (home || (browsing && view === 'gallery')) ? (
                    <JustifiedGallery
                        media={home ? grid : shown}
                        size={home ? 'medium' : size}
                        selected={selected}
                        onToggle={toggleSelection}
                        onTrash={trashOne}
                    />
                ) : grid.length ? (
                    <div className={GRID}>
                        {shown.map((item) => (
                            <MediaCard
                                key={item.id}
                                media={item}
                                selected={selected.has(item.id)}
                                onToggle={toggleSelection}
                                onTrash={trashOne}
                            />
                        ))}
                    </div>
                ) : !inProgress.length && !hasMore ? (
                    <EmptyLibrary searching={searching} inFolder={Boolean(folder)} hasFolders={subfolders.length > 0} />
                ) : null}
                {showSentinel ? (
                    <div ref={sentinel} className="flex min-h-12 items-center justify-center" aria-live="polite">
                        {loadingMore ? <Spinner className="size-5 text-muted-foreground" /> : null}
                        {loadError ? (
                            <Button variant="outline" size="sm" onClick={() => void loadMore()}>
                                Retry loading
                            </Button>
                        ) : null}
                        {!hasMore && media.length > PAGE_SIZE ? (
                            <p className="text-xs text-muted-foreground">You’re all caught up.</p>
                        ) : null}
                    </div>
                ) : null}
            </section>

            {selected.size ? (
                <div className="fixed inset-x-4 bottom-4 z-30 mx-auto flex max-w-xl items-center gap-3 rounded-2xl border bg-card p-3 shadow-2xl">
                    <span className="min-w-0 flex-1 text-sm font-medium">{selected.size} selected</span>
                    <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                        Clear
                    </Button>
                    <Button size="sm" variant="destructive" onClick={trashSelected}>
                        <Trash2Icon data-icon="inline-start" /> Move to trash
                    </Button>
                </div>
            ) : null}

            <FolderDialog open={creating} onOpenChange={setCreating} folders={folders} parent={folder?.id ?? null} />
            {folder ? (
                <>
                    <FolderDialog open={editing} onOpenChange={setEditing} folders={folders} folder={folder} />
                    <DeleteFolderDialog folder={folder} open={removing} onOpenChange={setRemoving} />
                </>
            ) : null}
        </AppShell>
    );
}

Index.layout = AppLayout;

/** "+4 this week"; "+300+" when the newest page is all from this week, so more may hide behind it. */
const addedThisWeek = (media: Media[], complete: boolean) => {
    const since = Date.now() - WEEK;
    const count = media.filter((item) => new Date(item.created_at).getTime() >= since).length;
    if (!count) return null;
    return `+${count}${!complete && count === media.length ? '+' : ''} this week`;
};

const siteFolders = (folders: Folder[]) => {
    const count = folders.filter((folder) => folder.site).length;
    return count ? `${count} from sites` : null;
};

/** dashboard-shell-01's list widget: the most used tags, each a shortcut to filter by it. */
const TopTags = ({
    tags,
    onPick,
    className,
}: {
    tags: TagCount[];
    onPick: (tag: string) => void;
    className?: string;
}) => {
    const top = tags.slice(0, 6);
    const most = top[0]?.count ?? 1;

    return (
        <Card className={cn('rounded-2xl', className)}>
            <CardHeader>
                <CardTitle>Top tags</CardTitle>
                <CardDescription>Tap one to filter</CardDescription>
            </CardHeader>
            <CardContent>
                {top.length ? (
                    <ul className="flex flex-col gap-1">
                        {top.map((tag) => (
                            <li key={tag.name}>
                                <button
                                    type="button"
                                    onClick={() => onPick(tag.name)}
                                    className="flex w-full flex-col gap-1.5 rounded-xl px-2 py-1.5 text-left outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                >
                                    <span className="flex items-center justify-between gap-2 text-sm">
                                        <span className="truncate">#{tag.name}</span>
                                        <span className="text-xs text-muted-foreground tabular-nums">{tag.count}</span>
                                    </span>
                                    <span className="h-1 w-full overflow-hidden rounded-full bg-muted">
                                        <span
                                            className="block h-full rounded-full bg-primary/70"
                                            style={{ width: `${(tag.count / most) * 100}%` }}
                                        />
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        No tags yet. They come from the pages things were found on, and from analysis.
                    </p>
                )}
            </CardContent>
        </Card>
    );
};

const TagChip = ({
    name,
    count,
    active,
    onClick,
}: {
    name: string;
    count?: number;
    active: boolean;
    onClick: () => void;
}) => (
    <Badge
        variant={active ? 'default' : 'outline'}
        render={<button type="button" onClick={onClick} aria-pressed={active} />}
        className="h-7 cursor-pointer px-2.5 font-normal"
    >
        #{name}
        {count ? <span className="opacity-60 tabular-nums">{count}</span> : null}
    </Badge>
);

const FolderTile = ({ folder }: { folder: Subfolder }) => {
    const Icon = folder.site ? GlobeIcon : FolderIcon;
    const parts = [
        `${folder.count} ${folder.count === 1 ? 'item' : 'items'}`,
        folder.folders ? `${folder.folders} ${folder.folders === 1 ? 'folder' : 'folders'}` : null,
    ].filter(Boolean);

    return (
        <Link
            href={`/?folder=${folder.id}`}
            prefetch
            className="group flex items-center gap-3 rounded-2xl border bg-card p-3 transition-colors outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <Icon className="size-5" />
            </span>
            <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{folder.name}</span>
                <span className="truncate text-xs text-muted-foreground">{parts.join(' · ')}</span>
            </span>
        </Link>
    );
};

const EmptyLibrary = ({
    searching,
    inFolder,
    hasFolders,
}: {
    searching: boolean;
    inFolder: boolean;
    hasFolders: boolean;
}) => {
    const { openImport } = useShell();
    if (hasFolders && !searching) return null;

    return (
        <Empty className="rounded-2xl border border-dashed py-12">
            <EmptyHeader>
                <EmptyMedia variant="icon">{searching ? <SearchXIcon /> : <InboxIcon />}</EmptyMedia>
                <EmptyTitle>
                    {searching ? 'Nothing matches' : inFolder ? 'This folder is empty' : 'Your vault is empty'}
                </EmptyTitle>
                <EmptyDescription>
                    {searching
                        ? 'Try another word, tag or kind.'
                        : 'Use Upload at the top to add photos, videos and files. They’re encrypted the moment they arrive.'}
                </EmptyDescription>
            </EmptyHeader>
            {!searching ? (
                <EmptyContent className="flex-row flex-wrap justify-center">
                    {openImport ? (
                        <Button variant="outline" size="sm" onClick={openImport}>
                            <Link2Icon data-icon="inline-start" /> Import a link
                        </Button>
                    ) : null}
                    {!inFolder ? (
                        <LinkButton href="/sources" variant="outline" size="sm">
                            <RadarIcon data-icon="inline-start" /> Watch a site
                        </LinkButton>
                    ) : null}
                </EmptyContent>
            ) : null}
        </Empty>
    );
};

/** Folder display controls: gallery or cards, tile size, order, and select all. */
const FolderToolbar = ({
    view,
    onView,
    size,
    onSize,
    sort,
    onSort,
    allSelected,
    onSelectAll,
}: {
    view: FolderView;
    onView: (view: FolderView) => void;
    size: GallerySize;
    onSize: (size: GallerySize) => void;
    sort: SortOrder;
    onSort: (sort: SortOrder) => void;
    allSelected: boolean;
    onSelectAll: () => void;
}) => (
    <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="xs" onClick={onSelectAll}>
            <CheckCheckIcon data-icon="inline-start" /> {allSelected ? 'Deselect all' : 'Select all'}
        </Button>
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="xs" />}>
                <ArrowDownUpIcon data-icon="inline-start" />
                {SORTS.find((option) => option.value === sort)?.label}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={sort} onValueChange={(value) => onSort(value as SortOrder)}>
                    {SORTS.map((option) => (
                        <DropdownMenuRadioItem key={option.value} value={option.value}>
                            {option.label}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
        {view === 'gallery' ? (
            <ToggleGroup
                variant="outline"
                size="sm"
                value={[size]}
                onValueChange={(value) => value[0] && onSize(value[0] as GallerySize)}
                aria-label="Tile size"
            >
                <ToggleGroupItem value="small" aria-label="Small tiles">
                    S
                </ToggleGroupItem>
                <ToggleGroupItem value="medium" aria-label="Medium tiles">
                    M
                </ToggleGroupItem>
                <ToggleGroupItem value="large" aria-label="Large tiles">
                    L
                </ToggleGroupItem>
            </ToggleGroup>
        ) : null}
        <ToggleGroup
            variant="outline"
            size="sm"
            value={[view]}
            onValueChange={(value) => value[0] && onView(value[0] as FolderView)}
            aria-label="View"
        >
            <ToggleGroupItem value="gallery" aria-label="Gallery">
                <GalleryHorizontalEndIcon />
            </ToggleGroupItem>
            <ToggleGroupItem value="cards" aria-label="Cards">
                <LayoutGridIcon />
            </ToggleGroupItem>
        </ToggleGroup>
    </div>
);
