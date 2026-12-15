import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuAction,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
} from '@/components/ui/sidebar';
import type { Folder } from '@/types/vault';
import { Link } from '@inertiajs/react';
import { ChevronRightIcon, FolderIcon, GlobeIcon } from 'lucide-react';

/** Top-level folders, each folding open to show what's inside, like sidebar-07's collapsible groups. */
const NavFolders = ({ folders, current }: { folders: Folder[]; current: number | null }) => {
    const top = folders.filter((folder) => folder.parent_id === null);
    if (!top.length) return null;

    return (
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel className="text-[11px] font-semibold tracking-wider text-sidebar-foreground/50 uppercase">
                Folders
            </SidebarGroupLabel>
            <SidebarMenu>
                {top.map((folder) => {
                    const Icon = folder.site ? GlobeIcon : FolderIcon;
                    const nested = folders.some((child) => child.parent_id === folder.id);
                    const active = current === folder.id;

                    return (
                        <Collapsible
                            key={folder.id}
                            defaultOpen={active || contains(folders, folder.id, current)}
                            render={<SidebarMenuItem />}
                        >
                            <SidebarMenuButton
                                isActive={active}
                                render={<Link href={`/?folder=${folder.id}`} prefetch />}
                            >
                                <Icon />
                                <span>{folder.name}</span>
                            </SidebarMenuButton>
                            {nested ? (
                                <>
                                    <CollapsibleTrigger
                                        render={
                                            <SidebarMenuAction
                                                aria-label={`Show folders in ${folder.name}`}
                                                className="data-panel-open:rotate-90"
                                            />
                                        }
                                    >
                                        <ChevronRightIcon className="transition-transform" />
                                    </CollapsibleTrigger>
                                    <CollapsibleContent>
                                        <SubFolders folders={folders} parent={folder.id} current={current} />
                                    </CollapsibleContent>
                                </>
                            ) : null}
                        </Collapsible>
                    );
                })}
            </SidebarMenu>
        </SidebarGroup>
    );
};

const SubFolders = ({ folders, parent, current }: { folders: Folder[]; parent: number; current: number | null }) => {
    const level = folders.filter((folder) => folder.parent_id === parent);
    if (!level.length) return null;

    return (
        <SidebarMenuSub>
            {level.map((folder) => {
                const Icon = folder.site ? GlobeIcon : FolderIcon;
                return (
                    <SidebarMenuSubItem key={folder.id}>
                        <SidebarMenuSubButton
                            isActive={current === folder.id}
                            render={<Link href={`/?folder=${folder.id}`} prefetch />}
                        >
                            <Icon />
                            <span>{folder.name}</span>
                        </SidebarMenuSubButton>
                        <SubFolders folders={folders} parent={folder.id} current={current} />
                    </SidebarMenuSubItem>
                );
            })}
        </SidebarMenuSub>
    );
};

/** Whether `current` sits somewhere below folder `id`. */
const contains = (folders: Folder[], id: number, current: number | null): boolean => {
    let cursor = folders.find((folder) => folder.id === current);
    for (let depth = 0; cursor && depth < 32; depth++) {
        if (cursor.parent_id === id) return true;
        const parent: number | null = cursor.parent_id;
        cursor = folders.find((folder) => folder.id === parent);
    }
    return false;
};

export { NavFolders };
