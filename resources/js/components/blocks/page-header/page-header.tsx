import { Badge } from '@/components/ui/badge';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Link } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';

interface Crumb {
    label: string;
    href?: string;
}

interface PageTab {
    value: string;
    label: string;
    icon?: LucideIcon;
    /** Left out when it isn't known. */
    count?: number | null;
}

interface PageHeaderProps {
    title: ReactNode;
    /** Breadcrumb trail; the last crumb is the current page. */
    crumbs?: Crumb[];
    icon?: LucideIcon;
    /** A small status next to the title, like `<LiveBadge />`. */
    badge?: ReactNode;
    description?: ReactNode;
    /** Quiet context under the description, like "Last added 2 hours ago". */
    meta?: ReactNode;
    actions?: ReactNode;
    tabs?: PageTab[];
    tab?: string;
    onTabChange?: (value: string) => void;
    className?: string;
}

/**
 * dashboard-header-07: breadcrumb, then title with badge, description and meta beside
 * the page's actions, then an underlined sub-navigation with counts.
 */
const PageHeader = ({
    title,
    crumbs,
    icon: Icon,
    badge,
    description,
    meta,
    actions,
    tabs,
    tab,
    onTabChange,
    className,
}: PageHeaderProps) => (
    <div className={cn('flex flex-col gap-4', className)}>
        {crumbs?.length ? (
            <Breadcrumb>
                <BreadcrumbList>
                    {crumbs.map((crumb, index) => (
                        <Fragment key={`${crumb.label}-${index}`}>
                            {index > 0 ? <BreadcrumbSeparator /> : null}
                            <BreadcrumbItem>
                                {index === crumbs.length - 1 || !crumb.href ? (
                                    <BreadcrumbPage className="max-w-56 truncate" title={crumb.label}>
                                        {crumb.label}
                                    </BreadcrumbPage>
                                ) : (
                                    <BreadcrumbLink render={<Link href={crumb.href} />}>{crumb.label}</BreadcrumbLink>
                                )}
                            </BreadcrumbItem>
                        </Fragment>
                    ))}
                </BreadcrumbList>
            </Breadcrumb>
        ) : null}

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex min-w-0 items-start gap-2.5">
                    {Icon ? <Icon className="mt-1 size-6 shrink-0 text-muted-foreground" aria-hidden /> : null}
                    {/* Long names (often file names without spaces) wrap at most twice, then fade into "…". */}
                    <h1
                        className="line-clamp-2 min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl"
                        title={typeof title === 'string' ? title : undefined}
                    >
                        {title}
                    </h1>
                    {badge ? <div className="mt-1 shrink-0 sm:mt-1.5">{badge}</div> : null}
                </div>
                {description ? <p className="max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
                {meta ? <p className="text-xs text-muted-foreground/80">{meta}</p> : null}
            </div>
            {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>

        {tabs?.length ? (
            <Tabs value={tab} onValueChange={(value) => onTabChange?.(String(value))} className="-mb-px">
                <div className="overflow-x-auto overflow-y-hidden border-b [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <TabsList variant="line" className="p-0 pb-[5px] group-data-horizontal/tabs:h-11">
                        {tabs.map((item) => (
                            <TabsTrigger key={item.value} value={item.value} className="flex-none px-3">
                                {item.icon ? <item.icon /> : null}
                                {item.label}
                                {typeof item.count === 'number' ? (
                                    <Badge
                                        variant={item.value === tab ? 'default' : 'secondary'}
                                        className="h-4.5 min-w-5 px-1.5 text-[10px] tabular-nums"
                                    >
                                        {item.count}
                                    </Badge>
                                ) : null}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </div>
            </Tabs>
        ) : null}
    </div>
);

/** A pulsing dot for pages that refresh themselves while work is running. */
const LiveBadge = ({ children = 'Updating' }: { children?: ReactNode }) => (
    <Badge variant="outline" className="gap-1.5 font-normal">
        <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2 rounded-full bg-primary" />
        </span>
        {children}
    </Badge>
);

export { LiveBadge, PageHeader };
export type { Crumb, PageTab };
