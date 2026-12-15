import { OwnerAvatar, OwnerLabel, UserMenuItems } from '@/components/blocks/app-sidebar/user-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from '@/components/ui/sidebar';
import { ChevronsUpDownIcon } from 'lucide-react';

/** The owner, at the foot of the sidebar, with settings and lock in a menu. */
const NavUser = () => {
    const { isMobile } = useSidebar();

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={
                            <SidebarMenuButton
                                size="lg"
                                className="h-12 data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground"
                                aria-label="Account menu"
                            />
                        }
                    >
                        <OwnerAvatar className="size-8 rounded-lg" />
                        <OwnerLabel />
                        <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        className="w-(--anchor-width) min-w-56"
                        side={isMobile ? 'bottom' : 'right'}
                        align="end"
                        sideOffset={4}
                    >
                        <UserMenuItems />
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    );
};

export { NavUser };
