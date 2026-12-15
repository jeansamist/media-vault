import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface StatCardProps {
    label: string;
    value: ReactNode;
    icon: LucideIcon;
    /** A short qualifier next to the number, like "+3 this week". */
    badge?: ReactNode;
    hint?: ReactNode;
    /** An outline button or link, like dashboard-shell-01's "See report". */
    action?: ReactNode;
    className?: string;
}

/** dashboard-shell-01's statistics card: label, big number with a badge, icon in an outlined circle. */
const StatCard = ({ label, value, icon: Icon, badge, hint, action, className }: StatCardProps) => (
    <Card className={cn('rounded-2xl', className)} size="sm">
        <CardContent className="flex h-full flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm text-muted-foreground">{label}</span>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-2xl font-semibold tracking-tight tabular-nums">{value}</span>
                        {badge ? (
                            <Badge variant="secondary" className="font-normal tabular-nums">
                                {badge}
                            </Badge>
                        ) : null}
                    </div>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full border text-muted-foreground">
                    <Icon className="size-4.5" />
                </span>
            </div>
            {hint || action ? (
                <div className="mt-auto flex items-center justify-between gap-2">
                    {hint ? <span className="truncate text-xs text-muted-foreground">{hint}</span> : <span />}
                    {action}
                </div>
            ) : null}
        </CardContent>
    </Card>
);

export { StatCard };
