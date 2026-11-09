import type { McpServer } from "@modelcontextprotocol/server";
import type { Connection } from "../connections";

/**
 * Passed to every provider hook: the Worker env (bindings) and the service's settings, already resolved
 * (values entered in the admin page, else the Worker secret named in the field's `env`).
 */
export type ServiceContext = { env: Env; settings: Record<string, string> };

/** A setting the admin fills in for the whole service (e.g. OAuth Client ID/Secret), shown in /admin → Servizi. */
export type SettingField = {
	key: string;
	label: string;
	/** Never shown back in the page: only "set" / "replace". */
	secret?: boolean;
	/** Not required for the service to be usable. */
	optional?: boolean;
	/** One line of help in the admin page. */
	help?: string;
	/** Worker secret used when the admin page has no value (e.g. "WITHINGS_CLIENT_ID"). */
	env?: string;
};

/**
 * A data source a person can link from their page (Collegamenti) and that Claude reads through tools.
 * To add one: write src/providers/<id>.ts exporting a Provider and add it to PROVIDERS in index.ts.
 * App credentials go in `settings` and are entered in /admin → Servizi (no secrets, no redeploy).
 * Page, MCP tools, sharing, admin and CLI pick it up from the registry.
 */
export interface Provider<Client = unknown> {
	/** Stable id: stored in the database and used in URLs. Never change it once people have connected. */
	id: string;
	/** Shown on the page and to Claude, e.g. "Garmin Connect". */
	label: string;
	/** One line for the page: what data Claude will be able to read. */
	description: string;
	/** Prefix of the MCP tool names, e.g. "garmin_". */
	toolPrefix: string;
	/** One line for Claude (server instructions): what the tools cover. */
	summary: string;
	/** App-level settings for the admin page. Missing required values = service not available. */
	settings?: SettingField[];

	auth: ApiKeyAuth | OAuthAuth;

	/** Builds the API client for a connected person. `save` persists a new secret (e.g. rotated tokens). */
	client(ctx: ServiceContext, connection: Connection, save: (secret: string) => Promise<void>): Client | Promise<Client>;

	/** Registers the read-only tools (names without prefix: the registry adds it, plus the `person` argument). */
	registerTools(server: McpServer, client: () => Client): void;

	/** Cleanup when the person disconnects or is deleted (e.g. tokens stored outside the connection row). */
	disconnect?(ctx: ServiceContext, connection: Connection): Promise<void>;
}

/** The person pastes a key; it is checked, then stored encrypted as the connection secret. */
export type ApiKeyAuth = {
	kind: "apiKey";
	/** Input placeholder, e.g. "Personal API key". */
	placeholder: string;
	/** Where the person gets the key. */
	help?: { url: string; label: string; note?: string };
	/** Throws if the key doesn't work. */
	verify(ctx: ServiceContext, key: string): Promise<void>;
};

/** The person is sent to the service to authorize vitals (OAuth 2 authorization code). */
export type OAuthAuth = {
	kind: "oauth";
	/** Callback path to register on the service. Default: /connect/<id>/callback. */
	callbackPath?: string;
	authorizeUrl(ctx: ServiceContext, redirectUri: string, state: string): string;
	/** Exchanges the code; returns the person's id on the service and what to store as the (encrypted) secret. */
	exchange(ctx: ServiceContext, code: string, redirectUri: string): Promise<{ externalId?: string | null; secret?: string | null }>;
};

export const callbackPath = (p: Provider) => (p.auth.kind === "oauth" && p.auth.callbackPath) || `/connect/${p.id}/callback`;
