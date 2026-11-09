import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Accounts } from "../src/admin/accounts";
import { guardedApi } from "../src/api";
import type { Props } from "../src/utils";
import { createUser, uid } from "./helpers";

// The MCP handler behind the guard: answers 200 when the guard lets the request through.
const api = guardedApi(async () => new Response("ok"));

async function call(props?: Props) {
	const ctx = createExecutionContext();
	(ctx as unknown as { props?: Props }).props = props;
	const res = await api.fetch(new Request("https://vitals.test/mcp", { method: "POST" }), env, ctx);
	await waitOnExecutionContext(ctx);
	return res.status;
}

describe("MCP tokens follow the invite code", () => {
	it("work while the code is the user's", async () => {
		const { id, code } = await createUser("Gino", null, `gino-${uid()}`);
		expect(await call({ userId: id, invite: code })).toBe(200);
	});

	it("stop working when the code is revoked", async () => {
		const { id, code } = await createUser("Ivo", null, `ivo-${uid()}`);
		await new Accounts(env).revoke(id);
		expect(await call({ userId: id, invite: code })).toBe(403);
	});

	it("stop working when the code is replaced, and the new code works", async () => {
		const { id, code } = await createUser("Lia", null, `lia-${uid()}`);
		const fresh = await new Accounts(env).issueCode(id);
		expect(await call({ userId: id, invite: code })).toBe(403);
		expect(await call({ userId: id, invite: fresh })).toBe(200);
	});

	it("cannot be used with another user's code", async () => {
		const a = await createUser("Mara", null, `mara-${uid()}`);
		const b = await createUser("Nino", null, `nino-${uid()}`);
		expect(await call({ userId: a.id, invite: b.code })).toBe(403);
	});

	it("are refused without props or after the user is deleted", async () => {
		expect(await call(undefined)).toBe(403);
		const { id, code } = await createUser("Olga", null, `olga-${uid()}`);
		await new Accounts(env).delete(id);
		expect(await call({ userId: id, invite: code })).toBe(403);
	});

	it("record the last use", async () => {
		const { id, code } = await createUser("Piero", null, `piero-${uid()}`);
		await call({ userId: id, invite: code });
		const row = await env.DB.prepare("SELECT last_seen_at FROM users WHERE id = ?").bind(id).first<{ last_seen_at: string | null }>();
		expect(row?.last_seen_at).not.toBeNull();
	});
});
