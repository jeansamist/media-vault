import { Form } from '@/components/form';
import { FormField } from '@/components/form-field';
import { SubmitButton } from '@/components/submit-button';
import { useAppForm } from '@/hooks/use-app-form';
import { submit } from '@/lib/submit';
import { setupSchema, type SetupSchema } from '@/schemas/vault.schemas';

/** Creates the one profile, and with it the keys that encrypt everything. */
const SetupForm = () => {
    const form = useAppForm<SetupSchema>({
        schema: setupSchema,
        defaultValues: { name: '', password: '', password_confirmation: '' },
        onSubmit: (values) => submit('post', '/setup', values),
    });

    return (
        <Form form={form}>
            <FormField name="name" label="Your name" inputProps={{ autoFocus: true, autoComplete: 'name' }} />
            <FormField
                name="password"
                type="password"
                label="Password"
                description="At least 10 characters. A short sentence is easy to remember and hard to guess."
                inputProps={{ autoComplete: 'new-password' }}
            />
            <FormField
                name="password_confirmation"
                type="password"
                label="Type it again"
                inputProps={{ autoComplete: 'new-password' }}
            />
            <SubmitButton className="w-full">Create my vault</SubmitButton>
        </Form>
    );
};

export { SetupForm };
