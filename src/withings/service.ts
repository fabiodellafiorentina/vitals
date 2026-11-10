import type { WithingsClient } from './client.js';
import { addDays, assertDate, localDateTime, today, unixOf, weekStart } from './dates.js';
import { WithingsError } from './errors.js';
import { decode, keyOf, typesOf } from './measures.js';

const DAY_S = 86_400;
const MAX_ROWS = 1000;

export interface Row {
    date: string;
    time: string;
    unix: number;
    manual: boolean;
    values: Record<string, number>;
}

function round(n: number, digits = 2): number {
    const f = 10 ** digits;
    return Math.round(n * f) / f;
}

/** Measures whose local date is in [startDate, endDate], oldest first. */
async function fetchRows(client: WithingsClient, startDate: string, endDate: string, keys?: string[], openEnd = false) {
    assertDate(startDate);
    assertDate(endDate);
    if (startDate > endDate) throw new WithingsError(`Invalid range: ${startDate} is after ${endDate}`);
    // Query a padded UTC window, then filter on the user's local date.
    const { timezone, groups } = await client.getMeasureGroups({
        startUnix: unixOf(startDate) - DAY_S,
        endUnix: unixOf(endDate) + 2 * DAY_S,
        types: keys?.length ? typesOf(keys) : undefined
    });
    const tz = timezone ?? 'UTC';
    const rows: Row[] = [];
    for (const g of groups) {
        if (g.category !== 1) continue;
        const { date, time } = localDateTime(g.date, g.timezone ?? tz);
        if (date < startDate || (!openEnd && date > endDate)) continue;
        const values: Record<string, number> = {};
        for (const m of g.measures) {
            const key = keyOf(m.type);
            if (keys?.length && !keys.includes(key)) continue;
            values[key] = decode(m.value, m.unit);
        }
        if (Object.keys(values).length === 0) continue;
        // attrib 2/4: entered by hand in the app rather than measured by a device.
        rows.push({ date, time, unix: g.date, manual: g.attrib === 2 || g.attrib === 4, values });
    }
    rows.sort((a, b) => a.unix - b.unix);
    return { timezone: tz, rows };
}

// "Today" is in the client's time zone. Without an explicit endDate the range also stays open at the end,
// so a weigh-in in a zone ahead of it (e.g. while travelling) is not dropped.
function defaultRange(timeZone: string, startDate?: string, endDate?: string, days = 30) {
    const end = endDate ?? today(timeZone);
    return { start: startDate ?? addDays(end, -days + 1), end, openEnd: !endDate };
}

export async function listMeasures(
    client: WithingsClient,
    args: { startDate?: string; endDate?: string; types?: string[] }
) {
    const { start, end, openEnd } = defaultRange(client.timeZone, args.startDate, args.endDate);
    const { timezone, rows } = await fetchRows(client, start, end, args.types, openEnd);
    const kept = rows.slice(-MAX_ROWS);
    return {
        timezone,
        startDate: start,
        endDate: end,
        count: rows.length,
        ...(kept.length < rows.length && {
            truncated: `Only the latest ${MAX_ROWS} of ${rows.length} measurements are listed: use get_measure_trend for long periods.`
        }),
        measures: kept.map((r) => ({ date: r.date, time: r.time, ...(r.manual && { manual: true }), ...r.values }))
    };
}

export async function latestMeasures(client: WithingsClient, args: { lookbackDays?: number; types?: string[] }) {
    const end = today(client.timeZone);
    const start = addDays(end, -(args.lookbackDays ?? 365) + 1);
    const { timezone, rows } = await fetchRows(client, start, end, args.types, true);
    const latest: Record<string, { value: number; date: string; time: string }> = {};
    for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        for (const [key, value] of Object.entries(r.values)) {
            latest[key] ??= { value, date: r.date, time: r.time };
        }
    }
    return { timezone, lookback: `${start} → ${end}`, latest };
}

type Period = 'day' | 'week' | 'month';

function bucketOf(date: string, period: Period): string {
    if (period === 'day') return date;
    if (period === 'week') return weekStart(date);
    return date.slice(0, 7);
}

export async function measureTrend(
    client: WithingsClient,
    args: { startDate?: string; endDate?: string; period?: Period; types?: string[] }
) {
    const period = args.period ?? 'week';
    const { start, end, openEnd } = defaultRange(client.timeZone, args.startDate, args.endDate, 90);
    const { timezone, rows } = await fetchRows(client, start, end, args.types, openEnd);

    const buckets = new Map<string, Map<string, number[]>>();
    for (const r of rows) {
        const id = bucketOf(r.date, period);
        let bucket = buckets.get(id);
        if (!bucket) buckets.set(id, (bucket = new Map()));
        for (const [key, value] of Object.entries(r.values)) {
            const list = bucket.get(key);
            if (list) list.push(value);
            else bucket.set(key, [value]);
        }
    }

    const periods = [...buckets.entries()].map(([id, bucket]) => {
        const out: Record<string, unknown> = { [period === 'week' ? 'weekOf' : period]: id };
        for (const [key, values] of bucket) {
            const avg = values.reduce((s, v) => s + v, 0) / values.length;
            out[key] =
                values.length === 1
                    ? round(avg)
                    : { avg: round(avg), min: round(Math.min(...values)), max: round(Math.max(...values)), n: values.length };
        }
        return out;
    });

    // First and last reading of each measure in the range, and the change between them.
    const change: Record<string, { first: number; firstDate: string; last: number; lastDate: string; delta: number }> = {};
    for (const r of rows) {
        for (const [key, value] of Object.entries(r.values)) {
            const c = change[key];
            if (!c) change[key] = { first: value, firstDate: r.date, last: value, lastDate: r.date, delta: 0 };
            else Object.assign(c, { last: value, lastDate: r.date, delta: round(value - c.first) });
        }
    }

    return { timezone, startDate: start, endDate: end, period, measurements: rows.length, change, periods };
}

export async function listDevices(client: WithingsClient) {
    const devices = await client.getDevices();
    return devices.map((d) => ({
        type: d.type,
        model: d.model,
        battery: d.battery,
        timezone: d.timezone,
        ...(d.first_session_date && { firstUsed: localDateTime(d.first_session_date, d.timezone ?? 'UTC').date }),
        ...(d.last_session_date && { lastUsed: localDateTime(d.last_session_date, d.timezone ?? 'UTC').date })
    }));
}
