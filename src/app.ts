import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { Hono, type Context } from "hono";
import { ICON_PNG_32, ICON_PNG_180, ICON_PNG_512, ICON_SVG } from "./assets";
import { ConnectionStore } from "./connections";
import { isIsoDate, today } from "./plans/dates";
import { PlanStore } from "./plans/store";
import { authorizePage, dashboardPage, loginPage, messagePage } from "./ui";
import { ShareError, ShareStore } from "./shares";
import { fullName, nameVariants, UserStore, type ProfileInput } from "./users";
import { callbackPath, provider, PROVIDERS, type Provider, type ServiceContext } from "./providers";
import { ServiceStore } from "./services";
import { OAuthError } from "./workers-oauth-utils";
import { normalizeCode, PLAN_TYPES, type Props } from "./utils";
import { ADMIN_SESSION_PREFIX, AS_USER_COOKIE, attemptSucceeded, beginAttempt, cookie, readCookie, sameOrigin } from "./http";
import { admin } from "./admin/routes";

type Bindings = Env & { OAUTH_PROVIDER: OAuthHelpers };
type C = Context<{ Bindings: Bindings }>;
const app = new Hono<{ Bindings: Bindings }>();

/*
 * Routes
 *   GET  /                      personal page (login form with the invite code if not signed in)
 *   POST /login, /logout
 *   GET/POST /authorize         MCP connector login: "connect as <name>" if signed in, else the invite code
 *   POST /profile               name, other names, birth date, email, notes
 *   POST /connect/<id>           API-key services (key in the form)
 *   GET  /connect/<id> -> service -> GET <callback>   OAuth services (callback: /connect/<id>/callback or the provider's own)
 *   POST /connect/<id>/remove
 *   GET/POST /api/plans, DELETE /api/plans/:id, GET /plans/:id/pdf|text
 * Static (public/, served before the Worker): /app.js, /extract.js, /vendor/pdf*.mjs
 */

const users = (c: C) => new UserStore(c.env.DB);

/** Invite code -> user id, or null. Call beginAttempt first: a right code gives the attempt back. */
async function checkCode(c: C, input: string): Promise<{ userId: string; invite: string } | null> {
	const invite = normalizeCode(input);
	const userId = invite.length >= 8 ? await users(c).userIdForCode(invite) : null;
	if (!userId) return null;
	await attemptSucceeded(c);
	return { userId, invite };
}

// --- Sessions (KV) -------------------------------------------------------------

const SESSION_COOKIE = "__Host-VITALS";
const SESSION_PREFIX = "session:";
const SESSION_TTL = 30 * 86_400;
/** A person's own session, or the admin "opening" their page (no invite code, `admin: true`). */
type Session = { userId: string; invite?: string; admin?: boolean; adminSession?: string };

/** The admin's "open as" session, valid while the admin session that created it lasts. */
async function adminAsSession(c: C): Promise<Session | null> {
	const id = readCookie(c.req.raw, AS_USER_COOKIE);
	if (!id) return null;
	const s = await c.env.OAUTH_KV.get<Session>(SESSION_PREFIX + id, "json");
	if (!s?.admin || !s.adminSession) return null;
	if ((await c.env.OAUTH_KV.get(ADMIN_SESSION_PREFIX + s.adminSession)) !== "1") return null;
	return (await users(c).get(s.userId)) ? s : null;
}

/**
 * The signed-in user, if the session exists and its invite code hasn't been revoked.
 * With `asAdmin`, the admin's "open as" session wins (personal pages); MCP login never accepts it.
 */
async function session(c: C, asAdmin = true): Promise<Session | null> {
	if (asAdmin) {
		const a = await adminAsSession(c);
		if (a) return a;
	}
	const id = readCookie(c.req.raw, SESSION_COOKIE);
	if (!id) return null;
	const s = await c.env.OAUTH_KV.get<Session>(SESSION_PREFIX + id, "json");
	if (!s?.invite || s.admin) return null;
	if (!(await users(c).hasCode(s.userId, s.invite))) return null;
	c.executionCtx.waitUntil(users(c).touch(s.userId));
	return s;
}

async function startSession(c: C, s: { userId: string; invite: string }, location: string) {
	const id = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
	await c.env.OAUTH_KV.put(SESSION_PREFIX + id, JSON.stringify(s), { expirationTtl: SESSION_TTL });
	return new Response(null, { status: 303, headers: { Location: location, "Set-Cookie": cookie(SESSION_COOKIE, id, SESSION_TTL) } });
}

