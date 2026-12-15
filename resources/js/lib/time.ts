/** "3 minutes ago", "yesterday", "in 2 hours". `null` when there is no date. */
export const relativeTime = (value: string | null | undefined): string | null => {
    if (!value) return null;
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) return null;

    const minutes = Math.round((Date.now() - time) / 60000);
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
    if (Math.abs(minutes) < 1) return 'just now';
    if (Math.abs(minutes) < 60) return format.format(-minutes, 'minute');
    if (Math.abs(minutes) < 60 * 24) return format.format(-Math.round(minutes / 60), 'hour');
    if (Math.abs(minutes) < 60 * 24 * 30) return format.format(-Math.round(minutes / 60 / 24), 'day');
    return new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });
};

/** Initials for an avatar: "Ada Lovelace" → "AL". */
export const initialsOf = (name: string | null | undefined) =>
    (name ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]!.toUpperCase())
        .join('') || 'V';
