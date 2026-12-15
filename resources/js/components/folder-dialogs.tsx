import { FolderForm } from '@/components/forms/folder.form';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Folder } from '@/types/vault';
import { router } from '@inertiajs/react';

interface FolderDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    folders: Folder[];
    folder?: Folder;
    parent?: number | null;
}

/** Create a folder, or rename and move one. */
const FolderDialog = ({ open, onOpenChange, folders, folder, parent }: FolderDialogProps) => (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>{folder ? 'Edit folder' : 'New folder'}</DialogTitle>
                <DialogDescription>
                    {folder ? 'Rename it or move it somewhere else.' : 'Folders can hold media and other folders.'}
                </DialogDescription>
            </DialogHeader>
            {open ? (
                <FolderForm folders={folders} folder={folder} parent={parent} onDone={() => onOpenChange(false)} />
            ) : null}
        </DialogContent>
    </Dialog>
);

/** Removing a folder never removes what's in it: everything moves up a level. */
const DeleteFolderDialog = ({
    folder,
    open,
    onOpenChange,
}: {
    folder: Folder;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) => (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Remove “{folder.name}”?</AlertDialogTitle>
                <AlertDialogDescription>
                    Only the folder goes. Its media and subfolders move up one level, so nothing is deleted.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Keep it</AlertDialogCancel>
                <AlertDialogAction onClick={() => router.delete(`/folders/${folder.id}`)}>
                    Remove folder
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
);

export { DeleteFolderDialog, FolderDialog };