/** Wraps a handler that needs a signed-in user (and same-origin for anything but GET). */
function withUser(fn: (c: C, s: Session) => Promise<Response> | Response, api = false) {
	return async (c: C) => {
		const s = await session(c);
		if (!s) return api ? c.json({ error: "Sessione scaduta: ricarica la pagina e accedi." }, 401) : c.redirect("/");
		if (c.req.method !== "GET" && !sameOrigin(c)) return api ? c.json({ error: "Forbidden" }, 403) : c.text("Forbidden", 403);
		return fn(c, s);
	};
}

const back = (c: C, key: string, anchor: string, kind: "ok" | "err" = "ok") => c.redirect(`/?${kind}=${key}#${anchor}`, 303);

// --- Personal page -------------------------------------------------------------

app.get("/", async (c) => {
	const s = await session(c);
	if (!s) return loginPage({});
	const user = await users(c).get(s.userId);
	if (!user) return messagePage("Utente non trovato", "Il tuo profilo è stato cancellato.", 404);
	const sh = shares(c);
	const [pending, viewers, owners, linked] = await Promise.all([
		sh.pendingCode(s.userId),
		sh.viewersOf(s.userId),
		sh.ownersFor(s.userId),
		connections(c).list(s.userId),
	]);
	const services = (await new ServiceStore(c.env).available()).map((x) => x.provider);
	return dashboardPage({
		user,
		asAdmin: !!s.admin,
		connections: linked,
		services,
		flashProvider: provider(c.req.query("p") ?? ""),
		sharing: { pending, viewers, owners },
		mcpUrl: c.env.MCP_RESOURCE,
		ok: c.req.query("ok"),
		err: c.req.query("err"),
		config: {
			today: today(c.env.TIME_ZONE),
			names: nameVariants(user),
		},
	});
});

app.post("/login", async (c) => {
	if (!sameOrigin(c)) return c.text("Forbidden", 403);
	if (!(await beginAttempt(c))) return loginPage({ error: "Troppi tentativi: riprova tra 15 minuti." }, 429);
	const form = await c.req.raw.formData();
	const found = await checkCode(c, String(form.get("code") ?? ""));
	if (!found) return loginPage({ error: "Codice non valido." }, 401);
	return startSession(c, found, "/");
});

app.post("/logout", async (c) => {
	if (!sameOrigin(c)) return c.text("Forbidden", 403);
	// In the admin view, "Esci" closes the view and goes back to /admin; the admin's own session stays.
	const as = readCookie(c.req.raw, AS_USER_COOKIE);
	if (as) {
		await c.env.OAUTH_KV.delete(SESSION_PREFIX + as);
		return new Response(null, { status: 303, headers: { Location: "/admin", "Set-Cookie": cookie(AS_USER_COOKIE, "", 0) } });
	}
	const id = readCookie(c.req.raw, SESSION_COOKIE);
	if (id) await c.env.OAUTH_KV.delete(SESSION_PREFIX + id);
	return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": cookie(SESSION_COOKIE, "", 0) } });
});

// --- MCP connector login ---------------------------------------------------------

const STATE_PREFIX = "oauth:state:";
const LOGIN_TTL_SECONDS = 15 * 60;
const CSRF_COOKIE = "__Host-VITALS_CSRF";

async function renderAuthorize(c: C, state: string, opts: { error?: string; status?: number } = {}) {
	const s = await session(c, false);
	const user = s ? await users(c).get(s.userId) : null;
	const csrf = crypto.randomUUID();
	return authorizePage(
		{ state, csrf, error: opts.error, signedInAs: user ? fullName(user) : undefined },
		opts.status ?? 200,
		{ "Set-Cookie": cookie(CSRF_COOKIE, csrf, LOGIN_TTL_SECONDS) },
	);
}

app.get("/authorize", async (c) => {
	const oauthReqInfo = await c.env.OAUTH_PROVIDER.parseAuthRequest(c.req.raw);
	if (!oauthReqInfo.clientId) return c.text("Invalid request", 400);
	const state = crypto.randomUUID();
	await c.env.OAUTH_KV.put(STATE_PREFIX + state, JSON.stringify(oauthReqInfo), { expirationTtl: LOGIN_TTL_SECONDS });
	return renderAuthorize(c, state);
});

