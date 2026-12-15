import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { folderOptions } from '@/lib/folders';
import { submit } from '@/lib/submit';
import { folderId, folderValue } from '@/lib/validation';
import { folderSchema, type FolderSchema } from '@/schemas/vault.schemas';
import type { Folder } from '@/types/vault';

interface FolderFormProps {
    folders: Folder[];
    /** The folder being edited; creates a new one without it. */
    folder?: Folder;
    /** Where a new folder goes by default. */
    parent?: number | null;
    onDone: () => void;
}

/** Names a folder and chooses where it lives. */
const FolderForm = ({ folders, folder, parent, onDone }: FolderFormProps) => {
    const form = useAppForm<FolderSchema>({
        schema: folderSchema,
        defaultValues: { name: folder?.name ?? '', parent: folderValue(folder ? folder.parent_id : parent) },
        onSubmit: async (values) => {
            const data = { name: values.name, parent_id: folderId(values.parent) };
            if (folder) await submit('patch', `/folders/${folder.id}`, data, { preserveScroll: true });
            else await submit('post', '/folders', data);
            onDone();
        },
    });

    return (
        <Form form={form}>
            <FormField name="name" label="Name" inputProps={{ autoFocus: true }} />
            <FormField
                name="parent"
                type="select"
                label="Inside"
                options={folderOptions(folders, { except: folder?.id })}
                description={
                    folder?.site
                        ? `Imports from ${folder.site} keep coming here, even after you rename or move it.`
                        : undefined
                }
            />
            <SubmitButton className="self-start">{folder ? 'Save folder' : 'Create folder'}</SubmitButton>
        </Form>
    );
};

export { FolderForm };
