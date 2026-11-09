import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ConnectionStore } from "../src/connections";
import { connectionTokens, LEGACY_PREFIX, withings } from "../src/providers/withings";
import type { TokenSet } from "../src/withings/client";
import { createUser, uid } from "./helpers";

const connections = () => new ConnectionStore(env.DB, env.VITALS_SECRET);
const tokens = (withingsId: string, tag: string): TokenSet => ({
	userId: withingsId,
	accessToken: `access-${tag}`,
	refreshToken: `refresh-${tag}`,
	expiresAt: Date.now() + 3_600_000,
	scope: "user.info,user.metrics",
});

/** A Withings connection as the old code left it: no secret in D1, tokens in clear in KV. */
async function legacyConnection(withingsId: string) {
	const { id } = await createUser("W", null, `w-${uid()}`);
	await connections().set(id, "withings", { externalId: withingsId });
	await env.OAUTH_KV.put(LEGACY_PREFIX + withingsId, JSON.stringify(tokens(withingsId, "legacy")));
	return (await connections().get(id, "withings"))!;
}

const storeFor = (conn: Awaited<ReturnType<typeof legacyConnection>>) =>
	connectionTokens(env, conn, (secret) => connections().saveSecret(conn.userId, "withings", secret));

describe("Withings tokens", () => {
	it("are stored encrypted in the connection row", async () => {
		const { id } = await createUser("V", null, `v-${uid()}`);
		await connections().set(id, "withings", { externalId: "w1", secret: JSON.stringify(tokens("w1", "new")) });
		const raw = await env.DB.prepare("SELECT secret FROM connections WHERE user_id = ?").bind(id).first<{ secret: string }>();
		expect(raw!.secret).toMatch(/^v1:/);
		expect(raw!.secret).not.toContain("access-new");
		const conn = (await connections().get(id, "withings"))!;
		expect((await storeFor(conn).get(id))?.accessToken).toBe("access-new");
	});

	it("legacy KV tokens move into the connection, encrypted, and leave KV", async () => {
		const wid = `w-${uid()}`;
		const conn = await legacyConnection(wid);
		expect((await storeFor(conn).get(conn.userId))?.refreshToken).toBe("refresh-legacy");
		expect(await env.OAUTH_KV.get(LEGACY_PREFIX + wid)).toBeNull();
		expect(JSON.parse((await connections().get(conn.userId, "withings"))!.secret!).refreshToken).toBe("refresh-legacy");
	});

	it("legacy tokens stay in KV while another person on the same Withings account still needs them", async () => {
		const wid = `w-${uid()}`;
		const a = await legacyConnection(wid);
		const b = await legacyConnection(wid);
		await storeFor(a).get(a.userId);
		expect(await env.OAUTH_KV.get(LEGACY_PREFIX + wid)).not.toBeNull();
		await storeFor(b).get(b.userId);
		expect(await env.OAUTH_KV.get(LEGACY_PREFIX + wid)).toBeNull();
	});

	it("two people on the same Withings account keep separate tokens", async () => {
		const wid = `w-${uid()}`;
		const a = await legacyConnection(wid);
		const b = await legacyConnection(wid);
		await storeFor(a).put(a.userId, tokens(wid, "rotated-by-a"));
		expect((await storeFor(b).get(b.userId))?.accessToken).toBe("access-legacy");
		// Removing one connection leaves the other working.
		await withings.disconnect!({ env, settings: {} }, a);
		await connections().remove(a.userId, "withings");
		expect((await storeFor(b).get(b.userId))?.accessToken).toBe("access-legacy");
	});

	it("disconnecting removes legacy tokens", async () => {
		const wid = `w-${uid()}`;
		const conn = await legacyConnection(wid);
		await withings.disconnect!({ env, settings: {} }, conn);
		expect(await env.OAUTH_KV.get(LEGACY_PREFIX + wid)).toBeNull();
	});
});
