// Copied from ~/Projects/personal/garmin-connect-sdk (read-only Personal API part). Keep in sync.
export class GarminError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'GarminError';
    }
}

/** A non-2xx response from the Personal API. */
export class GarminApiError extends GarminError {
    constructor(
        message: string,
        readonly status: number,
        readonly url: string,
        readonly body: string
    ) {
        super(message);
        this.name = 'GarminApiError';
    }
}

/** Required configuration (API key or credentials) is missing. */
export class GarminConfigError extends GarminError {
    constructor(message: string) {
        super(message);
        this.name = 'GarminConfigError';
    }
}
