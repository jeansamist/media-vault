import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/format';
import { Link } from '@inertiajs/react';
import { HardDriveIcon, RadarIcon, ShieldCheckIcon } from 'lucide-react';

interface Storage {
    items: number;
    bytes: number;
}

/**
 * The card at the foot of the sidebar (dashboard-shell-01's promo slot): what the
 * vault holds when the page knows it, otherwise a nudge to let it collect for you.
 */
const SidebarCard = ({ storage, showWatch }: { storage?: Storage; showWatch: boolean }) => {
    if (storage) {
        return (
            <div className="flex flex-col gap-3 rounded-2xl border bg-background p-4 group-data-[collapsible=icon]:hidden">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <HardDriveIcon className="size-4" /> Storage
                </div>
                <div className="flex flex-col gap-0.5">
                    <span className="text-2xl font-semibold tracking-tight tabular-nums">
                        {formatBytes(storage.bytes)}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {storage.items} {storage.items === 1 ? 'item' : 'items'}
                    </span>
                </div>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheckIcon className="size-3.5 text-primary" /> Encrypted on this computer
                </p>
            </div>
        );
    }

    if (!showWatch) return null;

    return (
        <div className="relative flex flex-col gap-3 overflow-hidden rounded-2xl bg-primary p-4 text-primary-foreground group-data-[collapsible=icon]:hidden">
            <RadarIcon className="absolute -top-3 -right-3 size-20 opacity-15" aria-hidden />
            <div className="flex flex-col gap-1">
                <span className="font-semibold">Watch a site</span>
                <span className="text-xs text-primary-foreground/80">
                    New photos and videos land in your vault on their own.
                </span>
            </div>
            <Button
                size="sm"
                variant="secondary"
                className="self-start"
                render={<Link href="/sources" />}
                nativeButton={false}
            >
                Set it up
            </Button>
        </div>
    );
};

export { SidebarCard };
export type { Storage };
