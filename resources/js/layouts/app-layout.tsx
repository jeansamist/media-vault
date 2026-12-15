import { ShellContext, type Frame, type Shell } from '@/components/app-shell';
import { AppSidebar } from '@/components/blocks/app-sidebar/app-sidebar';
import { SiteHeader } from '@/components/blocks/site-header/site-header';
import { FlashToaster } from '@/components/flash-toaster';
import { UploadProvider, UploadTray } from '@/components/upload-queue';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { router, usePage } from '@inertiajs/react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';

const sameFrame = (a: Frame, b: Frame) =>
    a.folders === b.folders &&
    a.currentFolder === b.currentFolder &&
    a.storage?.items === b.storage?.items &&
    a.storage?.bytes === b.storage?.bytes;

/**
 * The frame around every page once the vault is open. Set as each page's
 * Inertia `layout`, so it stays mounted between visits: the sidebar keeps its
 * state, and uploads keep going while you browse.
 *
 * A `function`, not an arrow: Inertia treats an arrow function `layout` as a
 * resolver and calls it directly instead of rendering it as a component.
 */
function AppLayout({ children }: { children: ReactNode }) {
    const { props, component } = usePage();
    const [frame, setFrameState] = useState<Frame>({ currentFolder: null });
    const importsEnabled = Boolean(props.imports_enabled);

    const setFrame = useCallback(
        (next: Frame) => setFrameState((current) => (sameFrame(current, next) ? current : next)),
        [],
    );
    // "Import a link" is a page of its own, opened with the folder you were in.
    const folder = frame.currentFolder;
    const openImport = useMemo(
        () => (importsEnabled ? () => router.visit(folder ? `/imports/new?folder=${folder}` : '/imports/new') : null),
        [importsEnabled, folder],
    );
    const shell = useMemo<Shell>(() => ({ openImport, setFrame }), [openImport, setFrame]);

    return (
        <ShellContext.Provider value={shell}>
            <UploadProvider>
                <SidebarProvider>
                    <AppSidebar
                        folders={frame.folders}
                        currentFolder={frame.currentFolder}
                        storage={frame.storage}
                        onImport={openImport}
                    />
                    <SidebarInset className="min-w-0">
                        <SiteHeader folderId={frame.currentFolder} />
                        {children}
                    </SidebarInset>
                    {/* The uploads page lists the queue itself. */}
                    <UploadTray hidden={component === 'Uploads/Index'} />
                    <FlashToaster position="bottom-right" />
                </SidebarProvider>
            </UploadProvider>
        </ShellContext.Provider>
    );
}

export { AppLayout };
