// Copied from ~/Projects/personal/garmin-connect-sdk (read-only Personal API part). Keep in sync.
import { chunkRange, toDateString, type DateInput } from './dates.js';
import { GarminApiError, GarminConfigError } from './errors.js';
import { PERSONAL_API_BASE_URL, PersonalTokenManager } from './auth.js';
import type { components, paths } from './generated.js';

export type Schemas = components['schemas'];
export type ApiPath = keyof paths;

/** JSON body of a 200 response for the given path. */
export type ResponseOf<P extends ApiPath> = paths[P]['get']['responses'] extends {
    200: { content: { 'application/json': infer T } };
}
    ? T
    : never;

export type QueryOf<P extends ApiPath> = NonNullable<paths[P]['get']['parameters']['query']>;
type PathParamsOf<P extends ApiPath> = NonNullable<paths[P]['get']['parameters']['path']>;

type QueryValue = string | number | boolean | Array<string | number | boolean> | undefined;

export interface RequestOptions<P extends ApiPath> {
    path?: PathParamsOf<P>;
    query?: Record<string, QueryValue>;
}

const SEARCH_PATH = '/activitylist-service/activities/search/activities';

/** `searchActivities` filters, with dates accepted as `Date` or `YYYY-MM-DD`. */
export type ActivitySearch = Omit<QueryOf<typeof SEARCH_PATH>, 'startDate' | 'endDate'> & {
    startDate?: DateInput;
    endDate?: DateInput;
};

export interface PersonalApiClientOptions {
    /** Personal API key. */
    apiKey: string;
    baseUrl?: string;
    fetch?: typeof fetch;
}

/**
 * Read-only client for the official Garmin Connect Personal API.
 * See https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
 */
export class PersonalApiClient {
    private readonly tokens: PersonalTokenManager;
    private readonly baseUrl: string;
    private readonly fetchImpl: typeof fetch;

    constructor(options: PersonalApiClientOptions) {
        if (!options.apiKey) {
            throw new GarminConfigError('Reading needs a Personal API key: pass apiKey');
        }
        this.baseUrl = options.baseUrl ?? PERSONAL_API_BASE_URL;
        // Bind: Workers throws "Illegal invocation" if fetch is called as a method of another object.
        this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.tokens = new PersonalTokenManager(options.apiKey, this.baseUrl, this.fetchImpl);
    }

    // --- Profile -----------------------------------------------------------

    getUserSettings() {
        return this.get('/userprofile-service/userprofile/settings');
    }

    getHeartRateZones(options: { generateDefaults?: boolean } = {}) {
        return this.get('/biometric-service/heartRateZones/v2', { query: options });
    }

    // --- Activities --------------------------------------------------------

    getActivity(activityId: number) {
        return this.get('/activity-service/activity/{activityId}', { path: { activityId } });
    }

    getActivityWorkouts(activityId: number) {
        return this.get('/activity-service/activity/{activityId}/workouts', { path: { activityId } });
    }

    searchActivities(search: ActivitySearch = {}) {
        const { startDate, endDate, ...rest } = search;
        return this.get(SEARCH_PATH, {
            query: {
                ...rest,
                startDate: startDate === undefined ? undefined : toDateString(startDate),
                endDate: endDate === undefined ? undefined : toDateString(endDate)
            }
        });
    }

    /** Downloads the activity's original file (usually a .zip holding the .fit). */
    async downloadActivity(activityId: number): Promise<Uint8Array> {
        const res = await this.send('/download-service/files/activity/{activityId}', {
            path: { activityId }
        });
        return new Uint8Array(await res.arrayBuffer());
    }

    getWellnessActivities(fromDate: DateInput, untilDate: DateInput) {
        return this.get('/wellnessactivity-service/activity/summary/range/{fromDate}/{untilDate}', {
            path: { fromDate: toDateString(fromDate), untilDate: toDateString(untilDate) }
        });
    }

    // --- Daily summaries ---------------------------------------------------

    getDailySummary(date?: DateInput) {
        return this.get('/usersummary-service/usersummary/daily', {
            query: { calendarDate: toDateString(date) }
        });
    }

