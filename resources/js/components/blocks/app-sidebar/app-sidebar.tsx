import { NavSection, type NavItem } from '@/components/blocks/app-sidebar/nav-main';
import { NavFolders } from '@/components/blocks/app-sidebar/nav-folders';
import { NavUser } from '@/components/blocks/app-sidebar/nav-user';
import { SidebarCard, type Storage } from '@/components/blocks/app-sidebar/sidebar-card';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
} from '@/components/ui/sidebar';
import type { Folder } from '@/types/vault';
import { Link, usePage } from '@inertiajs/react';
import {
    BrushCleaningIcon,
    CameraIcon,
    LayoutGridIcon,
    LibraryIcon,
    Link2Icon,
    RadarIcon,
    RepeatIcon,
    ShieldCheckIcon,
    SparklesIcon,
    Trash2Icon,
} from 'lucide-react';

interface AppSidebarProps {
    folders?: Folder[];
    currentFolder: number | null;
    storage?: Storage;
    onImport: (() => void) | null;
}

/** sidebar-07's collapsible-to-icons frame, with dashboard-shell-01's labelled sections. */
const AppSidebar = ({ folders, currentFolder, storage, onImport }: AppSidebarProps) => {
    const { url } = usePage();
    const [path, query = ''] = url.split('?');
    const tab = new URLSearchParams(query).get('tab');

    const browse: NavItem[] = [
        { title: 'Library', href: '/', icon: LibraryIcon, active: path === '/' && !currentFolder },
        { title: 'For you', href: '/feed', icon: SparklesIcon, active: path.startsWith('/feed') },
        { title: 'Mosaic wall', href: '/wall', icon: LayoutGridIcon, active: path.startsWith('/wall') },
        { title: 'Moments', href: '/moments', icon: RepeatIcon, active: path.startsWith('/moments') },
        { title: 'Clean up', href: '/clean', icon: BrushCleaningIcon, active: path.startsWith('/clean') },
        { title: 'Trash', href: '/trash', icon: Trash2Icon, active: path.startsWith('/trash') },
    ];

    const collect: NavItem[] = [
        ...(onImport ? [{ title: 'Import a link', icon: Link2Icon, onClick: onImport }] : []),
        {
            title: 'Watched sites',
            href: '/sources',
            icon: RadarIcon,
            active: path.startsWith('/sources') && tab !== 'instagram',
        },
        {
            title: 'Instagram',
            href: '/sources?tab=instagram',
            icon: CameraIcon,
            active: path.startsWith('/sources') && tab === 'instagram',
        },
    ];

    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton size="lg" className="h-12" render={<Link href="/" />} tooltip="Vault">
                            <span className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                                <ShieldCheckIcon className="size-4" />
                            </span>
                            <span className="grid flex-1 text-left leading-tight">
                                <span className="truncate text-base font-semibold tracking-tight">Vault</span>
                                <span className="truncate text-xs text-muted-foreground">Private and encrypted</span>
                            </span>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <NavSection label="Browse" items={browse} />
                <NavSection label="Collect" items={collect} />
                {folders ? <NavFolders folders={folders} current={currentFolder} /> : null}
            </SidebarContent>
            <SidebarFooter className="gap-3">
                <SidebarCard storage={storage} showWatch={!path.startsWith('/sources')} />
                <NavUser />
            </SidebarFooter>
            <SidebarRail />
        </Sidebar>
    );
};

export { AppSidebar };
