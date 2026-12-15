import { z } from 'zod';

/**
 * Shared field schemas. Keep validation rules here rather than in pages, so
 * the same rule cannot drift between two forms.
 */

const link = (message = 'Paste a link.') =>
    z
        .string()
        .trim()
        .min(1, message)
        .max(4096, 'That link is too long.')
        .pipe(z.url({ protocol: /^https?$/, error: 'Use a full http:// or https:// link.' }));

const id = (message: string) => z.string().min(1, message);

const name = (label: string, max = 120) =>
    z.string().trim().min(1, `Give it a ${label}.`).max(max, `Keep the ${label} under ${max} characters.`);

/** The vault password: it encrypts everything, so it must be long. */
const password = () => z.string().min(10, 'Use at least 10 characters.').max(72, 'Use at most 72 characters.');

/** Comma-separated tags, as typed. Split them with `splitTags` when sending. */
const tags = () => z.string().max(1000, 'That is a lot of tags.');

/** A whole number typed into a text field. */
const count = (min: number, max: number) =>
    z
        .string()
        .trim()
        .regex(/^\d+$/, 'Use a whole number.')
        .refine((value) => Number(value) >= min && Number(value) <= max, `Use a number from ${min} to ${max}.`);

/** A folder picker value: `ROOT` for the top of the library, otherwise the folder's ID. */
const folder = () => z.string();

export const rules = { link, id, name, password, tags, count, folder };

/** The folder picker's value for "the top of the library, no folder". */
export const ROOT = 'root';

/** Turns a folder picker value into what the server expects. */
export const folderId = (value: string): number | null => (value && value !== ROOT ? Number(value) : null);

/** Turns a folder ID into a folder picker value. */
export const folderValue = (id: number | null | undefined): string => (id ? String(id) : ROOT);

/** "beach, family trip" → ['beach', 'family trip']. */
export const splitTags = (value: string): string[] =>
    value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);
