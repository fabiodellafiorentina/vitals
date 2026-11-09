import { WithingsError } from './errors.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_S = 86_400;

export function assertDate(date: string): string {
    if (!ISO_DATE.test(date)) throw new WithingsError(`Invalid date "${date}": expected YYYY-MM-DD`);
    return date;
}

/** Unix seconds of midnight UTC of a YYYY-MM-DD date. */
export function unixOf(date: string): number {
    assertDate(date);
    return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / 1000;
}

export function addDays(date: string, days: number): string {
    return new Date((unixOf(date) + days * DAY_S) * 1000).toISOString().slice(0, 10);
}

/** Today's date in a time zone (UTC if the zone is unknown). */
export function today(timeZone = 'UTC'): string {
    return localDateTime(Math.floor(Date.now() / 1000), timeZone).date;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Local date (YYYY-MM-DD) and time (HH:mm) of a unix timestamp in a time zone. */
export function localDateTime(unix: number, timeZone: string): { date: string; time: string } {
    let fmt = formatters.get(timeZone);
    if (!fmt) {
        try {
            fmt = new Intl.DateTimeFormat('en-CA', {
                timeZone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23'
            });
        } catch {
            return localDateTime(unix, 'UTC');
        }
        formatters.set(timeZone, fmt);
    }
    const parts = Object.fromEntries(fmt.formatToParts(new Date(unix * 1000)).map((p) => [p.type, p.value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Monday of the ISO week containing the date. */
export function weekStart(date: string): string {
    const day = new Date(unixOf(date) * 1000).getUTCDay(); // 0 = Sunday
    return addDays(date, -((day + 6) % 7));
}
