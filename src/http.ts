import type { Context } from "hono";

// Small HTTP helpers shared by the personal pages and the admin page.
// Any Hono context whose bindings include OAUTH_KV.
type C = Context<any>;

export function cookie(name: string, value: string, maxAge: number, sameSite: "Lax" | "Strict" = "Lax") {
	return `${name}=${value}; HttpOnly; Secure; Path=/; SameSite=${sameSite}; Max-Age=${maxAge}`;
}

export function readCookie(request: Request, name: string): string | null {
	for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
		const [key, ...rest] = part.trim().split("=");
		if (key === name) return rest.join("=");
	}
	return null;
}

/** State-changing requests must come from our own pages. */
export function sameOrigin(c: C) {
	if (c.req.header("Sec-Fetch-Site") === "same-origin") return true;
	return c.req.header("Origin") === new URL(c.req.url).origin;
}

// Guessing limits for invite codes, share codes and the admin password: at most MAX_FAILURES wrong attempts
// per IP in a 15-minute window. Every attempt is counted atomically in D1 *before* it is checked and given back
// only if it succeeds, so parallel requests can't slip past the limit (a KV read-then-write counter could).
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;
const ip = (c: C) => c.req.header("CF-Connecting-IP") ?? "unknown";

/** Counts an attempt. False when the IP is over the limit: refuse without checking anything. */
export async function beginAttempt(c: C): Promise<boolean> {
	const now = Date.now();
	const db: D1Database = c.env.DB;
	const [, row] = await db.batch<{ failures: number }>([
		db.prepare("DELETE FROM login_failures WHERE reset_at <= ?").bind(now),
		db
			.prepare(
				"INSERT INTO login_failures (ip, failures, reset_at) VALUES (?, 1, ?) " +
					"ON CONFLICT (ip) DO UPDATE SET failures = failures + 1 RETURNING failures",
			)
			.bind(ip(c), now + WINDOW_MS),
	]);
	return (row.results[0]?.failures ?? 0) <= MAX_FAILURES;
}

/** The attempt was right: it doesn't count as a failure. */
export async function attemptSucceeded(c: C): Promise<void> {
	await (c.env.DB as D1Database).prepare("UPDATE login_failures SET failures = MAX(failures - 1, 0) WHERE ip = ?").bind(ip(c)).run();
}


// Admin session (see admin/routes.ts) and the "open as user" session started from it.
export const ADMIN_COOKIE = "__Host-VITALS_ADMIN";
export const ADMIN_SESSION_PREFIX = "admin:session:";
export const AS_USER_COOKIE = "__Host-VITALS_AS";
export const AS_USER_TTL = 3600;
