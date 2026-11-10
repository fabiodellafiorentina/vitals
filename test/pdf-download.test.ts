import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { PlanStore } from "../src/plans/store";
import { createUser, uid } from "./helpers";

const ORIGIN = "https://vitals.dellafiorentina.com";

async function signIn(code: string) {
	const res = await exports.default.fetch(
		new Request(`${ORIGIN}/login`, {
			method: "POST",
			redirect: "manual",
			headers: { Origin: ORIGIN, "CF-Connecting-IP": `10.9.${uid()}`, "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ code }),
		}),
	);
	return res.headers.get("Set-Cookie")!.split(";")[0];
}

describe("document download", () => {
	it("serves the stored PDF", async () => {
		const { id, code } = await createUser("Pia", null, `pia-${uid()}`);
		const pdf = new TextEncoder().encode("%PDF-1.4\n...\n%%EOF\n");
		const plan = await new PlanStore(env.DB, env.FILES, id).create(
			{ type: "training", title: "T", author: null, validFrom: "2026-11-01", validTo: null, notes: null, fileName: "Programma è.pdf", pages: 1 },
			"some text long enough to be saved",
			pdf.buffer as ArrayBuffer,
		);
		const res = await exports.default.fetch(new Request(`${ORIGIN}/plans/${plan.id}/pdf`, { headers: { Cookie: await signIn(code) } }));
		const body = new Uint8Array(await res.arrayBuffer());
		expect(res.status).toBe(200);
		expect(res.headers.get("Content-Type")).toBe("application/pdf");
		expect(res.headers.get("Content-Disposition")).toMatch(/^inline;/);
		expect(body).toEqual(pdf);
	});
});
