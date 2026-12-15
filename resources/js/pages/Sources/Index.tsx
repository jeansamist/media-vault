import { AppShell } from '@/components/app-shell';
import { LiveBadge, PageHeader } from '@/components/blocks/page-header/page-header';
import { StatCard } from '@/components/blocks/statistics/stat-card';
import { InstagramForm } from '@/components/forms/instagram.form';
import { SourceChangesForm } from '@/components/forms/source-changes.form';
import { SourceForm } from '@/components/forms/source.form';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Spinner } from '@/components/ui/spinner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { hostOf } from '@/lib/media';
import { relativeTime } from '@/lib/time';
import type { Folder, InstagramImport, RunStatus, Source } from '@/types/vault';
import { Link, router, usePage, usePoll } from '@inertiajs/react';
import {
    CameraIcon,
    CheckIcon,
    CircleAlertIcon,
    FolderIcon,
    GlobeIcon,
    InfoIcon,
    MoreHorizontalIcon,
    PauseIcon,
    PencilIcon,
    PlusIcon,
    RadarIcon,
    RefreshCwIcon,
    SparklesIcon,
    Trash2Icon,
} from 'lucide-react';
import { useEffect, useState } from 'react';

interface Props {
    sources: Source[];
    instagram: InstagramImport[];
    folders: Folder[];
}

const busy = (status: RunStatus) => status === 'queued' || status === 'running';

type Tab = 'sites' | 'instagram';

