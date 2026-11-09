import type { CallToolResult } from '@modelcontextprotocol/server';
import { GarminApiError, GarminConfigError, GarminError } from './sdk/errors.js';

/** Garmin payloads are full of nulls; dropping them roughly halves the size. */
export function compact(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(compact);
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [key, v] of Object.entries(value)) {
            if (v === null || v === undefined) continue;
            out[key] = compact(v);
        }
        return out;
    }
    return value;
}

export function ok(data: unknown): CallToolResult {
    if (data === null || data === undefined) {
        return { content: [{ type: 'text', text: 'No data for the requested period.' }] };
    }
    if (typeof data === 'string') return { content: [{ type: 'text', text: data }] };
    return { content: [{ type: 'text', text: JSON.stringify(compact(data)) }] };
}

export function fail(err: unknown): CallToolResult {
    let text: string;
    if (err instanceof GarminConfigError) {
        text = `${err.message}. Add the Garmin key from the vitals page (Collegamenti).`;
    } else if (err instanceof GarminApiError) {
        text = `${err.message}${err.body ? `: ${err.body.slice(0, 500)}` : ''}`;
    } else if (err instanceof GarminError || err instanceof Error) {
        text = err.message;
    } else {
        text = String(err);
    }
    return { isError: true, content: [{ type: 'text', text }] };
}

/** Wraps a tool handler so SDK errors come back as tool errors, not protocol errors. */
export function handler<A>(fn: (args: A) => Promise<unknown>) {
    return async (args: A): Promise<CallToolResult> => {
        try {
            return ok(await fn(args));
        } catch (err) {
            return fail(err);
        }
    };
}