app.post("/authorize", async (c) => {
	try {
		const form = await c.req.raw.formData();
		const state = String(form.get("state") ?? "");
		const oauthReqInfo = state ? await c.env.OAUTH_KV.get<AuthRequest>(STATE_PREFIX + state, "json") : null;
		if (!oauthReqInfo) return messagePage("Sessione scaduta", "Torna in Claude e ricollega il connettore.", 400);
		const retry = (error: string) => renderAuthorize(c, state, { error, status: 400 });

		const csrfCookie = readCookie(c.req.raw, CSRF_COOKIE);
		if (!csrfCookie || String(form.get("csrf_token") ?? "") !== csrfCookie) {
			return retry("La pagina è rimasta aperta troppo a lungo: riprova.");
		}

		// Either the person is signed in on this browser, or they type their code.
		let who: Session | null = null;
		if (form.get("use_session") === "1") {
			who = await session(c, false);
			if (!who?.invite) return retry("Sessione scaduta: inserisci il codice.");
		} else {
			if (!(await beginAttempt(c))) return retry("Troppi tentativi: riprova tra 15 minuti.");
			who = await checkCode(c, String(form.get("code") ?? ""));
			if (!who) return retry("Codice non valido.");
		}
		await c.env.OAUTH_KV.delete(STATE_PREFIX + state);

		const { redirectTo } = await c.env.OAUTH_PROVIDER.completeAuthorization({
			request: oauthReqInfo,
			userId: who.userId,
			metadata: { userId: who.userId },
			scope: oauthReqInfo.scope,
			props: { userId: who.userId, invite: who.invite! } satisfies Props,
		});
		return new Response(null, { status: 302, headers: { Location: redirectTo, "Set-Cookie": cookie(CSRF_COOKIE, "", 0) } });
	} catch (error: any) {
		if (error instanceof OAuthError) return error.toResponse();
		console.error("POST /authorize error:", error);
		return messagePage("Errore", "Qualcosa è andato storto. Riprova tra poco.", 500);
	}
});

// --- Profile -------------------------------------------------------------------

app.post(
	"/profile",
	withUser(async (c, s) => {
		const f = await c.req.raw.formData();
		const get = (k: string, max: number) => String(f.get(k) ?? "").trim().slice(0, max) || null;
		const p: ProfileInput = {
			firstName: get("firstName", 80) ?? "",
			lastName: get("lastName", 80),
			otherNames: get("otherNames", 300),
			birthDate: get("birthDate", 10),
			email: get("email", 200),
			notes: get("notes", 1000),
		};
		if (!p.firstName) return back(c, "name_required", "profilo", "err");
		if (p.birthDate && !isIsoDate(p.birthDate)) return back(c, "bad_date", "profilo", "err");
		if (p.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email)) return back(c, "bad_email", "profilo", "err");
		await users(c).updateProfile(s.userId, p);
		return back(c, "profile", "profilo");
	}),
);

// --- Linked services (connector registry, see src/providers) -----------------------------

const connections = (c: C) => new ConnectionStore(c.env.DB, c.env.VITALS_SECRET);
const CONNECT_STATE_PREFIX = "connect:state:";
const CONNECT_STATE_COOKIE = "__Host-VITALS_CONNECT";
const callbackUrl = (c: C, p: Provider) => new URL(callbackPath(p), c.req.url).href;
/** Back to the Collegamenti section with a message about provider `p`. */
const backTo = (c: C, p: Provider, key: string, kind: "ok" | "err" = "ok") => c.redirect(`/?${kind}=${key}&p=${p.id}#collegamenti`, 303);
/** The service's context if it is enabled and configured (admin → Servizi), else null. */
async function serviceContext(c: C, p: Provider): Promise<ServiceContext | null> {
	const state = await new ServiceStore(c.env).get(p.id);
	return state?.available ? { env: c.env, settings: state.settings } : null;
}

