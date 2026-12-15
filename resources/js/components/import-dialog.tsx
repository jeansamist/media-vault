import { ImportForm } from '@/components/forms/import.form';
import { ProbeForm } from '@/components/forms/probe.form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDuration } from '@/lib/format';
import type { Folder, Probe } from '@/types/vault';
import { ArrowLeftIcon } from 'lucide-react';
import { useState } from 'react';

interface ImportDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    folders: Folder[];
    folder: number | null;
}

/** Import a video from a web page, read and downloaded by the vault itself. */
const ImportDialog = ({ open, onOpenChange, folders, folder }: ImportDialogProps) => {
    const [probe, setProbe] = useState<Probe | null>(null);

    const change = (next: boolean) => {
        onOpenChange(next);
        if (!next) setProbe(null);
    };

    return (
        <Dialog open={open} onOpenChange={change}>
            <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{probe ? probe.title : 'Import a link'}</DialogTitle>
                    <DialogDescription>
                        {probe
                            ? [probe.uploader, probe.extractor, formatDuration(probe.duration)]
                                  .filter(Boolean)
                                  .join(' · ')
                            : 'Paste a link to a video. It’s downloaded, then encrypted the moment it lands.'}
                    </DialogDescription>
                </DialogHeader>
                {probe ? (
                    <div className="flex flex-col gap-4">
                        <Button variant="ghost" size="sm" className="self-start" onClick={() => setProbe(null)}>
                            <ArrowLeftIcon data-icon="inline-start" /> Another link
                        </Button>
                        <ImportForm probe={probe} folders={folders} folder={folder} onDone={() => change(false)} />
                    </div>
                ) : (
                    <ProbeForm onResult={setProbe} />
                )}
            </DialogContent>
        </Dialog>
    );
};

export { ImportDialog };
