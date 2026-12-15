import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { folderOptions } from '@/lib/folders';
import { submit } from '@/lib/submit';
import { folderId, folderValue } from '@/lib/validation';
import { sourceChangesSchema, type SourceChangesSchema } from '@/schemas/vault.schemas';
import type { Folder, Source } from '@/types/vault';

/** Renames a watched site, pauses it, or changes where its finds go. */
const SourceChangesForm = ({ source, folders, onDone }: { source: Source; folders: Folder[]; onDone: () => void }) => {
    const form = useAppForm<SourceChangesSchema>({
        schema: sourceChangesSchema,
        defaultValues: {
            name: source.name,
            active: source.active,
            folder: folderValue(source.folder_id),
            max_pages: String(source.max_pages),
        },
        onSubmit: async (values) => {
            await submit(
                'patch',
                `/sources/${source.id}`,
                {
                    name: values.name,
                    active: values.active,
                    folder_id: folderId(values.folder),
                    max_pages: Number(values.max_pages),
                },
                { preserveScroll: true },
            );
            onDone();
        },
    });

    return (
        <Form form={form}>
            <FormField name="name" label="Name" />
            <FormField
                name="active"
                type="switch"
                label="Check every hour"
                description="Turn off to pause without losing anything."
            />
            <FormField name="max_pages" label="Pages per check" inputProps={{ inputMode: 'numeric' }} />
            <FormField
                name="folder"
                type="select"
                label="Save into"
                options={folderOptions(folders, { rootLabel: 'A folder named after the site' })}
            />
            <SubmitButton className="self-start">Save</SubmitButton>
        </Form>
    );
};

export { SourceChangesForm };
