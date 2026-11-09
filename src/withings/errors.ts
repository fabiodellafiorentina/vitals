export class WithingsError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'WithingsError';
    }
}

/** Withings answered with a non-zero status (or a non-2xx HTTP code). */
export class WithingsApiError extends WithingsError {
    constructor(
        message: string,
        readonly status: number,
        readonly action: string
    ) {
        super(message);
        this.name = 'WithingsApiError';
    }
}

/** Tokens are missing, revoked or expired for good: the user must reconnect. */
export class WithingsAuthError extends WithingsError {
    constructor(message = 'Withings authorization is no longer valid: reconnect Withings from the vitals page (Collegamenti).') {
        super(message);
        this.name = 'WithingsAuthError';
    }
}
