import {
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
} from '@/components/ui/sidebar';
import { Link } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';

interface NavItem {
    title: string;
    icon: LucideIcon;
    /** A link, or an action like opening a dialog. */
    href?: string;
    onClick?: () => void;
    active?: boolean;
    badge?: string;
}

/** One labelled section of the sidebar ("Browse", "Collect"). */
const NavSection = ({ label, items }: { label: string; items: NavItem[] }) => (
    <SidebarGroup>
        <SidebarGroupLabel className="text-[11px] font-semibold tracking-wider text-sidebar-foreground/50 uppercase">
            {label}
        </SidebarGroupLabel>
        <SidebarGroupContent>
            <SidebarMenu>
                {items.map((item) => (
                    <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton
                            isActive={item.active}
                            tooltip={item.title}
                            onClick={item.onClick}
                            render={item.href ? <Link href={item.href} prefetch /> : undefined}
                        >
                            <item.icon />
                            <span>{item.title}</span>
                        </SidebarMenuButton>
                        {item.badge ? <SidebarMenuBadge>{item.badge}</SidebarMenuBadge> : null}
                    </SidebarMenuItem>
                ))}
            </SidebarMenu>
        </SidebarGroupContent>
    </SidebarGroup>
);

export { NavSection };
export type { NavItem };