export default function Index({ sources, instagram, folders }: Props) {
    const { url } = usePage();
    const tab: Tab = new URLSearchParams(url.split('?')[1] ?? '').get('tab') === 'instagram' ? 'instagram' : 'sites';
    const [adding, setAdding] = useState(false);

    const working = sources.some((source) => busy(source.status)) || instagram.some((run) => busy(run.status));
    const { start, stop } = usePoll(3000, { only: ['sources', 'instagram'] }, { autoStart: false });
    useEffect(() => {
        if (working) start();
        else stop();
    }, [working, start, stop]);

    const showTab = (next: Tab, only = ['sources']) =>
        router.get('/sources', next === 'instagram' ? { tab: next } : {}, {
            replace: true,
            preserveState: true,
            preserveScroll: true,
            only,
        });

    const folderName = (id: number | null) => folders.find((folder) => folder.id === id)?.name ?? null;
    const active = sources.filter((source) => source.active).length;
    const failing = sources.filter((source) => source.active && source.status === 'failed').length;
    const lastCheck = sources
        .map((source) => source.last_checked_at)
        .filter((value): value is string => Boolean(value))
        .sort()
        .at(-1);
    const foundLastTime = sources.reduce((sum, source) => sum + (source.last_checked_at ? source.last_found : 0), 0);
    const imported = instagram.reduce((sum, run) => sum + run.imported, 0);

    return (
        <AppShell title={tab === 'instagram' ? 'Instagram' : 'Watched sites'} folders={folders}>
            <PageHeader
                crumbs={[{ label: 'Collect' }, { label: tab === 'instagram' ? 'Instagram' : 'Watched sites' }]}
                title="Sources"
                badge={working ? <LiveBadge>Working</LiveBadge> : null}
                description="Let the vault collect for you. Watch a site for new posts, or bring in photos and reels from Instagram."
                meta={lastCheck ? `Last check ${relativeTime(lastCheck)} · sites are checked every hour` : null}
                actions={
                    <Button size="sm" onClick={() => setAdding(true)}>
                        {tab === 'instagram' ? (
                            <>
                                <CameraIcon data-icon="inline-start" /> Import from Instagram
                            </>
                        ) : (
                            <>
                                <PlusIcon data-icon="inline-start" /> Watch a site
                            </>
                        )}
                    </Button>
                }
                tabs={[
                    { value: 'sites', label: 'Websites', icon: GlobeIcon, count: sources.length },
                    { value: 'instagram', label: 'Instagram', icon: CameraIcon, count: instagram.length },
                ]}
                tab={tab}
                onTabChange={(value) => showTab(value as Tab)}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <StatCard
                    label="Sites watched"
                    value={active}
                    icon={RadarIcon}
                    badge={sources.length > active ? `${sources.length - active} paused` : null}
                    hint={failing ? `${failing} need${failing === 1 ? 's' : ''} attention` : 'All running smoothly'}
                />
                <StatCard
                    label="Found last time"
                    value={foundLastTime}
                    icon={SparklesIcon}
                    hint="New items across all sites"
                />
                <StatCard
                    label="From Instagram"
                    value={imported}
                    icon={CameraIcon}
                    hint={`${instagram.length} recent ${instagram.length === 1 ? 'import' : 'imports'}`}
                />
            </div>

            {tab === 'sites' ? (
                sources.length ? (
                    <Card className="gap-0 rounded-2xl py-0">
                        <CardHeader className="border-b py-4">
                            <CardTitle>Websites</CardTitle>
                            <CardDescription>Checked every hour while this computer is on.</CardDescription>
                        </CardHeader>
                        <Table>
                            <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className="pl-6">Site</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="hidden md:table-cell">Saves into</TableHead>
                                    <TableHead className="hidden lg:table-cell">Last check</TableHead>
                                    <TableHead className="text-right">Found</TableHead>
                                    <TableHead className="w-0 pr-6">
                                        <span className="sr-only">Actions</span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {sources.map((source) => (
                                    <SourceRow
                                        key={source.id}
                                        source={source}
                                        folders={folders}
                                        folderName={folderName(source.folder_id)}
                                    />
                                ))}
                            </TableBody>
                        </Table>
                    </Card>
                ) : (
                    <Empty className="rounded-2xl border border-dashed py-12">
                        <EmptyHeader>
                            <EmptyMedia variant="icon">
                                <RadarIcon />
                            </EmptyMedia>
                            <EmptyTitle>No sites yet</EmptyTitle>
                            <EmptyDescription>
                                Add a site and the vault saves its new photos and videos for you, every hour.
                            </EmptyDescription>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button size="sm" onClick={() => setAdding(true)}>
                                <PlusIcon data-icon="inline-start" /> Watch a site
                            </Button>
                        </EmptyContent>
                    </Empty>
                )
            ) : instagram.length ? (
                <Card className="gap-0 rounded-2xl py-0">
                    <CardHeader className="border-b py-4">
                        <CardTitle>Recent imports</CardTitle>
                        <CardDescription>Your last {instagram.length} Instagram imports.</CardDescription>
                    </CardHeader>
                    <Table>
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="pl-6">Link</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="hidden md:table-cell">Saves into</TableHead>
                                <TableHead className="hidden lg:table-cell">Started</TableHead>
                                <TableHead className="pr-6 text-right">Imported</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {instagram.map((run) => (
                                <InstagramRow key={run.id} run={run} folderName={folderName(run.folder_id)} />
                            ))}
                        </TableBody>
                    </Table>
                </Card>
            ) : (
                <Empty className="rounded-2xl border border-dashed py-12">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <CameraIcon />
                        </EmptyMedia>
                        <EmptyTitle>No Instagram imports yet</EmptyTitle>
                        <EmptyDescription>Paste a profile, post or reel to bring it into your vault.</EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                        <Button size="sm" onClick={() => setAdding(true)}>
                            <CameraIcon data-icon="inline-start" /> Import from Instagram
                        </Button>
                    </EmptyContent>
                </Empty>
            )}

            <Dialog open={adding && tab === 'sites'} onOpenChange={setAdding}>
                <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Watch a site</DialogTitle>
                        <DialogDescription>The first check starts right away, then every hour.</DialogDescription>
                    </DialogHeader>
                    <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
                        <Rule>Only real photos and videos. GIFs, ads, icons and logos are skipped.</Rule>
                        <Rule>Tags come from the page: headings, captions, categories and alt text.</Rule>
                        <Rule>Nothing is saved twice, even if it shows up on several pages.</Rule>
                    </ul>
                    {adding ? <SourceForm folders={folders} onDone={() => setAdding(false)} /> : null}
                </DialogContent>
            </Dialog>

            <Dialog open={adding && tab === 'instagram'} onOpenChange={setAdding}>
                <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Import from Instagram</DialogTitle>
                        <DialogDescription>A whole profile, or a single post or reel.</DialogDescription>
                    </DialogHeader>
                    <p className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground">
                        <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                            Most profiles are hidden unless you’re signed in. For those, export your Instagram cookies
                            to a file and point <code className="font-mono">VAULT_INSTAGRAM_COOKIES</code> at it on the
                            server. Public posts and reels usually work without.
                        </span>
                    </p>
                    {adding ? (
                        <InstagramForm
                            folders={folders}
                            onDone={() => {
                                setAdding(false);
                                showTab('instagram', ['instagram']);
                            }}
                        />
                    ) : null}
                </DialogContent>
            </Dialog>
        </AppShell>
    );
}

const Rule = ({ children }: { children: React.ReactNode }) => (
    <li className="flex items-start gap-2">
        <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>{children}</span>
    </li>
);

const StatusBadge = ({ status, active = true }: { status: RunStatus; active?: boolean }) => {
    if (!active) {
        return (
            <Badge variant="outline">
                <PauseIcon /> Paused
            </Badge>
        );
    }
    switch (status) {
        case 'queued':
            return <Badge variant="secondary">Waiting</Badge>;
        case 'running':
            return (
                <Badge variant="secondary">
                    <Spinner /> Checking
                </Badge>
            );
        case 'failed':
            return <Badge variant="destructive">Failed</Badge>;
        case 'done':
            return <Badge variant="outline">Up to date</Badge>;
        default:
            return <Badge variant="outline">Scheduled</Badge>;
    }
};

