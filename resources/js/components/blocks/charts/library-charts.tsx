import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { formatBytes } from '@/lib/format';
import { KIND_LABELS } from '@/lib/media';
import { cn } from '@/lib/utils';
import type { Media, MediaKind } from '@/types/vault';
import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Label, Pie, PieChart, XAxis, YAxis } from 'recharts';

const KINDS: MediaKind[] = ['video', 'image', 'audio', 'document', 'file'];

const KIND_CONFIG = {
    video: { label: KIND_LABELS.video, color: 'var(--chart-4)' },
    image: { label: KIND_LABELS.image, color: 'var(--chart-2)' },
    audio: { label: KIND_LABELS.audio, color: 'var(--chart-1)' },
    document: { label: KIND_LABELS.document, color: 'var(--chart-5)' },
    file: { label: KIND_LABELS.file, color: 'var(--chart-3)' },
} satisfies ChartConfig;

const WEEKS = 8;
const WEEK = 7 * 24 * 60 * 60 * 1000;

/** Monday 00:00 of the week `time` falls in, local time. */
const weekStart = (time: number) => {
    const date = new Date(time);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return date.getTime();
};

/** dashboard-shell-01's stacked bar card: what was added each week, by kind. */
const AddedChart = ({ media, note, className }: { media: Media[]; note?: string; className?: string }) => {
    const { data, kinds } = useMemo(() => {
        const current = weekStart(Date.now());
        const weeks = Array.from({ length: WEEKS }, (_, index) => {
            const start = current - (WEEKS - 1 - index) * WEEK;
            return {
                start,
                week: new Date(start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                ...Object.fromEntries(KINDS.map((kind) => [kind, 0])),
            } as { start: number; week: string } & Record<MediaKind, number>;
        });
        for (const item of media) {
            const start = weekStart(new Date(item.created_at).getTime());
            const bucket = weeks.find((week) => week.start === start);
            if (bucket) bucket[item.kind] += 1;
        }
        const kinds = KINDS.filter((kind) => weeks.some((week) => week[kind] > 0));
        return { data: weeks, kinds };
    }, [media]);

    const added = data.reduce((sum, week) => sum + kinds.reduce((inner, kind) => inner + week[kind], 0), 0);

    return (
        <Card className={cn('rounded-2xl', className)}>
            <CardHeader>
                <CardTitle>Added lately</CardTitle>
                <CardDescription>
                    {added
                        ? `${added} ${added === 1 ? 'item' : 'items'} in the last ${WEEKS} weeks`
                        : `Nothing added in the last ${WEEKS} weeks`}
                    {note ? ` · ${note}` : ''}
                </CardDescription>
            </CardHeader>
            <CardContent>
                <ChartContainer config={KIND_CONFIG} className="aspect-auto h-56 w-full">
                    <BarChart data={data} margin={{ left: -20, right: 4 }}>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey="week" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                        <YAxis tickLine={false} axisLine={false} allowDecimals={false} width={44} />
                        <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
                        {kinds.map((kind, index) => (
                            <Bar
                                key={kind}
                                dataKey={kind}
                                stackId="added"
                                fill={`var(--color-${kind})`}
                                radius={index === kinds.length - 1 ? [6, 6, 0, 0] : 0}
                                maxBarSize={36}
                            />
                        ))}
                    </BarChart>
                </ChartContainer>
            </CardContent>
        </Card>
    );
};

/** dashboard-shell-01's donut card: storage split by kind, the total in the middle. */
const StorageDonut = ({ media, note, className }: { media: Media[]; note?: string; className?: string }) => {
    const data = useMemo(
        () =>
            KINDS.map((kind) => ({
                kind,
                bytes: media.filter((item) => item.kind === kind).reduce((sum, item) => sum + item.size, 0),
                fill: `var(--color-${kind})`,
            })).filter((slice) => slice.bytes > 0),
        [media],
    );
    const total = data.reduce((sum, slice) => sum + slice.bytes, 0);

    return (
        <Card className={cn('rounded-2xl', className)}>
            <CardHeader>
                <CardTitle>Storage by kind</CardTitle>
                <CardDescription>{note ?? 'Everything in your vault'}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                <ChartContainer config={KIND_CONFIG} className="mx-auto aspect-square h-44">
                    <PieChart>
                        <ChartTooltip
                            cursor={false}
                            content={
                                <ChartTooltipContent
                                    hideLabel
                                    nameKey="kind"
                                    formatter={(value, name) => (
                                        <span className="flex w-full justify-between gap-3">
                                            <span className="text-muted-foreground">
                                                {KIND_LABELS[name as MediaKind] ?? name}
                                            </span>
                                            <span className="font-medium tabular-nums">
                                                {formatBytes(Number(value))}
                                            </span>
                                        </span>
                                    )}
                                />
                            }
                        />
                        <Pie data={data} dataKey="bytes" nameKey="kind" innerRadius={52} strokeWidth={4}>
                            {data.map((slice) => (
                                <Cell key={slice.kind} fill={slice.fill} />
                            ))}
                            <Label
                                content={({ viewBox }) =>
                                    viewBox && 'cx' in viewBox && 'cy' in viewBox ? (
                                        <text
                                            x={viewBox.cx}
                                            y={viewBox.cy}
                                            textAnchor="middle"
                                            dominantBaseline="middle"
                                        >
                                            <tspan
                                                x={viewBox.cx}
                                                y={viewBox.cy}
                                                className="fill-foreground text-lg font-semibold"
                                            >
                                                {formatBytes(total)}
                                            </tspan>
                                            <tspan
                                                x={viewBox.cx}
                                                y={(viewBox.cy ?? 0) + 18}
                                                className="fill-muted-foreground text-xs"
                                            >
                                                in total
                                            </tspan>
                                        </text>
                                    ) : null
                                }
                            />
                        </Pie>
                    </PieChart>
                </ChartContainer>
                <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    {data.map((slice) => (
                        <li key={slice.kind} className="flex items-center gap-2">
                            <span
                                className="size-2.5 shrink-0 rounded-sm"
                                style={{ background: KIND_CONFIG[slice.kind].color }}
                            />
                            <span className="text-muted-foreground">{KIND_LABELS[slice.kind]}</span>
                            <span className="ml-auto font-medium tabular-nums">{formatBytes(slice.bytes)}</span>
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );
};

export { AddedChart, StorageDonut };
