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

const FAIL_PREFIX = "login:fail:";
const MAX_FAILURES = 10;
const ip = (c: C) => c.req.header("CF-Connecting-IP") ?? "unknown";
export async function tooManyFailures(c: C) {
	return Number((await c.env.OAUTH_KV.get(FAIL_PREFIX + ip(c))) ?? 0) >= MAX_FAILURES;
}
export async function recordFailure(c: C) {
	const n = Number((await c.env.OAUTH_KV.get(FAIL_PREFIX + ip(c))) ?? 0) + 1;
	await c.env.OAUTH_KV.put(FAIL_PREFIX + ip(c), String(n), { expirationTtl: 15 * 60 });
}


// Admin session (see admin/routes.ts) and the "open as user" session started from it.
export const ADMIN_COOKIE = "__Host-VITALS_ADMIN";
export const ADMIN_SESSION_PREFIX = "admin:session:";
export const AS_USER_COOKIE = "__Host-VITALS_AS";
export const AS_USER_TTL = 3600;