for (const p of PROVIDERS) {
	if (p.auth.kind === "apiKey") {
		const auth = p.auth;
		app.post(
			`/connect/${p.id}`,
			withUser(async (c, s) => {
				const ctx = await serviceContext(c, p);
				if (!ctx) return backTo(c, p, "unavailable", "err");
				const key = String((await c.req.raw.formData()).get("apiKey") ?? "").trim();
				if (!key) return backTo(c, p, "empty", "err");
				try {
					await auth.verify(ctx, key);
				} catch (err) {
					console.warn(`${p.id} key rejected`, err instanceof Error ? err.message : err);
					return backTo(c, p, "rejected", "err");
				}
				await connections(c).set(s.userId, p.id, { secret: key });
				return backTo(c, p, "connected");
			}),
		);
	} else {
		const auth = p.auth;
		app.get(
			`/connect/${p.id}`,
			withUser(async (c, s) => {
				const ctx = await serviceContext(c, p);
				if (!ctx) return backTo(c, p, "unavailable", "err");
				const state = crypto.randomUUID();
				await c.env.OAUTH_KV.put(CONNECT_STATE_PREFIX + state, JSON.stringify({ userId: s.userId, provider: p.id }), {
					expirationTtl: LOGIN_TTL_SECONDS,
				});
				return new Response(null, {
					status: 302,
					headers: { Location: auth.authorizeUrl(ctx, callbackUrl(c, p), state), "Set-Cookie": cookie(CONNECT_STATE_COOKIE, state, LOGIN_TTL_SECONDS) },
				});
			}),
		);
		app.get(callbackPath(p), async (c) => {
			const s = await session(c);
			if (!s) return c.redirect("/");
			const state = c.req.query("state") ?? "";
			const code = c.req.query("code");
			const saved = state ? await c.env.OAUTH_KV.get<{ userId: string; provider: string }>(CONNECT_STATE_PREFIX + state, "json") : null;
			await c.env.OAUTH_KV.delete(CONNECT_STATE_PREFIX + state);
			// State must match this browser (cookie), this user and this service.
			if (!state || readCookie(c.req.raw, CONNECT_STATE_COOKIE) !== state || saved?.userId !== s.userId || saved.provider !== p.id) {
				return backTo(c, p, "failed", "err");
			}
			if (!code) return backTo(c, p, "denied", "err");
			const ctx = await serviceContext(c, p);
			if (!ctx) return backTo(c, p, "unavailable", "err");
			try {
				await connections(c).set(s.userId, p.id, await auth.exchange(ctx, code, callbackUrl(c, p)));
			} catch (err) {
				console.error(`${p.id} callback error:`, err);
				return backTo(c, p, "failed", "err");
			}
			const res = backTo(c, p, "connected");
			res.headers.append("Set-Cookie", cookie(CONNECT_STATE_COOKIE, "", 0));
			return res;
		});
	}

	app.post(
		`/connect/${p.id}/remove`,
		withUser(async (c, s) => {
			const conn = await connections(c).get(s.userId, p.id);
			if (conn) {
				// Cleanup with the service's settings even if it has been switched off since.
				const state = await new ServiceStore(c.env).get(p.id);
				await p.disconnect?.({ env: c.env, settings: state?.settings ?? {} }, conn);
				await connections(c).remove(s.userId, p.id);
			}
			return backTo(c, p, "removed");
		}),
	);
}

// --- Sharing (read-only, owner -> viewer) ----------------------------------------------

const shares = (c: C) => new ShareStore(c.env.DB);

app.post(
	"/share/code",
	withUser(async (c, s) => {
		await shares(c).createCode(s.userId);
		return back(c, "share_code", "condivisione");
	}),
);

app.post(
	"/share/code/cancel",
	withUser(async (c, s) => {
		await shares(c).cancelCode(s.userId);
		return back(c, "share_code_cancelled", "condivisione");
	}),
);

app.post(
	"/share/redeem",
	withUser(async (c, s) => {
		if (!(await beginAttempt(c))) return back(c, "too_many", "condivisione", "err");
		try {
			await shares(c).redeem(s.userId, String((await c.req.raw.formData()).get("code") ?? ""));
			await attemptSucceeded(c);
			return back(c, "share_added", "condivisione");
		} catch (err) {
			if (!(err instanceof ShareError)) throw err;
			// Your own code is a right code, not a guess.
			if (err.message === "self") {
				await attemptSucceeded(c);
				return back(c, "share_self", "condivisione", "err");
			}
			return back(c, "share_bad", "condivisione", "err");
		}
	}),
);

// Either side can end a share: the owner revokes it, the viewer stops reading.
app.post(
	"/share/remove",
	withUser(async (c, s) => {
		const f = await c.req.raw.formData();
		try {
			await shares(c).remove(s.userId, String(f.get("owner") ?? ""), String(f.get("viewer") ?? ""));
		} catch (err) {
			if (err instanceof ShareError) return c.text("Forbidden", 403);
			throw err;
		}
		return back(c, "share_removed", "condivisione");
	}),
);

