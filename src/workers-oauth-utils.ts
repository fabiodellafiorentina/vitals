// The two helpers vitals uses from the Cloudflare remote-MCP template's workers-oauth-utils.ts
// (the rest served the old GitHub OAuth flow).

/** OAuth 2.1 error with a standard JSON response. */
export class OAuthError extends Error {
	constructor(
		public code: string,
		public description: string,
		public statusCode = 400,
	) {
		super(description);
		this.name = "OAuthError";
	}

	toResponse(): Response {
		return new Response(JSON.stringify({ error: this.code, error_description: this.description }), {
			status: this.statusCode,
			headers: { "Content-Type": "application/json" },
		});
	}
}

/** Escapes text for HTML (element content and quoted attribute values). */
export function sanitizeText(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
