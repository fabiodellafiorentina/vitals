import { ConnectionStore, type Connection } from "../connections";
import { WithingsClient, WithingsOAuth, type TokenSet, type TokenStore } from "../withings/client";
import { registerReadTools } from "../withings/tools";
import type { Provider, ServiceContext } from "./types";

// Tokens are the connection secret: JSON, encrypted in D1 with the rest of the connection, one row per vitals user.
// Rotated tokens are saved back through `save`. App credentials: /admin → Servizi.
const oauth = (ctx: ServiceContext) => new WithingsOAuth(ctx.settings.clientId, ctx.settings.clientSecret);

/** Before the tokens moved into the connection row they were in KV, in clear, under the Withings user id. */
export const LEGACY_PREFIX = "withings:token:";

/** Deletes the legacy KV tokens, unless another vitals user is linked to the same Withings account and still needs them. */
async function dropLegacy(env: Env, conn: Connection) {
	if (!conn.externalId) return;
	const others = await env.DB.prepare("SELECT 1 FROM connections WHERE provider = 'withings' AND external_id = ? AND user_id != ? AND secret IS NULL")
		.bind(conn.externalId, conn.userId)
		.first();
	if (!others) await env.OAUTH_KV.delete(LEGACY_PREFIX + conn.externalId);
}

/** The tokens of one connection, re-read from D1 on every get (another isolate may have rotated them). */
export function connectionTokens(env: Env, conn: Connection, save: (secret: string) => Promise<void>): TokenStore {
	const connections = new ConnectionStore(env.DB, env.VITALS_SECRET);
	return {
		async get() {
			const secret = (await connections.get(conn.userId, "withings"))?.secret;
			if (secret) return JSON.parse(secret) as TokenSet;
			// Not migrated yet: move the legacy KV tokens into the connection, encrypted.
			if (!conn.externalId) return null;
			const legacy = await env.OAUTH_KV.get<TokenSet>(LEGACY_PREFIX + conn.externalId, "json");
			if (!legacy) return null;
			await save(JSON.stringify(legacy));
			await dropLegacy(env, conn);
			return legacy;
		},
		put: (_key, tokens) => save(JSON.stringify(tokens)),
	};
}

export const withings: Provider<WithingsClient> = {
	id: "withings",
	label: "Withings",
	description: "Bilancia: peso e composizione corporea (grasso, muscoli, acqua, ossa…).",
	toolPrefix: "withings_",
	summary: "withings_* = Withings smart scale (weight and body composition)",
	settings: [
		{ key: "clientId", label: "Client ID", env: "WITHINGS_CLIENT_ID", help: "Dalla tua app su developer.withings.com (Dashboard)." },
		{ key: "clientSecret", label: "Client Secret", secret: true, env: "WITHINGS_CLIENT_SECRET" },
	],
	auth: {
		kind: "oauth",
		// Registered on developer.withings.com before the registry existed: keep it.
		callbackPath: "/withings/callback",
		authorizeUrl: (ctx, redirectUri, state) => oauth(ctx).authorizeUrl(redirectUri, state),
		async exchange(ctx, code, redirectUri) {
			const tokens = await oauth(ctx).exchangeCode(code, redirectUri);
			return { externalId: tokens.userId, secret: JSON.stringify(tokens) };
		},
	},
	// Keyed by the vitals user: two people linked to the same Withings account keep separate tokens.
	client: (ctx, conn, save) => new WithingsClient(conn.userId, oauth(ctx), connectionTokens(ctx.env, conn, save), ctx.env.TIME_ZONE),
	registerTools: registerReadTools,
	async disconnect(ctx, conn) {
		await dropLegacy(ctx.env, conn);
	},
};
