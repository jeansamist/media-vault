import type { Storage } from '@/components/blocks/app-sidebar/sidebar-card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { Folder } from '@/types/vault';
import { Head, Link } from '@inertiajs/react';
import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';

interface AppShellProps {
    title: string;
    /** Every folder: the sidebar lists them and the import dialog offers them. */
    folders?: Folder[];
    /** The open folder: highlighted in the sidebar, and where uploads go. */
    currentFolder?: number | null;
    /** What the vault holds, when the page knows it; shown at the foot of the sidebar. */
    storage?: Storage;
    /** Full-height content without the usual padding, for the feed. */
    fill?: boolean;
    children: ReactNode;
}

/** What a page tells the persistent frame about itself. */
interface Frame {
    folders?: Folder[];
    currentFolder: number | null;
    storage?: Storage;
}

interface Shell {
    /** Opens "Import a link"; `null` when the link extractor isn't installed. */
    openImport: (() => void) | null;
    /** Lets the page inside describe itself to the frame around it. */
    setFrame: (frame: Frame) => void;
}

const ShellContext = createContext<Shell>({ openImport: null, setFrame: () => undefined });

/** Actions the frame offers to the page inside it. */
const useShell = () => useContext(ShellContext);

/**
 * A page's part of the frame. The sidebar, header, import dialog and upload tray
 * live in `AppLayout`, which stays mounted between visits; this tells it what
 * the page is showing and pads the content.
 */
const AppShell = ({ title, folders, currentFolder = null, storage, fill, children }: AppShellProps) => {
    const { setFrame } = useShell();
    const items = storage?.items;
    const bytes = storage?.bytes;

    // Before paint, so the sidebar never shows the previous page's folder.
    useLayoutEffect(() => {
        setFrame({
            folders,
            currentFolder,
            storage: items === undefined || bytes === undefined ? undefined : { items, bytes },
        });
    }, [setFrame, folders, currentFolder, items, bytes]);

    return (
        <>
            <Head title={title} />
            <div
                className={cn(
                    'mx-auto flex w-full max-w-7xl flex-col',
                    fill ? 'gap-4 px-4 pt-4 pb-4 sm:px-6' : 'gap-6 p-4 pb-16 sm:p-6 sm:pb-16',
                )}
            >
                {children}
            </div>
        </>
    );
};

/** A plain link styled as a button, for actions that navigate. */
const LinkButton = (props: React.ComponentProps<typeof Button> & { href: string }) => {
    const { href, ...rest } = props;
    return <Button {...rest} render={<Link href={href} prefetch />} nativeButton={false} />;
};

export { AppShell, LinkButton, ShellContext, useShell };
export type { Frame, Shell };
