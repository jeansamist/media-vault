import { Button } from '@/components/ui/button';
import { Link } from '@inertiajs/react';
import { UploadIcon } from 'lucide-react';

const UploadButton = ({ folderId }: { folderId: number | null }) => (
    <Button size="sm" render={<Link href={folderId ? `/uploads?folder=${folderId}` : '/uploads'} />}>
        <UploadIcon data-icon="inline-start" />
        <span className="hidden sm:inline">Upload</span>
    </Button>
);

export { UploadButton };
