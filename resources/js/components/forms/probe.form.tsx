import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { postJson } from '@/lib/json';
import { probeSchema, type ProbeSchema } from '@/schemas/vault.schemas';
import type { Probe } from '@/types/vault';
import { ArrowRightIcon } from 'lucide-react';

/** Asks the video downloader what a page offers. */
const ProbeForm = ({ onResult }: { onResult: (probe: Probe) => void }) => {
    const form = useAppForm<ProbeSchema>({
        schema: probeSchema,
        defaultValues: { url: '' },
        onSubmit: async (values) => onResult(await postJson<Probe>('/probes', values)),
    });

    return (
        <Form form={form}>
            <FormField
                name="url"
                label="Link to the page with the video"
                placeholder="https://"
                description="YouTube, Vimeo, X, TikTok, news sites, embedded players, or a direct video link. Reading the page can take up to a minute."
                inputProps={{ type: 'url', inputMode: 'url', autoFocus: true, autoComplete: 'off' }}
            />
            <SubmitButton className="self-start">
                Find qualities <ArrowRightIcon data-icon="inline-end" />
            </SubmitButton>
        </Form>
    );
};

export { ProbeForm };
