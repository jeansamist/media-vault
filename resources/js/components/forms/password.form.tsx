import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { submit } from '@/lib/submit';
import { passwordSchema, type PasswordSchema } from '@/schemas/vault.schemas';

/** Re-wraps the vault key with a new password; the files themselves are untouched. */
const PasswordForm = () => {
    const form = useAppForm<PasswordSchema>({
        schema: passwordSchema,
        defaultValues: { current_password: '', password: '', password_confirmation: '' },
        onSubmit: async (values) => {
            await submit('put', '/settings/password', values, { preserveScroll: true });
            form.reset();
        },
    });

    return (
        <Form form={form}>
            <FormField
                name="current_password"
                type="password"
                label="Current password"
                inputProps={{ autoComplete: 'current-password' }}
            />
            <FormField
                name="password"
                type="password"
                label="New password"
                description="At least 10 characters."
                inputProps={{ autoComplete: 'new-password' }}
            />
            <FormField
                name="password_confirmation"
                type="password"
                label="Type it again"
                inputProps={{ autoComplete: 'new-password' }}
            />
            <SubmitButton className="self-start">Change password</SubmitButton>
        </Form>
    );
};

export { PasswordForm };
