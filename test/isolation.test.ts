import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { Accounts } from "../src/admin/accounts";
import { ConnectionStore } from "../src/connections";
import { PlanStore } from "../src/plans/store";
import { createUser, uid } from "./helpers";

const PDF = new TextEncoder().encode("%PDF-1.4 test").buffer as ArrayBuffer;

async function upload(userId: string, text = "Lunedì: 10 km di corsa lenta") {
	return new PlanStore(env.DB, env.FILES, userId).create(
		{ type: "training", title: "Blocco 1", author: null, validFrom: "2026-11-01", validTo: null, notes: null, fileName: "p.pdf", pages: 1 },
		text,
		PDF,
	);
}

describe("documents are private to their owner", () => {
	it("another user cannot list, read, search, download or delete them", async () => {
		const a = (await createUser("Anna", null, `anna-${uid()}`)).id;
		const b = (await createUser("Bruno", null, `bruno-${uid()}`)).id;
		const plan = await upload(a, "segreto di Anna: ripetute 6x1000");
		const asB = new PlanStore(env.DB, env.FILES, b);

		expect(await asB.list()).toEqual([]);
		expect(await asB.get(plan.id)).toBeNull();
		expect(await asB.file(plan.id)).toBeNull();
		expect(await asB.search("segreto", {}, 10)).toEqual([]);
		expect((await asB.current("training", "2026-11-09")).plan).toBeNull();
		expect(await asB.delete(plan.id)).toBe(false);

		// Still there for its owner.
		const asA = new PlanStore(env.DB, env.FILES, a);
		expect((await asA.get(plan.id))?.text).toContain("segreto");
		expect(await asA.file(plan.id)).not.toBeNull();
	});

	it("search treats % and _ literally", async () => {
		const a = (await createUser("Carla", null, `carla-${uid()}`)).id;
		await upload(a, "carboidrati 50% del totale");
		const store = new PlanStore(env.DB, env.FILES, a);
		expect(await store.search("%", {}, 10)).toHaveLength(1);
		expect(await store.search("_", {}, 10)).toHaveLength(0);
	});
});

describe("linked services", () => {
	it("secrets are encrypted at rest and readable only through the store", async () => {
		const a = (await createUser("Dario", null, `dario-${uid()}`)).id;
		const store = new ConnectionStore(env.DB, env.VITALS_SECRET);
		await store.set(a, "garmin", { secret: "garmin-api-key-123" });

		const raw = await env.DB.prepare("SELECT secret FROM connections WHERE user_id = ?").bind(a).first<{ secret: string }>();
		expect(raw?.secret).toMatch(/^v1:/);
		expect(raw?.secret).not.toContain("garmin-api-key-123");
		expect((await store.get(a, "garmin"))?.secret).toBe("garmin-api-key-123");

		// A different VITALS_SECRET cannot decrypt it.
		await expect(new ConnectionStore(env.DB, "another-secret-0123456789").get(a, "garmin")).rejects.toThrow();
	});
});

describe("deleting a user", () => {
	it("removes documents, files, connections and shares", async () => {
		const a = (await createUser("Elena", null, `elena-${uid()}`)).id;
		const b = (await createUser("Franco", null, `franco-${uid()}`)).id;
		const plan = await upload(a);
		const fileKey = (await new PlanStore(env.DB, env.FILES, a).get(plan.id))!.fileKey;
		await new ConnectionStore(env.DB, env.VITALS_SECRET).set(a, "garmin", { secret: "k" });
		await env.DB.prepare("INSERT INTO shares (owner_id, viewer_id, created_at) VALUES (?, ?, ?)").bind(a, b, new Date().toISOString()).run();

		await new Accounts(env).delete(a);

		const count = async (sql: string) => (await env.DB.prepare(sql).bind(a).first<{ n: number }>())!.n;
		expect(await count("SELECT COUNT(*) AS n FROM users WHERE id = ?")).toBe(0);
		expect(await count("SELECT COUNT(*) AS n FROM plans WHERE user_id = ?")).toBe(0);
		expect(await count("SELECT COUNT(*) AS n FROM connections WHERE user_id = ?")).toBe(0);
		expect(await count("SELECT COUNT(*) AS n FROM shares WHERE owner_id = ?1 OR viewer_id = ?1")).toBe(0);
		expect(await env.FILES.get(fileKey)).toBeNull();
	});

	it("completes even when a service's cleanup fails", async () => {
		const a = (await createUser("Gaia", null, `gaia-${uid()}`)).id;
		const plan = await upload(a);
		const fileKey = (await new PlanStore(env.DB, env.FILES, a).get(plan.id))!.fileKey;
		// A secret that can't be decrypted (e.g. written with another VITALS_SECRET): reading the connection throws.
		await env.DB.prepare("INSERT INTO connections (user_id, provider, external_id, secret, connected_at) VALUES (?, 'withings', 'w9', 'v1:AAAA', ?)")
			.bind(a, new Date().toISOString())
			.run();

		await new Accounts(env).delete(a);

		const count = async (sql: string) => (await env.DB.prepare(sql).bind(a).first<{ n: number }>())!.n;
		expect(await count("SELECT COUNT(*) AS n FROM users WHERE id = ?")).toBe(0);
		expect(await count("SELECT COUNT(*) AS n FROM connections WHERE user_id = ?")).toBe(0);
		expect(await count("SELECT COUNT(*) AS n FROM plans WHERE user_id = ?")).toBe(0);
		expect(await env.FILES.get(fileKey)).toBeNull();
	});
});
