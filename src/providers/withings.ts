import { TokenStore, WithingsClient, WithingsOAuth } from "../withings/client";
import { registerReadTools } from "../withings/tools";
import type { Provider, ServiceContext } from "./types";

// Tokens stay in KV (withings:token:<withings user id>), managed by the Withings client with its own refresh
// logic: the connection row only holds the Withings user id. App credentials: /admin → Servizi.
const oauth = (ctx: ServiceContext) => new WithingsOAuth(ctx.settings.clientId, ctx.settings.clientSecret);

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
			await new TokenStore(ctx.env.OAUTH_KV).put(tokens);
			return { externalId: tokens.userId };
		},
	},
	client: (ctx, connection) => new WithingsClient(connection.externalId!, oauth(ctx), new TokenStore(ctx.env.OAUTH_KV)),
	registerTools: registerReadTools,
	async disconnect(ctx, connection) {
		if (connection.externalId) await new TokenStore(ctx.env.OAUTH_KV).delete(connection.externalId);
	},
};
