import { AppShell } from '@/components/app-shell';
import { AppLayout } from '@/layouts/app-layout';
import { PageHeader } from '@/components/blocks/page-header/page-header';
import { StatCard } from '@/components/blocks/statistics/stat-card';
import { PasswordForm } from '@/components/forms/password.form';
import { ProfileForm } from '@/components/forms/profile.form';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@/components/ui/item';
import { formatBytes } from '@/lib/format';
import { usePage } from '@inertiajs/react';
import { DownloadCloudIcon, HardDriveIcon, LayersIcon, ShieldCheckIcon, TagsIcon } from 'lucide-react';

interface Props {
    downloader_url: string | null;
    tagging_enabled: boolean;
    stats: { items: number; bytes: number };
}

export default function Settings({ downloader_url, tagging_enabled, stats }: Props) {
    const { props } = usePage();

    return (
        <AppShell title="Settings" storage={{ items: stats.items, bytes: stats.bytes }}>
            <PageHeader
                crumbs={[{ label: 'Library', href: '/' }, { label: 'Settings' }]}
                title="Settings"
                description="Your name, your password, and how this vault is set up."
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <StatCard label="Items" value={stats.items} icon={LayersIcon} hint="Everything in your vault" />
                <StatCard
                    label="Storage used"
                    value={formatBytes(stats.bytes)}
                    icon={HardDriveIcon}
                    hint="Encrypted with your password"
                />
                <StatCard
                    label="Imports"
                    value={props.imports_enabled ? 'On' : 'Off'}
                    icon={DownloadCloudIcon}
                    hint={props.imports_enabled ? 'Links can be imported' : 'Video downloader not set up'}
                />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                <Card className="rounded-2xl">
                    <CardHeader>
                        <CardTitle>Profile</CardTitle>
                        <CardDescription>The name you’re greeted with when you unlock.</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <ProfileForm name={props.owner ?? ''} />
                    </CardContent>
                </Card>

                <Card className="rounded-2xl">
                    <CardHeader>
                        <CardTitle>Password</CardTitle>
                        <CardDescription>
                            Changing it is instant. Your files keep their key; only that key is re-locked with the new
                            password.
                        </CardDescription>
                    </CardHeader>
                    <CardContent>
                        <PasswordForm />
                    </CardContent>
                </Card>
            </div>

            <Card className="rounded-2xl">
                <CardHeader>
                    <CardTitle>This vault</CardTitle>
                    <CardDescription>Set on the server, in its environment.</CardDescription>
                </CardHeader>
                <CardContent>
                    <ItemGroup className="gap-2">
                        <Item variant="muted">
                            <ItemMedia variant="icon">
                                <HardDriveIcon />
                            </ItemMedia>
                            <ItemContent>
                                <ItemTitle>Storage</ItemTitle>
                                <ItemDescription>
                                    {stats.items} {stats.items === 1 ? 'item' : 'items'} · {formatBytes(stats.bytes)},
                                    encrypted with your password
                                </ItemDescription>
                            </ItemContent>
                            <ShieldCheckIcon className="size-4 text-primary" />
                        </Item>
                        <Item variant="muted">
                            <ItemMedia variant="icon">
                                <DownloadCloudIcon />
                            </ItemMedia>
                            <ItemContent>
                                <ItemTitle className="flex items-center gap-2">
                                    Video downloader
                                    <Badge variant={props.imports_enabled ? 'secondary' : 'outline'}>
                                        {props.imports_enabled ? 'Connected' : 'Off'}
                                    </Badge>
                                </ItemTitle>
                                <ItemDescription>
                                    {downloader_url ? (
                                        <code className="font-mono text-xs">{downloader_url}</code>
                                    ) : (
                                        <>
                                            Set <code className="font-mono text-xs">VAULT_DOWNLOADER_URL</code> to
                                            import videos from the web.
                                        </>
                                    )}
                                </ItemDescription>
                            </ItemContent>
                        </Item>
                        <Item variant="muted">
                            <ItemMedia variant="icon">
                                <TagsIcon />
                            </ItemMedia>
                            <ItemContent>
                                <ItemTitle className="flex items-center gap-2">
                                    Automatic tags
                                    <Badge variant={tagging_enabled ? 'secondary' : 'outline'}>
                                        {tagging_enabled ? 'On' : 'Off'}
                                    </Badge>
                                </ItemTitle>
                                <ItemDescription>
                                    {tagging_enabled
                                        ? 'A small model on this computer suggests tags and finds similar items. Nothing is sent anywhere.'
                                        : 'Tags come only from the pages media was found on. The local analyzer is not set up.'}
                                </ItemDescription>
                            </ItemContent>
                        </Item>
                    </ItemGroup>
                </CardContent>
            </Card>
        </AppShell>
    );
}

Settings.layout = AppLayout;
