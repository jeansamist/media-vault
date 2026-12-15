import { Form } from '@/components/form';
import { FormField, type FormFieldOption } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { folderOptions } from '@/lib/folders';
import { formatBytes } from '@/lib/format';
import { submit } from '@/lib/submit';
import { folderId, folderValue, splitTags } from '@/lib/validation';
import { importSchema, type ImportSchema } from '@/schemas/vault.schemas';
import type { Folder, Probe, ProbeFormat } from '@/types/vault';
import { DownloadIcon } from 'lucide-react';

interface ImportFormProps {
    probe: Probe;
    folders: Folder[];
    folder: number | null;
    onDone: () => void;
}

/** Picks a quality; the downloader fetches it and the vault encrypts it on arrival. */
const ImportForm = ({ probe, folders, folder, onDone }: ImportFormProps) => {
    const form = useAppForm<ImportSchema>({
        schema: importSchema,
        defaultValues: {
            format_id: bestFormat(probe.formats)?.id ?? '',
            title: probe.title,
            tags: probe.tags.slice(0, 12).join(', '),
            folder: folderValue(folder),
        },
        onSubmit: async (values) => {
            await submit('post', '/imports', {
                probe_id: probe.id,
                format_id: values.format_id,
                url: probe.url,
                title: values.title,
                tags: splitTags(values.tags),
                folder_id: folderId(values.folder),
            });
            onDone();
        },
    });

    return (
        <Form form={form}>
            <FormField
                name="format_id"
                type="choice"
                columns={2}
                label="Quality"
                options={probe.formats.map(toOption)}
            />
            <FormField name="title" label="Title" />
            <FormField name="tags" label="Tags" description="Taken from the page. Separate them with commas." />
            <FormField
                name="folder"
                type="select"
                label="Folder"
                options={folderOptions(folders, { rootLabel: "The site's own folder" })}
            />
            <SubmitButton className="self-start">
                <DownloadIcon data-icon="inline-start" /> Import into the vault
            </SubmitButton>
        </Form>
    );
};

const toOption = (format: ProbeFormat): FormFieldOption => ({
    value: format.id,
    label: `${format.kind === 'audio' ? 'Audio only' : format.label} · ${formatBytes(format.filesize, format.filesize_estimated)}`,
    description: [
        format.ext.toUpperCase(),
        [format.vcodec, format.acodec]
            .filter(Boolean)
            .map((codec) => codec!.split('.')[0])
            .join('+'),
    ]
        .filter(Boolean)
        .join(' · '),
});

/** The best video at or below 1080p suits most screens without a huge file. */
const bestFormat = (formats: ProbeFormat[]) => {
    const videos = formats.filter((format) => format.kind !== 'audio');
    return videos.find((format) => format.height && format.height <= 1080) ?? videos[0] ?? formats[0];
};

export { ImportForm };
