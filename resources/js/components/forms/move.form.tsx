import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { folderOptions } from '@/lib/folders';
import { submit } from '@/lib/submit';
import { folderId, folderValue } from '@/lib/validation';
import { moveSchema, type MoveSchema } from '@/schemas/vault.schemas';
import type { Folder, Media } from '@/types/vault';

/** Moves media into a folder, or back to the top of the library. */
const MoveForm = ({ media, folders, onDone }: { media: Media; folders: Folder[]; onDone: () => void }) => {
    const form = useAppForm<MoveSchema>({
        schema: moveSchema,
        defaultValues: { folder: folderValue(media.folder_id) },
        onSubmit: async (values) => {
            await submit(
                'put',
                `/media/${media.id}/location`,
                { folder_id: folderId(values.folder) },
                { preserveScroll: true },
            );
            onDone();
        },
    });

    return (
        <Form form={form}>
            <FormField name="folder" type="select" label="Folder" options={folderOptions(folders)} />
            <SubmitButton className="self-start">Move</SubmitButton>
        </Form>
    );
};

export { MoveForm };
