import { FlashToaster } from '@/components/flash-toaster';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Head } from '@inertiajs/react';
import { ShieldCheckIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface AuthLayoutProps {
    title: string;
    description: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
}

/** A calm, centered frame for setting up and unlocking the vault. */
const AuthLayout = ({ title, description, children, footer }: AuthLayoutProps) => (
    <div className="relative flex min-h-svh flex-col items-center justify-center gap-8 overflow-hidden bg-muted/40 px-4 py-12">
        <Head title={title} />
        <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklch,var(--primary)_18%,transparent),transparent)]"
        />

        <div className="relative flex flex-col items-center gap-3 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
                <ShieldCheckIcon className="size-6" />
            </span>
            <span className="text-lg font-semibold tracking-tight">Vault</span>
        </div>

        <Card className="relative w-full max-w-md animate-in rounded-3xl shadow-xl shadow-black/5 duration-500 fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
            <CardHeader className="gap-1.5">
                <CardTitle className="text-2xl font-semibold tracking-tight">{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent>{children}</CardContent>
        </Card>

        {footer ? (
            <p className="relative flex max-w-sm items-start gap-2 text-left text-xs text-muted-foreground">
                <ShieldCheckIcon className="mt-px size-3.5 shrink-0 text-primary" />
                <span>{footer}</span>
            </p>
        ) : null}
        <FlashToaster position="top-center" />
    </div>
);

export { AuthLayout };
