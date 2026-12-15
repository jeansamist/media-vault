import { AppSidebar } from '@/components/blocks/app-sidebar/app-sidebar';
import type { Storage } from '@/components/blocks/app-sidebar/sidebar-card';
import { SiteHeader } from '@/components/blocks/site-header/site-header';
import { FlashToaster } from '@/components/flash-toaster';
import { ImportDialog } from '@/components/import-dialog';
import { Button } from '@/components/ui/button';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import type { Folder } from '@/types/vault';
import { Head, Link, usePage } from '@inertiajs/react';
import { createContext, useContext, useState, type ReactNode } from 'react';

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

interface Shell {
    /** Opens "Import a link"; `null` when the video downloader isn't set up. */
    openImport: (() => void) | null;
}

const ShellContext = createContext<Shell>({ openImport: null });

/** Actions the frame offers to the page inside it. */
const useShell = () => useContext(ShellContext);

/** The frame around every page once the vault is open. */
const AppShell = ({ title, folders, currentFolder = null, storage, fill, children }: AppShellProps) => {
    const { props } = usePage();
    const [importing, setImporting] = useState(false);
    const openImport = props.imports_enabled ? () => setImporting(true) : null;

    return (
        <ShellContext.Provider value={{ openImport }}>
            <SidebarProvider>
                <Head title={title} />
                <AppSidebar folders={folders} currentFolder={currentFolder} storage={storage} onImport={openImport} />
                <SidebarInset className="min-w-0">
                    <SiteHeader folderId={currentFolder} />
                    <div
                        className={cn(
                            'mx-auto flex w-full max-w-7xl flex-col',
                            fill ? 'gap-4 px-4 pt-4 pb-4 sm:px-6' : 'gap-6 p-4 pb-16 sm:p-6 sm:pb-16',
                        )}
                    >
                        {children}
                    </div>
                </SidebarInset>
                {props.imports_enabled ? (
                    <ImportDialog
                        open={importing}
                        onOpenChange={setImporting}
                        folders={folders ?? []}
                        folder={currentFolder}
                    />
                ) : null}
                <FlashToaster position="bottom-right" />
            </SidebarProvider>
        </ShellContext.Provider>
    );
};

/** A plain link styled as a button, for actions that navigate. */
const LinkButton = (props: React.ComponentProps<typeof Button> & { href: string }) => {
    const { href, ...rest } = props;
    return <Button {...rest} render={<Link href={href} />} nativeButton={false} />;
};

export { AppShell, LinkButton, useShell };
