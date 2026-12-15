import { OwnerAvatar, UserMenuItems } from '@/components/blocks/app-sidebar/user-menu';
import { UploadButton } from '@/components/upload-button';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Kbd } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { router, usePage } from '@inertiajs/react';
import { SearchIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** dashboard-shell-01's sticky bar: menu toggle and search on the left, upload and account on the right. */
const SiteHeader = ({ folderId }: { folderId: number | null }) => (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur supports-backdrop-filter:bg-background/70 md:rounded-t-xl">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mr-1 data-vertical:h-4 data-vertical:self-center" />
        <SearchBox />
        <div className="ml-auto flex items-center gap-2">
            <UploadButton folderId={folderId} />
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={<Button variant="ghost" size="icon" className="rounded-full" aria-label="Account menu" />}
                >
                    <OwnerAvatar className="size-8" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    <UserMenuItems />
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    </header>
);

/** Searches titles across the whole library. Press / to jump here. */
const SearchBox = () => {
    const { url } = usePage();
    const initial = new URLSearchParams(url.split('?')[1] ?? '').get('q') ?? '';
    const [query, setQuery] = useState(initial);
    const input = useRef<HTMLInputElement>(null);

    useEffect(() => setQuery(initial), [initial]);

    useEffect(() => {
        const focus = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (event.key !== '/' || target?.closest('input, textarea, [contenteditable="true"]')) return;
            event.preventDefault();
            input.current?.focus();
        };
        window.addEventListener('keydown', focus);
        return () => window.removeEventListener('keydown', focus);
    }, []);

    const search = () => router.get('/', query.trim() ? { q: query.trim() } : {});

    return (
        <div role="search" className="w-full max-w-sm min-w-0">
            <InputGroup className="h-9">
                <InputGroupAddon>
                    <SearchIcon />
                </InputGroupAddon>
                <InputGroupInput
                    ref={input}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') search();
                        if (event.key === 'Escape') event.currentTarget.blur();
                    }}
                    enterKeyHint="search"
                    placeholder="Search your vault"
                    aria-label="Search your vault"
                />
                <InputGroupAddon align="inline-end" className="hidden sm:flex">
                    <Kbd>/</Kbd>
                </InputGroupAddon>
            </InputGroup>
        </div>
    );
};

export { SiteHeader };
