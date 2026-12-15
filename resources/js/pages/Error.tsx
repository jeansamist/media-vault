import { Button } from '@/components/ui/button';
import { Head, Link } from '@inertiajs/react';
import { ArrowLeftIcon, LockIcon, SearchXIcon, ShieldCheckIcon, TriangleAlertIcon } from 'lucide-react';

interface Props {
    error: {
        status: number;
        message: string;
    };
}

const TITLES: Record<number, string> = {
    403: 'Not allowed',
    404: 'Not in the vault',
    419: 'This page expired',
    429: 'Slow down a little',
};

export default function Error({ error }: Props) {
    const Icon =
        error.status === 404
            ? SearchXIcon
            : error.status === 403 || error.status === 419
              ? LockIcon
              : TriangleAlertIcon;
    const title = TITLES[error.status] ?? 'Something went wrong';

    return (
        <main className="relative flex min-h-svh flex-col items-center justify-center gap-10 overflow-hidden bg-muted/40 px-4 py-12">
            <Head title={title} />
            <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklch,var(--primary)_14%,transparent),transparent)]"
            />
            <Link href="/" className="relative flex items-center gap-2 font-semibold tracking-tight">
                <span className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <ShieldCheckIcon className="size-4" />
                </span>
                Vault
            </Link>
            <div className="relative flex max-w-md flex-col items-center gap-5 text-center">
                <span className="flex size-14 items-center justify-center rounded-full border bg-background text-muted-foreground">
                    <Icon className="size-6" />
                </span>
                <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium text-primary tabular-nums">Error {error.status}</p>
                    <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
                    <p className="text-muted-foreground">{error.message}</p>
                </div>
                <Button render={<Link href="/" />} nativeButton={false}>
                    <ArrowLeftIcon data-icon="inline-start" /> Back to the library
                </Button>
            </div>
        </main>
    );
}
