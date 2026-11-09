// Copied from ~/Projects/personal/garmin-connect-sdk (read-only Personal API part). Keep in sync.
import { GarminApiError, GarminError } from './errors.js';

export const PERSONAL_API_BASE_URL = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';

/** Refresh this long before the token's stated expiry. */
const EXPIRY_MARGIN_MS = 60_000;
/** Used when the token response carries no expiry. */
const DEFAULT_TTL_MS = 30 * 60_000;

interface CachedToken {
    value: string;
    type: string;
    expiresAt: number;
}

/**
 * Exchanges the Personal API key for an access token and caches it until
 * shortly before it expires. Concurrent callers share one in-flight request.
 */
export class PersonalTokenManager {
    private token?: CachedToken;
    private pending?: Promise<CachedToken>;

    constructor(
        private readonly apiKey: string,
        private readonly baseUrl: string = PERSONAL_API_BASE_URL,
        private readonly fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)
    ) {}

    /** Returns the value for the `Authorization` header of API requests. */
    async authorizationHeader(): Promise<string> {
        const token = await this.getToken();
        return `${token.type} ${token.value}`;
    }

    /** Drops the cached token, e.g. after the API rejected it. */
    invalidate(): void {
        this.token = undefined;
    }

    private async getToken(): Promise<CachedToken> {
        if (this.token && Date.now() < this.token.expiresAt - EXPIRY_MARGIN_MS) {
            return this.token;
        }
        this.pending ??= this.fetchToken().finally(() => {
            this.pending = undefined;
        });
        this.token = await this.pending;
        return this.token;
    }

    private async fetchToken(): Promise<CachedToken> {
        const url = this.baseUrl + TOKEN_PATH;
        const res = await this.fetchImpl(url, {
            method: 'POST',
            // Garmin answers 406 to `Accept: application/json` here; match the documented curl call.
            headers: { Authorization: `ApiKey ${this.apiKey}`, Accept: '*/*' }
        });
        const body = await res.text();
        if (!res.ok) {
            throw new GarminApiError(`Token request failed with HTTP ${res.status}`, res.status, url, body);
        }
        return parseTokenResponse(body);
    }
}

/**
 * Garmin's docs don't publish the token response schema, so accept the
 * common shapes: a bare token string, or JSON with snake/camel-case fields.
 */
export function parseTokenResponse(body: string, now = Date.now()): CachedToken {
    const trimmed = body.trim();
    let json: Record<string, unknown> | undefined;
    try {
        const parsed: unknown = JSON.parse(trimmed);
        if (typeof parsed === 'string') return { value: parsed, type: 'Bearer', expiresAt: now + DEFAULT_TTL_MS };
        if (parsed && typeof parsed === 'object') json = parsed as Record<string, unknown>;
    } catch {
        if (trimmed && !/\s/.test(trimmed)) {
            return { value: trimmed, type: 'Bearer', expiresAt: now + DEFAULT_TTL_MS };
        }
    }
    const value = pick(json, 'access_token', 'accessToken', 'token');
    if (typeof value !== 'string' || !value) {
        throw new GarminError(`Unrecognized token response: ${trimmed.slice(0, 200)}`);
    }
    const type = pick(json, 'token_type', 'tokenType');
    return {
        value,
        type: typeof type === 'string' && type ? capitalize(type) : 'Bearer',
        expiresAt: expiryOf(json, now)
    };
}

function expiryOf(json: Record<string, unknown> | undefined, now: number): number {
    const expiresIn = Number(pick(json, 'expires_in', 'expiresIn'));
    if (Number.isFinite(expiresIn) && expiresIn > 0) return now + expiresIn * 1000;
    const expiresAt = pick(json, 'expires_at', 'expiresAt', 'expirationTime', 'expiration');
    if (typeof expiresAt === 'number') return expiresAt < 1e12 ? expiresAt * 1000 : expiresAt;
    if (typeof expiresAt === 'string') {
        const ms = Date.parse(expiresAt);
        if (Number.isFinite(ms)) return ms;
    }
    return now + DEFAULT_TTL_MS;
}

function pick(json: Record<string, unknown> | undefined, ...keys: string[]): unknown {
    if (!json) return undefined;
    for (const key of keys) if (json[key] !== undefined) return json[key];
    return undefined;
}

function capitalize(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}
