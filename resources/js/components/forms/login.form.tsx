import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { submit } from '@/lib/submit';
import { loginSchema, type LoginSchema } from '@/schemas/vault.schemas';
import { LockOpenIcon } from 'lucide-react';

/** One field: the password signs in and unlocks the encryption key. */
const LoginForm = () => {
    const form = useAppForm<LoginSchema>({
        schema: loginSchema,
        defaultValues: { password: '' },
        onSubmit: async (values) => {
            try {
                await submit('post', '/login', values);
            } catch (error) {
                form.setValue('password', '');
                throw error;
            }
        },
    });

    return (
        <Form form={form}>
            <FormField
                name="password"
                type="password"
                label="Password"
                inputProps={{ autoFocus: true, autoComplete: 'current-password' }}
            />
            <SubmitButton className="w-full">
                <LockOpenIcon data-icon="inline-start" /> Unlock
            </SubmitButton>
        </Form>
    );
};

export { LoginForm };