const SourceRow = ({
    source,
    folders,
    folderName,
}: {
    source: Source;
    folders: Folder[];
    folderName: string | null;
}) => {
    const [editing, setEditing] = useState(false);
    const [removing, setRemoving] = useState(false);
    const checked = relativeTime(source.last_checked_at);

    return (
        <TableRow>
            <TableCell className="max-w-72 pl-6">
                <div className="flex items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full border text-muted-foreground">
                        <GlobeIcon className="size-4" />
                    </span>
                    <div className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{source.name}</span>
                        <a
                            href={source.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="truncate text-xs text-muted-foreground hover:text-foreground"
                        >
                            {hostOf(source.url) ?? source.url}
                        </a>
                        {source.last_error && source.status === 'failed' ? (
                            <span className="flex items-start gap-1 text-xs whitespace-normal text-destructive">
                                <CircleAlertIcon className="mt-0.5 size-3 shrink-0" />
                                {source.last_error}
                            </span>
                        ) : null}
                    </div>
                </div>
            </TableCell>
            <TableCell>
                <StatusBadge status={source.status} active={source.active} />
            </TableCell>
            <TableCell className="hidden md:table-cell">
                {source.folder_id ? (
                    <Link
                        href={`/?folder=${source.folder_id}`}
                        className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
                    >
                        <FolderIcon className="size-3.5" /> {folderName ?? 'Folder'}
                    </Link>
                ) : (
                    <span className="text-muted-foreground">Its own folder</span>
                )}
            </TableCell>
            <TableCell className="hidden text-muted-foreground lg:table-cell">
                {checked ?? 'Not yet'}
                <span className="block text-xs">up to {source.max_pages} pages</span>
            </TableCell>
            <TableCell className="text-right font-medium tabular-nums">
                {source.last_checked_at ? source.last_found : '—'}
            </TableCell>
            <TableCell className="pr-6">
                <div className="flex items-center justify-end gap-1">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={busy(source.status)}
                        onClick={() => router.post(`/sources/${source.id}/checks`, {}, { preserveScroll: true })}
                    >
                        <RefreshCwIcon data-icon="inline-start" /> Check
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={<Button variant="ghost" size="icon-sm" aria-label={`Options for ${source.name}`} />}
                        >
                            <MoreHorizontalIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setEditing(true)}>
                                <PencilIcon /> Edit
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                                <Trash2Icon /> Stop watching
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                <Dialog open={editing} onOpenChange={setEditing}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>Edit {source.name}</DialogTitle>
                            <DialogDescription className="break-all">{source.url}</DialogDescription>
                        </DialogHeader>
                        {editing ? (
                            <SourceChangesForm source={source} folders={folders} onDone={() => setEditing(false)} />
                        ) : null}
                    </DialogContent>
                </Dialog>

                <AlertDialog open={removing} onOpenChange={setRemoving}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>Stop watching {source.name}?</AlertDialogTitle>
                            <AlertDialogDescription>
                                The vault stops checking it. Everything already saved stays in your library.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Keep watching</AlertDialogCancel>
                            <AlertDialogAction
                                variant="destructive"
                                onClick={() => router.delete(`/sources/${source.id}`, { preserveScroll: true })}
                            >
                                Stop watching
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </TableCell>
        </TableRow>
    );
};

const InstagramRow = ({ run, folderName }: { run: InstagramImport; folderName: string | null }) => {
    const progress =
        run.status === 'done'
            ? `${run.imported}${run.found > run.imported ? ` · ${run.found - run.imported} already here` : ''}`
            : run.found
              ? `${run.imported} of ${run.found}`
              : busy(run.status)
                ? 'Looking…'
                : '—';

    return (
        <TableRow>
            <TableCell className="max-w-72 pl-6">
                <div className="flex items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full border text-muted-foreground">
                        <CameraIcon className="size-4" />
                    </span>
                    <div className="flex min-w-0 flex-col">
                        <a
                            href={run.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="truncate font-medium hover:underline"
                        >
                            {instagramLabel(run.url)}
                        </a>
                        {run.error && run.status === 'failed' ? (
                            <span className="flex items-start gap-1 text-xs whitespace-normal text-destructive">
                                <CircleAlertIcon className="mt-0.5 size-3 shrink-0" />
                                {run.error}
                            </span>
                        ) : null}
                    </div>
                </div>
            </TableCell>
            <TableCell>
                <StatusBadge status={run.status} />
            </TableCell>
            <TableCell className="hidden md:table-cell">
                {run.folder_id ? (
                    <Link
                        href={`/?folder=${run.folder_id}`}
                        className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
                    >
                        <FolderIcon className="size-3.5" /> {folderName ?? 'Folder'}
                    </Link>
                ) : (
                    <span className="text-muted-foreground">Its own folder</span>
                )}
            </TableCell>
            <TableCell className="hidden text-muted-foreground lg:table-cell">{relativeTime(run.created_at)}</TableCell>
            <TableCell className="pr-6 text-right font-medium tabular-nums">{progress}</TableCell>
        </TableRow>
    );
};

/** "instagram.com/natgeo/" → "@natgeo"; posts and reels keep their kind. */
const instagramLabel = (url: string) => {
    try {
        const [first, second] = new URL(url).pathname.split('/').filter(Boolean);
        if (first === 'p') return `Post ${second ?? ''}`.trim();
        if (first === 'reel' || first === 'reels') return `Reel ${second ?? ''}`.trim();
        return first ? `@${first}` : url;
    } catch {
        return url;
    }
};
