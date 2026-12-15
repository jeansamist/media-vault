import '@inertiajs/core';

// Mirrors `HandleInertiaRequests::share` in the Rust app: keep them in sync.
declare module '@inertiajs/core' {
    export interface InertiaConfig {
        sharedPageProps: {
            name: string;
            owner: string | null;
            imports_enabled: boolean;
            status: string | null;
        };
        flashDataType: {
            toast?: string;
        };
    }
}
