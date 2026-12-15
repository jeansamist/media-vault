import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAppForm } from '@/hooks/use-app-form';
import { postJson } from '@/lib/json';
import { probeSchema, type ProbeSchema } from '@/schemas/vault.schemas';
import type { Probe } from '@/types/vault';
import { ArrowRightIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/** Asks the video downloader what a page offers. */
const ProbeForm = ({ onResult }: { onResult: (probe: Probe) => void }) => {
    const request = useRef<AbortController | null>(null);
    const form = useAppForm<ProbeSchema>({
        schema: probeSchema,
        defaultValues: { url: '' },
        onSubmit: async (values) => {
            const controller = new AbortController();
            request.current = controller;
            try {
                const probe = await postJson<Probe>('/probes', values, { signal: controller.signal });
                if (!controller.signal.aborted) onResult(probe);
            } catch (error) {
                // Cancelled on purpose: nothing to report.
                if (controller.signal.aborted) return;
                throw error;
            } finally {
                if (request.current === controller) request.current = null;
            }
        },
    });

    // Closing the dialog mid-probe stops waiting for it.
    useEffect(() => () => request.current?.abort(), []);

    return (
        <div className="flex flex-col gap-4">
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
            {/* Outside the form: its fieldset is disabled while it submits, and Cancel must stay clickable. */}
            {form.isSubmitting ? <ProbeProgress onCancel={() => request.current?.abort()} /> : null}
        </div>
    );
};

/** What the downloader is probably doing, by how long it has been at it. */
const stageAt = (seconds: number) => {
    if (seconds < 3) return 'Opening the page…';
    if (seconds < 10) return 'Looking for videos on the page…';
    if (seconds < 30) return 'Reading the available qualities…';
    return 'Still working. Some sites are slow to answer.';
};

const ProbeProgress = ({ onCancel }: { onCancel: () => void }) => {
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        const started = Date.now();
        const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
        return () => window.clearInterval(timer);
    }, []);

    return (
        <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded-2xl border bg-muted/40 p-3 text-sm text-muted-foreground"
        >
            <Spinner className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{stageAt(seconds)}</span>
            <span className="tabular-nums">{seconds}s</span>
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
                Cancel
            </Button>
        </div>
    );
};

export { ProbeForm };
