import { rules } from '@/lib/validation';
import { z } from 'zod';

/**
 * Shapes the vault's endpoints accept. Keys are snake_case, as the Rust input
 * structs expect.
 */

export const setupSchema = z
    .object({
        name: rules.name('name', 80),
        password: rules.password(),
        password_confirmation: z.string(),
    })
    .refine((values) => values.password === values.password_confirmation, {
        path: ['password_confirmation'],
        message: "The passwords don't match.",
    });
export type SetupSchema = z.infer<typeof setupSchema>;

export const loginSchema = z.object({
    password: z.string().min(1, 'Enter your password.'),
});
export type LoginSchema = z.infer<typeof loginSchema>;

export const probeSchema = z.object({
    url: rules.link('Paste a link to a page with a video.'),
});
export type ProbeSchema = z.infer<typeof probeSchema>;

export const importSchema = z.object({
    format_id: rules.id('Choose a quality.'),
    title: rules.name('title', 500),
    tags: rules.tags(),
    folder: rules.folder(),
});
export type ImportSchema = z.infer<typeof importSchema>;

export const folderSchema = z.object({
    name: rules.name('name'),
    parent: rules.folder(),
});
export type FolderSchema = z.infer<typeof folderSchema>;

export const mediaSchema = z.object({
    title: rules.name('title', 500),
    tags: rules.tags(),
});
export type MediaSchema = z.infer<typeof mediaSchema>;

export const sourceSchema = z.object({
    url: rules.link('Paste the address of the website.'),
    name: z.string().trim().max(120, 'Keep the name under 120 characters.'),
    folder: rules.folder(),
    max_pages: rules.count(1, 200),
});
export type SourceSchema = z.infer<typeof sourceSchema>;

export const sourceChangesSchema = z.object({
    name: rules.name('name'),
    active: z.boolean(),
    folder: rules.folder(),
    max_pages: rules.count(1, 200),
});
export type SourceChangesSchema = z.infer<typeof sourceChangesSchema>;

export const instagramSchema = z.object({
    url: rules
        .link('Paste an Instagram link.')
        .refine((url) => /(^|\.)instagram\.com$/i.test(new URL(url).hostname), 'Paste an instagram.com link.'),
    folder: rules.folder(),
});
export type InstagramSchema = z.infer<typeof instagramSchema>;

export const profileSchema = z.object({
    name: rules.name('name', 80),
});
export type ProfileSchema = z.infer<typeof profileSchema>;

export const passwordSchema = z
    .object({
        current_password: z.string().min(1, 'Enter your current password.'),
        password: rules.password(),
        password_confirmation: z.string(),
    })
    .refine((values) => values.password === values.password_confirmation, {
        path: ['password_confirmation'],
        message: "The passwords don't match.",
    });
export type PasswordSchema = z.infer<typeof passwordSchema>;

export const moveSchema = z.object({
    folder: rules.folder(),
});
export type MoveSchema = z.infer<typeof moveSchema>;