    /** Daily summaries for any range; split into ≤1-year requests. */
    async getDailySummaries(startDate: DateInput, endDate: DateInput) {
        const pages = await Promise.all(
            chunkRange(startDate, endDate, 366).map(([start, end]) =>
                this.get('/usersummary-service/v2/dailysummaries', { query: { startDate: start, endDate: end } })
            )
        );
        return pages.flatMap((page) => page?.data ?? []);
    }

    /** Daily steps for any range; split into ≤28-day requests. */
    getSteps(startDate: DateInput, endDate: DateInput) {
        return this.getChunked('/usersummary-service/stats/steps/daily/{startDate}/{endDate}', startDate, endDate, 28);
    }

    /** Daily stress for any range; split into ≤28-day requests. */
    getStress(startDate: DateInput, endDate: DateInput) {
        return this.getChunked('/usersummary-service/stats/stress/daily/{startDate}/{endDate}', startDate, endDate, 28);
    }

    /** Daily hydration for any range; split into ≤31-day requests. */
    getHydration(startDate: DateInput, endDate: DateInput) {
        return this.getChunked(
            '/usersummary-service/stats/hydration/daily/{startDate}/{endDate}',
            startDate,
            endDate,
            31
        );
    }

    // --- Sleep -------------------------------------------------------------

    getSleep(date?: DateInput) {
        return this.get('/sleep-service/sleep/dailySleep', { query: { date: toDateString(date) } });
    }

    /** Sleep summaries for any range; split into ≤31-day requests. */
    async getSleepRange(startDate: DateInput, endDate: DateInput) {
        const pages = await Promise.all(
            chunkRange(startDate, endDate, 31).map(([start, end]) =>
                this.get('/sleep-service/sleep/dailySleepSummariesByDate', {
                    query: { startDate: start, endDate: end }
                })
            )
        );
        return pages.flatMap((page) => page ?? []);
    }

    // --- Heart rate, HRV, SpO2, Body Battery --------------------------------

    getHeartRate(date?: DateInput) {
        return this.get('/wellness-service/wellness/dailyHeartRate', { query: { date: toDateString(date) } });
    }

    /** Returns `null` when Garmin has no HRV data for the day (HTTP 204). */
    getHrv(date?: DateInput) {
        return this.get('/hrv-service/hrv/{calendarDate}', { path: { calendarDate: toDateString(date) } });
    }

    /** Returns `null` when Garmin has no HRV data in the range (HTTP 204). */
    getHrvRange(fromDate: DateInput, toDate: DateInput) {
        return this.get('/hrv-service/hrv/daily/{fromDate}/{toDate}', {
            path: { fromDate: toDateString(fromDate), toDate: toDateString(toDate) }
        });
    }

    getSpO2(date?: DateInput) {
        return this.get('/wellness-service/wellness/daily/spo2acclimation/{calendarDate}', {
            path: { calendarDate: toDateString(date) }
        });
    }

    /** Body Battery reports for any range; split into ≤31-day requests. */
    async getBodyBattery(startDate: DateInput, endDate: DateInput, options: { chunks?: number } = {}) {
        const pages = await Promise.all(
            chunkRange(startDate, endDate, 31).map(([start, end]) =>
                this.get('/wellness-service/wellness/bodyBattery/reports/daily', {
                    query: { startDate: start, endDate: end, chunks: options.chunks }
                })
            )
        );
        return pages.flatMap((page) => page ?? []);
    }

    getFitnessAge(date?: DateInput, options: { fullHistoryScan?: boolean } = {}) {
        return this.get('/fitnessage-service/fitnessage/v2/{calendarDate}', {
            path: { calendarDate: toDateString(date) },
            query: options
        });
    }

    // --- Weight ------------------------------------------------------------

    getWeightEntries(startDate: DateInput, endDate: DateInput) {
        return this.get('/weight-service/weight/all/{startDate}/{endDate}', {
            path: { startDate: toDateString(startDate), endDate: toDateString(endDate) }
        });
    }

