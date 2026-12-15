import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { submit } from '@/lib/submit';
import { splitTags } from '@/lib/validation';
import { mediaSchema, type MediaSchema } from '@/schemas/vault.schemas';
import type { Media } from '@/types/vault';

/** Renames media and edits its tags. */
const MediaForm = ({ media, onDone }: { media: Media; onDone: () => void }) => {
    const form = useAppForm<MediaSchema>({
        schema: mediaSchema,
        defaultValues: { title: media.title, tags: media.tags.join(', ') },
        onSubmit: async (values) => {
            await submit(
                'patch',
                `/media/${media.id}`,
                { title: values.title, tags: splitTags(values.tags) },
                { preserveScroll: true },
            );
            onDone();
        },
    });

    return (
        <Form form={form}>
            <FormField name="title" label="Title" inputProps={{ autoFocus: true }} />
            <FormField
                name="tags"
                label="Tags"
                description="Separate them with commas. Tags shape what the feed recommends."
            />
            <SubmitButton className="self-start">Save</SubmitButton>
        </Form>
    );
};

export { MediaForm };
