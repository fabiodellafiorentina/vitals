import { Hono, type Context } from "hono";
import { ADMIN_COOKIE, ADMIN_SESSION_PREFIX, AS_USER_COOKIE, AS_USER_TTL, attemptSucceeded, beginAttempt, cookie, readCookie, sameOrigin } from "../http";
import { callbackPath, PROVIDERS } from "../providers";
import { ServiceStore } from "../services";
import { adminLoginPage, adminPage } from "../ui";
import { AccountError, Accounts } from "./accounts";

/*
 * User management, mounted at /admin. Separate password (ADMIN_PASSWORD), separate session (12 h, SameSite=Strict).
 *   GET  /admin                    page (login form if not signed in)
 *   POST /admin/login, /admin/logout
 *   GET  /admin/api/users          list
 *   POST /admin/api/users          { firstName, lastName?, id? } -> { id, code }
 *   POST /admin/api/users/:id/code     new code (also re-enables a revoked user)
 *   POST /admin/api/users/:id/revoke
 *   DELETE /admin/api/users/:id    { confirm: "<first name>" }
 *   POST /admin/users/:id/open     opens the person's page as them (1 h, ends with the admin session)
 *   GET  /admin/api/services       services of the registry: switch, settings (secrets never returned), callback URL
 *   PUT  /admin/api/services/:id   { enabled?, values?: { key: value }, clear?: [key] }
 */

type C = Context<{ Bindings: Env }>;
export const admin = new Hono<{ Bindings: Env }>();

const SESSION_COOKIE = ADMIN_COOKIE;
const SESSION_PREFIX = ADMIN_SESSION_PREFIX;
const SESSION_TTL = 12 * 3600;
const enc = new TextEncoder();

async function equalSecret(a: string, b: string) {
	const [ha, hb] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
	return crypto.subtle.timingSafeEqual(ha, hb);
}

async function isAdmin(c: C) {
	const id = readCookie(c.req.raw, SESSION_COOKIE);
	return !!id && !!c.env.ADMIN_PASSWORD && (await c.env.OAUTH_KV.get(SESSION_PREFIX + id)) === "1";
}

admin.get("/", async (c) => {
	if (!(await isAdmin(c))) return adminLoginPage({});
	return adminPage({
		baseUrl: new URL("/", c.env.MCP_RESOURCE).href,
		mcpUrl: c.env.MCP_RESOURCE,
		providers: PROVIDERS.map((p) => ({ id: p.id, label: p.label })),
	});
});

admin.post("/login", async (c) => {
	if (!sameOrigin(c)) return c.text("Forbidden", 403);
	if (!(await beginAttempt(c))) return adminLoginPage({ error: "Troppi tentativi: riprova tra 15 minuti." }, 429);
	const password = String((await c.req.raw.formData()).get("password") ?? "");
	if (!c.env.ADMIN_PASSWORD || !(await equalSecret(password, c.env.ADMIN_PASSWORD))) {
		return adminLoginPage({ error: "Password errata." }, 401);
	}
	await attemptSucceeded(c);
	const id = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
	await c.env.OAUTH_KV.put(SESSION_PREFIX + id, "1", { expirationTtl: SESSION_TTL });
	return new Response(null, { status: 303, headers: { Location: "/admin", "Set-Cookie": cookie(SESSION_COOKIE, id, SESSION_TTL, "Strict") } });
});

admin.post("/logout", async (c) => {
	if (!sameOrigin(c)) return c.text("Forbidden", 403);
	const id = readCookie(c.req.raw, SESSION_COOKIE);
	if (id) await c.env.OAUTH_KV.delete(SESSION_PREFIX + id);
	return new Response(null, { status: 303, headers: { Location: "/admin", "Set-Cookie": cookie(SESSION_COOKIE, "", 0, "Strict") } });
});

