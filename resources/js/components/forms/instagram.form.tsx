import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { folderOptions } from '@/lib/folders';
import { submit } from '@/lib/submit';
import { ROOT, folderId } from '@/lib/validation';
import { instagramSchema, type InstagramSchema } from '@/schemas/vault.schemas';
import type { Folder } from '@/types/vault';
import { DownloadIcon } from 'lucide-react';

/** Imports a profile's photos and reels, or a single post or reel. */
const InstagramForm = ({ folders, onDone }: { folders: Folder[]; onDone?: () => void }) => {
    const form = useAppForm<InstagramSchema>({
        schema: instagramSchema,
        defaultValues: { url: '', folder: ROOT },
        onSubmit: async (values) => {
            await submit(
                'post',
                '/instagram-imports',
                { url: values.url, folder_id: folderId(values.folder) },
                { preserveScroll: true },
            );
            form.reset();
            onDone?.();
        },
    });

    return (
        <Form form={form}>
            <FormField
                name="url"
                label="Instagram link"
                placeholder="https://www.instagram.com/…"
                description="A profile, a post or a reel."
                inputProps={{ type: 'url', inputMode: 'url', autoComplete: 'off' }}
            />
            <FormField
                name="folder"
                type="select"
                label="Save into"
                options={folderOptions(folders, { rootLabel: 'A folder named after the account' })}
            />
            <SubmitButton className="self-start">
                <DownloadIcon data-icon="inline-start" /> Import
            </SubmitButton>
        </Form>
    );
};

export { InstagramForm };
