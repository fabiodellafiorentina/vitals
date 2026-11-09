import { WithingsApiError, WithingsAuthError, WithingsError } from './errors.js';

const AUTHORIZE_URL = 'https://account.withings.com/oauth2_user/authorize2';
const API = 'https://wbsapi.withings.net';

/** Scale data needs user.metrics; user.info is for the device list. */
export const SCOPES = ['user.info', 'user.metrics'];

/** Withings status codes that mean "this access token is not valid". */
const INVALID_TOKEN = new Set([401, 343]);

export interface TokenSet {
    userId: string;
    accessToken: string;
    refreshToken: string;
    /** Unix milliseconds. */
    expiresAt: number;
    scope: string;
}

interface Envelope<T> {
    status: number;
    body?: T;
    error?: string;
}

async function post<T>(path: string, params: Record<string, string>, accessToken?: string): Promise<Envelope<T>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch(API + path, { method: 'POST', headers, body: new URLSearchParams(params) });
    if (!res.ok) {
        throw new WithingsApiError(`Withings ${params.action} failed: HTTP ${res.status}`, res.status, params.action ?? '');
    }
    return (await res.json()) as Envelope<T>;
}

// --- OAuth -------------------------------------------------------------------

export class WithingsOAuth {
    constructor(
        private readonly clientId: string,
        private readonly clientSecret: string
    ) {
        if (!clientId || !clientSecret) {
            throw new WithingsError('WITHINGS_CLIENT_ID / WITHINGS_CLIENT_SECRET are not set on the Worker');
        }
    }

    authorizeUrl(redirectUri: string, state: string): string {
        const url = new URL(AUTHORIZE_URL);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('client_id', this.clientId);
        url.searchParams.set('scope', SCOPES.join(','));
        url.searchParams.set('redirect_uri', redirectUri);
        url.searchParams.set('state', state);
        return url.href;
    }

    /** The code lives 30 seconds: call this straight from the callback. */
    exchangeCode(code: string, redirectUri: string): Promise<TokenSet> {
        return this.requestToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
    }

    refresh(refreshToken: string): Promise<TokenSet> {
        return this.requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
    }

    private async requestToken(params: Record<string, string>): Promise<TokenSet> {
        const res = await post<{
            userid: string | number;
            access_token: string;
            refresh_token: string;
            expires_in: number;
            scope: string;
        }>('/v2/oauth2', {
            action: 'requesttoken',
            client_id: this.clientId,
            client_secret: this.clientSecret,
            ...params
        });
        if (res.status !== 0 || !res.body?.access_token) {
            const detail = res.error ? `: ${res.error}` : '';
            if (params.grant_type === 'refresh_token') throw new WithingsAuthError();
            throw new WithingsApiError(`Withings token request failed (status ${res.status})${detail}`, res.status, 'requesttoken');
        }
        const b = res.body;
        return {
            userId: String(b.userid),
            accessToken: b.access_token,
            refreshToken: b.refresh_token,
            expiresAt: Date.now() + b.expires_in * 1000,
            scope: b.scope
        };
    }
}

// --- Token storage -----------------------------------------------------------

const TOKEN_PREFIX = 'withings:token:';

/**
 * Tokens live in KV, not in the MCP grant: Withings rotates the refresh token on
 * every refresh, so it must be writable. The previous refresh token keeps working
 * for 8 hours after a rotation, which covers KV's eventual consistency.
 */
export class TokenStore {
    constructor(private readonly kv: KVNamespace) {}

    async get(userId: string): Promise<TokenSet | null> {
        return this.kv.get<TokenSet>(TOKEN_PREFIX + userId, 'json');
    }

    async put(tokens: TokenSet): Promise<void> {
        await this.kv.put(TOKEN_PREFIX + tokens.userId, JSON.stringify(tokens));
    }

    async delete(userId: string): Promise<void> {
        await this.kv.delete(TOKEN_PREFIX + userId);
    }
}

// --- API client --------------------------------------------------------------

// Per isolate: the current token per user, and at most one refresh in flight.
const cache = new Map<string, TokenSet>();
const refreshing = new Map<string, Promise<TokenSet>>();
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

export interface MeasureGroup {
    grpid: number;
    attrib: number;
    date: number;
    category: number;
    deviceid?: string | null;
    timezone?: string;
    measures: Array<{ value: number; type: number; unit: number }>;
}

export interface Device {
    type: string;
    model: string;
    model_id?: number;
    battery?: string;
    deviceid?: string;
    timezone?: string;
    last_session_date?: number;
    first_session_date?: number;
}

export class WithingsClient {
    constructor(
        private readonly userId: string,
        private readonly oauth: WithingsOAuth,
        private readonly store: TokenStore
    ) {}

    private async token(force = false): Promise<string> {
        let tokens = cache.get(this.userId) ?? (await this.store.get(this.userId));
        if (!tokens) throw new WithingsAuthError();
        if (force || tokens.expiresAt - EXPIRY_MARGIN_MS < Date.now()) {
            tokens = await this.refresh(tokens);
        }
        cache.set(this.userId, tokens);
        return tokens.accessToken;
    }

    private refresh(current: TokenSet): Promise<TokenSet> {
        let pending = refreshing.get(this.userId);
        if (!pending) {
            pending = (async () => {
                // Another isolate may have refreshed already: prefer the newest stored tokens.
                const stored = await this.store.get(this.userId);
                const base = stored && stored.expiresAt > current.expiresAt ? stored : current;
                if (base !== current && base.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return base;
                const next = await this.oauth.refresh(base.refreshToken);
                await this.store.put(next);
                return next;
            })().finally(() => refreshing.delete(this.userId));
            refreshing.set(this.userId, pending);
        }
        return pending;
    }

    /** Calls a Withings service; refreshes the token once if Withings rejects it. */
    async call<T>(path: string, params: Record<string, string>): Promise<T> {
        let res = await post<T>(path, params, await this.token());
        if (INVALID_TOKEN.has(res.status)) {
            cache.delete(this.userId);
            res = await post<T>(path, params, await this.token(true));
            if (INVALID_TOKEN.has(res.status)) throw new WithingsAuthError();
        }
        if (res.status !== 0) {
            const detail = res.error ? `: ${res.error}` : '';
            throw new WithingsApiError(`Withings ${params.action} failed (status ${res.status})${detail}`, res.status, params.action);
        }
        return res.body as T;
    }

    /** All measure groups in [startUnix, endUnix], following pagination. */
    async getMeasureGroups(opts: { startUnix: number; endUnix: number; types?: number[] }) {
        const groups: MeasureGroup[] = [];
        let timezone: string | undefined;
        let offset: number | undefined;
        for (let page = 0; page < 100; page++) {
            const params: Record<string, string> = {
                action: 'getmeas',
                category: '1', // real measures, not goals
                startdate: String(opts.startUnix),
                enddate: String(opts.endUnix)
            };
            if (opts.types?.length) params.meastypes = opts.types.join(',');
            if (offset !== undefined) params.offset = String(offset);
            const body = await this.call<{
                timezone?: string;
                measuregrps: MeasureGroup[];
                more?: number | boolean;
                offset?: number;
            }>('/measure', params);
            timezone ??= body.timezone;
            groups.push(...(body.measuregrps ?? []));
            if (!body.more || body.offset === undefined) break;
            offset = body.offset;
        }
        return { timezone, groups };
    }

    async getDevices(): Promise<Device[]> {
        const body = await this.call<{ devices: Device[] }>('/v2/user', { action: 'getdevice' });
        return body.devices ?? [];
    }
}