// "Open as": a separate cookie, so the admin's own personal-page session is kept. Full access, by design;
// it doesn't update the person's last-seen and can't connect Claude in their name (see app.ts).
admin.post("/users/:id/open", async (c) => {
	if (!sameOrigin(c)) return c.text("Forbidden", 403);
	const adminSession = readCookie(c.req.raw, SESSION_COOKIE);
	if (!adminSession || !(await isAdmin(c))) return c.redirect("/admin", 303);
	const id = c.req.param("id");
	if (!(await c.env.DB.prepare("SELECT 1 FROM users WHERE id = ?").bind(id).first())) return c.text("Utente non trovato", 404);
	const sid = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
	await c.env.OAUTH_KV.put("session:" + sid, JSON.stringify({ userId: id, admin: true, adminSession }), { expirationTtl: AS_USER_TTL });
	return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": cookie(AS_USER_COOKIE, sid, AS_USER_TTL) } });
});

admin.use("/api/*", async (c, next) => {
	if (!(await isAdmin(c))) return c.json({ error: "Sessione scaduta: ricarica la pagina e accedi." }, 401);
	if (c.req.method !== "GET" && !sameOrigin(c)) return c.json({ error: "Forbidden" }, 403);
	await next();
});

// Expected problems (duplicate id, unknown user...) come back as a readable message.
admin.onError((err, c) => {
	if (err instanceof AccountError) return c.json({ error: err.message }, 400);
	console.error("admin error:", err);
	return c.json({ error: "Errore interno, riprova." }, 500);
});

const accounts = (c: C) => new Accounts(c.env);
const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

admin.get("/api/users", async (c) => c.json(await accounts(c).list()));

admin.post("/api/users", async (c) => {
	const body = await c.req.json<{ firstName?: string; lastName?: string; id?: string }>().catch(() => ({}) as any);
	const firstName = clean(body.firstName, 80);
	if (!firstName) return c.json({ error: "Il nome è obbligatorio." }, 400);
	const created = await accounts(c).create(firstName, clean(body.lastName, 80) || null, clean(body.id, 40).toLowerCase() || undefined);
	return c.json(created, 201);
});

admin.get("/api/services", async (c) => {
	const states = await new ServiceStore(c.env).all();
	return c.json(
		states.map((st) => {
			const p = st.provider;
			return {
				id: p.id,
				label: p.label,
				description: p.description,
				kind: p.auth.kind,
				callbackUrl: p.auth.kind === "oauth" ? new URL(callbackPath(p), c.env.MCP_RESOURCE).href : null,
				enabled: st.enabled,
				configured: st.configured,
				available: st.available,
				fields: (p.settings ?? []).map((f) => ({
					key: f.key,
					label: f.label,
					help: f.help ?? null,
					secret: !!f.secret,
					optional: !!f.optional,
					set: !!st.settings[f.key],
					source: st.source[f.key] ?? null,
					// Secrets never leave the server.
					value: f.secret ? null : (st.settings[f.key] ?? ""),
				})),
			};
		}),
	);
});

admin.put("/api/services/:id", async (c) => {
	const body = await c.req.json<{ enabled?: boolean; values?: Record<string, string>; clear?: string[] }>().catch(() => ({}) as any);
	const values = Object.fromEntries(Object.entries(body.values ?? {}).map(([k, v]) => [k, String(v ?? "").slice(0, 2000)]));
	await new ServiceStore(c.env).update(c.req.param("id"), {
		enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
		values,
		clear: Array.isArray(body.clear) ? body.clear.map(String) : [],
	});
	return c.body(null, 204);
});

admin.post("/api/users/:id/code", async (c) => c.json({ code: await accounts(c).issueCode(c.req.param("id")) }));

admin.post("/api/users/:id/revoke", async (c) => {
	await accounts(c).revoke(c.req.param("id"));
	return c.body(null, 204);
});

admin.delete("/api/users/:id", async (c) => {
	const id = c.req.param("id");
	const body = await c.req.json<{ confirm?: string }>().catch(() => ({}) as any);
	const user = (await accounts(c).list()).find((u) => u.id === id);
	if (!user) return c.json({ error: "Utente non trovato." }, 404);
	// Typed confirmation: the person's first name (case-insensitive).
	if (clean(body.confirm, 80).toLowerCase() !== user.firstName.toLowerCase()) {
		return c.json({ error: `Per eliminare scrivi esattamente "${user.firstName}".` }, 400);
	}
	await accounts(c).delete(id);
	return c.body(null, 204);
});
