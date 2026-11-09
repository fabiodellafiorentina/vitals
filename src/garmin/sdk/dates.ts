// Copied from ~/Projects/personal/garmin-connect-sdk (read-only Personal API part). Keep in sync.
import { GarminError } from './errors.js';

/** A calendar date: a `Date` (local time) or a `YYYY-MM-DD` string. */
export type DateInput = Date | string;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function toDateString(date: DateInput = new Date()): string {
    if (typeof date === 'string') {
        if (!ISO_DATE.test(date)) {
            throw new GarminError(`Invalid date "${date}": expected YYYY-MM-DD`);
        }
        return date;
    }
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function parse(date: string): number {
    return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
}

const DAY_MS = 86_400_000;

/**
 * Splits an inclusive [start, end] date range into consecutive chunks of at
 * most `maxDays` days, for endpoints that cap the range they accept.
 */
export function chunkRange(start: DateInput, end: DateInput, maxDays: number): Array<[string, string]> {
    const from = parse(toDateString(start));
    const to = parse(toDateString(end));
    if (from > to) {
        throw new GarminError(`Invalid range: start ${toDateString(start)} is after end ${toDateString(end)}`);
    }
    const chunks: Array<[string, string]> = [];
    for (let cursor = from; cursor <= to; cursor += maxDays * DAY_MS) {
        const chunkEnd = Math.min(cursor + (maxDays - 1) * DAY_MS, to);
        chunks.push([iso(cursor), iso(chunkEnd)]);
    }
    return chunks;
}

function iso(ms: number): string {
    return new Date(ms).toISOString().slice(0, 10);
}
