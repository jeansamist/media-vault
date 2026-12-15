import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useTheme } from '@/hooks/use-theme';
import { initialsOf } from '@/lib/time';
import { Link, router, usePage } from '@inertiajs/react';
import { LockIcon, MoonIcon, SettingsIcon, SunIcon } from 'lucide-react';

/** The owner's avatar: initials, since a vault has no profile photos. */
const OwnerAvatar = ({ className }: { className?: string }) => {
    const { props } = usePage();

    return (
        <Avatar className={className}>
            <AvatarFallback className="bg-primary/10 font-medium text-primary">
                {initialsOf(props.owner)}
            </AvatarFallback>
        </Avatar>
    );
};

/** Name and role, as shown in the sidebar footer and the menu's header. */
const OwnerLabel = () => {
    const { props } = usePage();

    return (
        <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{props.owner ?? 'You'}</span>
            <span className="truncate text-xs text-muted-foreground">Vault owner</span>
        </span>
    );
};

/** Settings, theme and lock: the same menu from the sidebar footer and the header avatar. */
const UserMenuItems = () => {
    const { dark, toggle } = useTheme();

    return (
        <>
            <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center gap-2 px-1 py-1.5 font-normal text-foreground">
                    <OwnerAvatar className="size-8" />
                    <OwnerLabel />
                </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
                <DropdownMenuItem render={<Link href="/settings" />}>
                    <SettingsIcon /> Settings
                </DropdownMenuItem>
                <DropdownMenuItem onClick={toggle} closeOnClick={false}>
                    {dark ? <SunIcon /> : <MoonIcon />} {dark ? 'Light theme' : 'Dark theme'}
                </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => router.delete('/session')}>
                <LockIcon /> Lock vault
            </DropdownMenuItem>
        </>
    );
};

export { OwnerAvatar, OwnerLabel, UserMenuItems };
