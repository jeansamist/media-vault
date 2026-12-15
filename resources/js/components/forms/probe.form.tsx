import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAppForm } from '@/hooks/use-app-form';
import { getJson, postJson } from '@/lib/json';
import { probeSchema, type ProbeSchema } from '@/schemas/vault.schemas';
import type { Probe } from '@/types/vault';
import { ArrowRightIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface ProbeFormProps {
    onResult: (probe: Probe) => void;
    /** Called while the page is read, and with `false` once it's done or failed. */
    onReading?: (reading: boolean) => void;
}

/** Reads what a page offers. */
const ProbeForm = ({ onResult, onReading }: ProbeFormProps) => {
    const request = useRef<AbortController | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const form = useAppForm<ProbeSchema>({
        schema: probeSchema,
        defaultValues: { url: '' },
        onSubmit: async (values) => {
            const controller = new AbortController();
            const progress = crypto.randomUUID();
            request.current = controller;
            setToken(progress);
            onReading?.(true);
            try {
                const probe = await postJson<Probe>('/probes', { ...values, progress }, { signal: controller.signal });
                if (!controller.signal.aborted) onResult(probe);
            } catch (error) {
                // Cancelled on purpose: nothing to report.
                if (controller.signal.aborted) return;
                throw error;
            } finally {
                if (request.current === controller) request.current = null;
                onReading?.(false);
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
                    description="YouTube, Vimeo, X, TikTok, news sites, embedded players, or a direct video link. Some pages take a few minutes to read."
                    inputProps={{ type: 'url', inputMode: 'url', autoFocus: true, autoComplete: 'off' }}
                />
                <SubmitButton className="self-start">
                    Find qualities <ArrowRightIcon data-icon="inline-end" />
                </SubmitButton>
            </Form>
            {/* Outside the form: its fieldset is disabled while it submits, and Cancel must stay clickable. */}
            {form.isSubmitting && token ? (
                <ProbeProgress key={token} token={token} onCancel={() => request.current?.abort()} />
            ) : null}
        </div>
    );
};

/** What the extractor reports while it reads a link (see `extractor/extract.py`). */
const STAGES: Record<string, string> = {
    site: 'Asking the site for its formats…',
    page: 'Reading the page for video links…',
    browser: 'Playing the page in a headless browser…',
    streams: 'Checking each stream’s quality and size…',
};

/** Polls the stage a running probe reported, every half second, until it answers. */
const useProbeStage = (token: string) => {
    const [stage, setStage] = useState<string | null>(null);

    useEffect(() => {
        let waiting = false;
        const timer = window.setInterval(async () => {
            if (waiting) return;
            waiting = true;
            try {
                const answer = await getJson<{ stage: string | null }>(`/probe-progress/${token}`);
                if (answer.stage) setStage(answer.stage);
            } catch {
                // A missed poll only delays the next stage by half a second.
            } finally {
                waiting = false;
            }
        }, 500);
        return () => window.clearInterval(timer);
    }, [token]);

    return stage;
};

const ProbeProgress = ({ token, onCancel }: { token: string; onCancel: () => void }) => {
    const stage = useProbeStage(token);
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        const started = Date.now();
        const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
        return () => window.clearInterval(timer);
    }, []);

    return (
        <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded-2xl border bg-muted/40 p-3 text-sm text-muted-foreground"
        >
            <Spinner className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{(stage && STAGES[stage]) ?? 'Opening the link…'}</span>
            <span className="tabular-nums">{seconds}s</span>
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
                Cancel
            </Button>
        </div>
    );
};

export { ProbeForm };