// --- Documents -----------------------------------------------------------------

const plans = (c: C, s: Session) => new PlanStore(c.env.DB, c.env.FILES, s.userId);
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 500_000;

app.get("/api/plans", withUser(async (c, s) => c.json(await plans(c, s).list()), true));

app.post(
	"/api/plans",
	withUser(async (c, s) => {
		const form = await c.req.raw.formData();
		const file = form.get("file");
		const text = String(form.get("text") ?? "");
		let meta: any;
		try {
			meta = JSON.parse(String(form.get("meta") ?? ""));
		} catch {
			return c.json({ error: "Dati non validi." }, 400);
		}
		const problems: string[] = [];
		if (!(file instanceof File) || file.size === 0) problems.push("Manca il file PDF.");
		else if (file.size > MAX_PDF_BYTES) problems.push("Il PDF supera i 20 MB.");
		if (!PLAN_TYPES.includes(meta?.type)) problems.push("Scegli se è un allenamento o una dieta.");
		const title = String(meta?.title ?? "").trim();
		if (!title || title.length > 200) problems.push("Il titolo è obbligatorio (max 200 caratteri).");
		if (!isIsoDate(meta?.validFrom)) problems.push("Data di inizio non valida.");
		if (meta?.validTo != null && meta.validTo !== "" && (!isIsoDate(meta.validTo) || meta.validTo < meta.validFrom)) {
			problems.push("Data di fine non valida (deve essere dopo l'inizio).");
		}
		if (text.trim().length < 20) problems.push("Il testo estratto è vuoto: il PDF potrebbe essere una scansione.");
		if (text.length > MAX_TEXT_CHARS) problems.push("Testo troppo lungo.");
		if (problems.length) return c.json({ error: problems.join(" ") }, 400);

		const pdf = await (file as File).arrayBuffer();
		if (new TextDecoder().decode(pdf.slice(0, 5)) !== "%PDF-") return c.json({ error: "Il file non è un PDF." }, 400);
		const created = await plans(c, s).create(
			{
				type: meta.type,
				title,
				author: String(meta.author ?? "").trim().slice(0, 200) || null,
				validFrom: meta.validFrom,
				validTo: meta.validTo || null,
				notes: String(meta.notes ?? "").trim().slice(0, 2000) || null,
				fileName: (file as File).name.slice(0, 200) || "piano.pdf",
				pages: Number.isInteger(meta.pages) ? meta.pages : null,
			},
			text,
			pdf,
		);
		return c.json(created, 201);
	}, true),
);

app.delete(
	"/api/plans/:id",
	withUser(async (c, s) => {
		const ok = await plans(c, s).delete(c.req.param("id") ?? "");
		return ok ? c.body(null, 204) : c.json({ error: "Documento non trovato." }, 404);
	}, true),
);

app.get(
	"/plans/:id/pdf",
	withUser(async (c, s) => {
		const f = await plans(c, s).file(c.req.param("id") ?? "");
		if (!f) return c.text("Non trovato", 404);
		return new Response(f.body.body, {
			headers: {
				"Content-Type": "application/pdf",
				"Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
				"Cache-Control": "private, no-store",
			},
		});
	}),
);

app.get(
	"/plans/:id/text",
	withUser(async (c, s) => {
		const plan = await plans(c, s).get(c.req.param("id") ?? "");
		if (!plan) return c.text("Non trovato", 404);
		return new Response(plan.text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
	}),
);

// --- User management (/admin, own password) ------------------------------------------

app.route("/admin", admin);

// --- Icons ---------------------------------------------------------------------

const ICON_CACHE = "public, max-age=86400";
const png = (data: Uint8Array) => () => new Response(data, { headers: { "Content-Type": "image/png", "Cache-Control": ICON_CACHE } });
app.get("/favicon.ico", png(ICON_PNG_32));
app.get("/icon-180.png", png(ICON_PNG_180));
app.get("/apple-touch-icon.png", png(ICON_PNG_180));
app.get("/icon-512.png", png(ICON_PNG_512));
app.get("/favicon.svg", () => new Response(ICON_SVG, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": ICON_CACHE } }));

export { app as App };
