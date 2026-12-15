import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { submit } from '@/lib/submit';
import { profileSchema, type ProfileSchema } from '@/schemas/vault.schemas';

const ProfileForm = ({ name }: { name: string }) => {
    const form = useAppForm<ProfileSchema>({
        schema: profileSchema,
        defaultValues: { name },
        onSubmit: (values) => submit('put', '/settings/profile', values, { preserveScroll: true }),
    });

    return (
        <Form form={form}>
            <FormField name="name" label="Your name" inputProps={{ autoComplete: 'name' }} />
            <SubmitButton className="self-start" variant="outline">
                Save name
            </SubmitButton>
        </Form>
    );
};

export { ProfileForm };
