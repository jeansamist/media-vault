import type { FormFieldOption } from '@/components/form-field';
import { ROOT } from '@/lib/validation';
import type { Folder } from '@/types/vault';

/** Every folder as an option, its full path as the label, sorted by that path. */
export const folderOptions = (
    folders: Folder[],
    options: { rootLabel?: string; except?: number } = {},
): FormFieldOption[] => {
    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const pathOf = (folder: Folder) => {
        const names = [folder.name];
        let parent = folder.parent_id ? byId.get(folder.parent_id) : undefined;
        while (parent && names.length < 12) {
            names.unshift(parent.name);
            parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
        }
        return names.join(' › ');
    };
    const inside = (folder: Folder, ancestor: number) => {
        let cursor: Folder | undefined = folder;
        while (cursor) {
            if (cursor.id === ancestor) return true;
            cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
        }
        return false;
    };

    return [
        { value: ROOT, label: options.rootLabel ?? 'Library (no folder)' },
        ...folders
            .filter((folder) => options.except === undefined || !inside(folder, options.except))
            .map((folder) => ({ value: String(folder.id), label: pathOf(folder) }))
            .sort((a, b) => a.label.localeCompare(b.label)),
    ];
};
