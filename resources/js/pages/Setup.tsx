import { AuthLayout } from '@/components/auth-layout';
import { SetupForm } from '@/components/forms/setup.form';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { KeyRoundIcon } from 'lucide-react';

export default function Setup() {
    return (
        <AuthLayout
            title="Set up your vault"
            description="One vault, one owner. Everything you add is encrypted on this computer with your password."
            footer="Files never leave this machine unencrypted, and nobody else can open them."
        >
            <div className="flex flex-col gap-6">
                <Alert className="rounded-2xl">
                    <KeyRoundIcon />
                    <AlertTitle>There’s no password reset</AlertTitle>
                    <AlertDescription>
                        Your password is the only key. Forget it and your files are gone for good, for you and for
                        anyone else. Keep it somewhere safe.
                    </AlertDescription>
                </Alert>
                <SetupForm />
            </div>
        </AuthLayout>
    );
}
