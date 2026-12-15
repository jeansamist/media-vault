import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { folderOptions } from '@/lib/folders';
import { submit } from '@/lib/submit';
import { ROOT, folderId } from '@/lib/validation';
import { sourceSchema, type SourceSchema } from '@/schemas/vault.schemas';
import type { Folder } from '@/types/vault';
import { RadarIcon } from 'lucide-react';

/** Starts watching a website for new photos and videos. */
const SourceForm = ({ folders, onDone }: { folders: Folder[]; onDone?: () => void }) => {
    const form = useAppForm<SourceSchema>({
        schema: sourceSchema,
        defaultValues: { url: '', name: '', folder: ROOT, max_pages: '20' },
        onSubmit: async (values) => {
            await submit(
                'post',
                '/sources',
                {
                    url: values.url,
                    name: values.name || null,
                    folder_id: folderId(values.folder),
                    max_pages: Number(values.max_pages),
                },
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
                label="Website"
                placeholder="https://"
                description="Paste the home page. The vault follows links on the same site to find new posts."
                inputProps={{ type: 'url', inputMode: 'url', autoComplete: 'off' }}
            />
            <div className="grid gap-4 sm:grid-cols-2">
                <FormField name="name" label="Name" description="Optional. The site's address is used otherwise." />
                <FormField
                    name="max_pages"
                    label="Pages per check"
                    description="More pages find older posts but take longer."
                    inputProps={{ inputMode: 'numeric' }}
                />
            </div>
            <FormField
                name="folder"
                type="select"
                label="Save into"
                options={folderOptions(folders, { rootLabel: 'A folder named after the site' })}
            />
            <SubmitButton className="self-start">
                <RadarIcon data-icon="inline-start" /> Start watching
            </SubmitButton>
        </Form>
    );
};

export { SourceForm };