    getWeightRange(startDate: DateInput, endDate: DateInput, options: { includeAll?: boolean } = {}) {
        return this.get('/weight-service/weight/range/{startDate}/{endDate}', {
            path: { startDate: toDateString(startDate), endDate: toDateString(endDate) },
            query: options
        });
    }

    getWeightGoals(startDate: DateInput, endDate: DateInput) {
        return this.get('/goal-service/goal/user/effective/weightgoal/{startDate}/{endDate}', {
            path: { startDate: toDateString(startDate), endDate: toDateString(endDate) }
        });
    }

    // --- Nutrition, cycle --------------------------------------------------

    getNutritionLog(date?: DateInput, options: QueryOf<'/nutrition-service/food/logs/{date}'> = {}) {
        return this.get('/nutrition-service/food/logs/{date}', { path: { date: toDateString(date) }, query: options });
    }

    getMenstrualCycleSummary(date?: DateInput) {
        return this.get('/periodichealth-service/menstrualcycle/summary/{calendarDate}', {
            path: { calendarDate: toDateString(date) }
        });
    }

    getMenstrualCycleDay(
        date?: DateInput,
        options: Omit<QueryOf<'/periodichealth-service/menstrualcycle/dayview/{calendarDate}'>, 'todayDate'> & {
            todayDate?: DateInput;
        } = {}
    ) {
        const { todayDate, ...rest } = options;
        return this.get('/periodichealth-service/menstrualcycle/dayview/{calendarDate}', {
            path: { calendarDate: toDateString(date) },
            query: { ...rest, todayDate: todayDate === undefined ? undefined : toDateString(todayDate) }
        });
    }

    // --- Low level ---------------------------------------------------------

    /**
     * Typed GET against any Personal API path. Resolves to `null` on HTTP 204.
     * Retries once with a fresh token on HTTP 401.
     */
    async get<P extends ApiPath>(apiPath: P, options: RequestOptions<P> = {}): Promise<ResponseOf<P> | null> {
        const res = await this.send(apiPath, options);
        if (res.status === 204) return null;
        const text = await res.text();
        return text ? (JSON.parse(text) as ResponseOf<P>) : null;
    }

    private async getChunked<P extends ApiPath>(apiPath: P, startDate: DateInput, endDate: DateInput, maxDays: number) {
        const pages = await Promise.all(
            chunkRange(startDate, endDate, maxDays).map(([start, end]) =>
                this.get(apiPath, { path: { startDate: start, endDate: end } as PathParamsOf<P> })
            )
        );
        return pages.flatMap((page) => (Array.isArray(page) ? page : [])) as Array<
            ResponseOf<P> extends Array<infer T> ? T : never
        >;
    }

    private async send<P extends ApiPath>(apiPath: P, options: RequestOptions<P>, retried = false): Promise<Response> {
        const url = this.buildUrl(apiPath, options);
        const res = await this.fetchImpl(url, {
            headers: { Authorization: await this.tokens.authorizationHeader(), Accept: 'application/json, */*' }
        });
        if (res.status === 401 && !retried) {
            this.tokens.invalidate();
            return this.send(apiPath, options, true);
        }
        if (!res.ok) {
            const body = await res.text();
            throw new GarminApiError(`GET ${apiPath} failed with HTTP ${res.status}`, res.status, url, body);
        }
        return res;
    }

    private buildUrl(apiPath: string, { path, query }: RequestOptions<ApiPath>): string {
        const params = (path ?? {}) as Record<string, string | number>;
        const resolved = apiPath.replace(/\{(\w+)\}/g, (_, name: string) => {
            const value = params[name];
            if (value === undefined) throw new GarminConfigError(`Missing path parameter "${name}" for ${apiPath}`);
            return encodeURIComponent(String(value));
        });
        const search = new URLSearchParams();
        for (const [key, value] of Object.entries(query ?? {})) {
            if (value === undefined) continue;
            for (const item of Array.isArray(value) ? value : [value]) search.append(key, String(item));
        }
        const qs = search.toString();
        return `${this.baseUrl}${resolved}${qs ? `?${qs}` : ''}`;
    }
}
