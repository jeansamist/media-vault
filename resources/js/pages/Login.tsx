import { AuthLayout } from '@/components/auth-layout';
import { LoginForm } from '@/components/forms/login.form';

export default function Login({ owner_name }: { owner_name: string }) {
    return (
        <AuthLayout
            title={`Welcome back, ${owner_name}`}
            description="Enter your password to unlock your vault."
            footer="Your key lives only in memory. The vault locks itself when the server restarts."
        >
            <LoginForm />
        </AuthLayout>
    );
}
