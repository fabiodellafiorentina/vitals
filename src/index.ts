import { env } from "cloudflare:workers";
import OAuthProvider from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { guardedApi } from "./api";
import { App } from "./app";
import { createServer } from "./mcp";

export default new OAuthProvider<Env>({
	// Revocation: see guardedApi.
	apiHandler: guardedApi(createMcpHandler(createServer)),
	apiRoute: "/mcp",
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	defaultHandler: App as any,
	tokenEndpoint: "/token",
	// The URL MCP clients connect to. Every token is bound to it.
	resourceMetadata: { resource: env.MCP_RESOURCE },
});
