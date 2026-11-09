import type { CallToolResult } from '@modelcontextprotocol/server';
import { WithingsApiError, WithingsAuthError } from './errors.js';

export function ok(data: unknown): CallToolResult {
    if (data === null || data === undefined) {
        return { content: [{ type: 'text', text: 'No data for the requested period.' }] };
    }
    return { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] };
}

export function fail(err: unknown): CallToolResult {
    let text: string;
    if (err instanceof WithingsAuthError) text = err.message;
    else if (err instanceof WithingsApiError && err.status === 601) text = 'Withings rate limit reached: retry in a few minutes.';
    else if (err instanceof Error) text = err.message;
    else text = String(err);
    return { isError: true, content: [{ type: 'text', text }] };
}

/** Wraps a tool handler so Withings errors come back as tool errors, not protocol errors. */
export function handler<A>(fn: (args: A) => Promise<unknown>) {
    return async (args: A): Promise<CallToolResult> => {
        try {
            return ok(await fn(args));
        } catch (err) {
            return fail(err);
        }
    };
}
