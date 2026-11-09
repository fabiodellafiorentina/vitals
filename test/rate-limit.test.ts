import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { createUser, uid } from "./helpers";

const ORIGIN = "https://vitals.dellafiorentina.com";

function login(ip: string, code: string) {
	return exports.default.fetch(
		new Request(`${ORIGIN}/login`, {
			method: "POST",
			redirect: "manual",
			headers: { Origin: ORIGIN, "CF-Connecting-IP": ip, "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ code }),
		}),
	);
}

describe("invite code guessing", () => {
	it("blocks an IP after 10 wrong codes, even with the right one", async () => {
		const ip = `10.0.${uid()}`;
		const { code } = await createUser("Rita", null, `rita-${uid()}`);
		for (let i = 0; i < 10; i++) expect((await login(ip, `wrong-${i}-xxxxxxx`)).status).toBe(401);
		expect((await login(ip, "wrong-again-xxxx")).status).toBe(429);
		expect((await login(ip, code)).status).toBe(429);
		// Other IPs are not affected.
		expect((await login(`10.1.${uid()}`, code)).status).toBe(303);
	});

	it("parallel guesses cannot slip past the limit", async () => {
		const ip = `10.2.${uid()}`;
		const statuses = await Promise.all(Array.from({ length: 30 }, (_, i) => login(ip, `guess-${i}-xxxxxxx`).then((r) => r.status)));
		expect(statuses.filter((s) => s === 401).length).toBeLessThanOrEqual(10);
		expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(20);
	});

	it("right codes do not count as failures", async () => {
		const ip = `10.3.${uid()}`;
		const { code } = await createUser("Sara", null, `sara-${uid()}`);
		for (let i = 0; i < 15; i++) expect((await login(ip, code)).status).toBe(303);
		for (let i = 0; i < 10; i++) expect((await login(ip, `wrong-${i}-xxxxxxx`)).status).toBe(401);
		expect((await login(ip, code)).status).toBe(429);
	});
});
